import { spawn, type ChildProcess } from "node:child_process";
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { connect } from "node:net";
import { homedir } from "node:os";
import { delimiter, join } from "node:path";
import { dataDir } from "./paths";

const running = new Map<string, ChildProcess>();

/**
 * containers.conf we manage for spawned tasks. On Windows the podman machine's
 * docker-API pipe (win-sshproxy) often fails, which breaks the default
 * docker-compose provider — podman-compose talks to the podman CLI directly
 * and works everywhere podman itself does.
 */
const MANAGED_CONTAINERS_CONF = `[engine]
compose_providers = ["podman-compose", "docker-compose"]
compose_warning_logs = false
`;
let confWritten = false;

function managedContainersConf(): string {
  const dir = dataDir();
  const file = join(dir, "containers.conf");
  if (!confWritten) {
    try {
      mkdirSync(dir, { recursive: true });
      writeFileSync(file, MANAGED_CONTAINERS_CONF);
      confWritten = true;
    } catch {
      /* read-only home — CONTAINERS_CONF will point at a missing file, podman falls back */
    }
  }
  return file;
}

/**
 * Child env with tool dirs prepended when missing. Servers started from a bare
 * shell (no `mise activate`) still need to resolve podman/docker/etc.
 */
function childEnv(): NodeJS.ProcessEnv {
  const env = { ...process.env };
  const key = Object.keys(env).find((k) => k.toLowerCase() === "path") ?? "PATH";
  const current = env[key] ?? "";
  const home = homedir();
  const toolDirs =
    process.platform === "win32"
      ? [
          join(process.env.LOCALAPPDATA ?? join(home, "AppData", "Local"), "mise", "shims"),
          join(home, ".local", "share", "mise", "shims"),
          join(home, "scoop", "shims"),
          join(home, ".local", "bin"), // uv/pipx tools (podman-compose)
        ]
      : [join(home, ".local", "share", "mise", "shims"), join(home, ".local", "bin")];
  const have = new Set(current.split(delimiter).map((p) => p.toLowerCase()));
  const missing = toolDirs.filter((d) => existsSync(d) && !have.has(d.toLowerCase()));
  if (missing.length) env[key] = [...missing, current].join(delimiter);
  env.CONTAINERS_CONF = managedContainersConf();
  return env;
}

export type LogRow = { appId: string; id: number; ts: number; line: string };
type LogListener = (row: LogRow) => void;
const listeners = new Map<string, Set<LogListener>>();

/** Subscribe to new log rows for an app (used by the SSE endpoint). Returns unsubscribe. */
export function onLog(appId: string, cb: LogListener) {
  let set = listeners.get(appId);
  if (!set) listeners.set(appId, (set = new Set()));
  set.add(cb);
  return () => set!.delete(cb);
}

export function emitLog(row: LogRow) {
  for (const cb of listeners.get(row.appId) ?? []) {
    try {
      cb(row);
    } catch {
      /* listener errors must not break logging */
    }
  }
}

export type RunHooks = {
  onLine: (line: string) => void;
  onExit: (code: number | null) => void;
};

/** Spawn `mise run <task>` in dir; streams stdout+stderr lines to onLine. */
export function runTask(opts: { key: string; dir: string; task: string } & RunHooks) {
  const { key, dir, task, onLine, onExit } = opts;
  const child = spawn("mise", ["run", task], {
    cwd: dir,
    env: childEnv(),
    stdio: ["ignore", "pipe", "pipe"],
    shell: process.platform === "win32",
  });
  running.set(key, child);

  let buf = "";
  const feed = (chunk: Buffer) => {
    buf += chunk.toString("utf8");
    const parts = buf.split(/\r?\n/);
    buf = parts.pop() ?? "";
    for (const p of parts) if (p.trim()) onLine(p);
  };
  child.stdout?.on("data", feed);
  child.stderr?.on("data", feed);
  child.on("error", (err) => {
    onLine(`[my-computer] failed to spawn mise: ${err.message}`);
    running.delete(key);
    onExit(1);
  });
  child.on("close", (code) => {
    if (buf.trim()) onLine(buf);
    running.delete(key);
    onExit(code);
  });
  return child;
}

export function isRunning(key: string) {
  return running.has(key);
}

/** Run a short command and resolve with its combined output (for status checks). */
export function probe(cmd: string, args: string[], timeoutMs = 8000): Promise<string> {
  return new Promise((resolve) => {
    const child = spawn(cmd, args, {
      stdio: ["ignore", "pipe", "pipe"],
      shell: process.platform === "win32",
      env: childEnv(),
    });
    let out = "";
    const timer = setTimeout(() => {
      child.kill();
      resolve("");
    }, timeoutMs);
    child.stdout?.on("data", (d) => (out += d.toString()));
    child.stderr?.on("data", (d) => (out += d.toString()));
    child.on("error", () => {
      clearTimeout(timer);
      resolve("");
    });
    child.on("close", () => {
      clearTimeout(timer);
      resolve(out.trim());
    });
  });
}

export type ContainerRuntime = "docker" | "podman";

/**
 * Fast binary-presence check via where/which — does not execute the binary,
 * so mise shims resolve in milliseconds instead of seconds.
 */
export function hasCmd(cmd: string): Promise<boolean> {
  return new Promise((resolve) => {
    const finder = process.platform === "win32" ? "where" : "which";
    const child = spawn(finder, [cmd], {
      stdio: ["ignore", "pipe", "pipe"],
      shell: process.platform === "win32",
      env: childEnv(),
    });
    let out = "";
    const timer = setTimeout(() => {
      child.kill();
      resolve(false);
    }, 5000);
    child.stdout?.on("data", (d) => (out += d.toString()));
    child.stderr?.on("data", (d) => (out += d.toString()));
    child.on("error", () => {
      clearTimeout(timer);
      resolve(false);
    });
    child.on("close", (code) => {
      clearTimeout(timer);
      if (code !== 0) return resolve(false);
      // where can match docker-compose.exe for "docker" — require exact stem match
      const ok = out
        .split(/\r?\n/)
        .some((line) => {
          const base = line.trim().split(/[\\/]/).pop() ?? "";
          const stem = base.replace(/\.[^.]+$/, "").toLowerCase();
          return stem === cmd.toLowerCase();
        });
      resolve(ok);
    });
  });
}

/**
 * Which container CLI to put in generated mise tasks: docker if present, else podman.
 * Cached for the process lifetime — CLIs don't appear/disappear often, and the
 * version probe can take 10s+ cold through mise shims on slow machines.
 */
let runtimeCache: Promise<ContainerRuntime> | null = null;
export function detectRuntime(): Promise<ContainerRuntime> {
  return (runtimeCache ??= detectRuntimeInner());
}

async function detectRuntimeInner(): Promise<ContainerRuntime> {
  const [docker, podman] = await Promise.all([hasCmd("docker"), hasCmd("podman")]);
  if (docker && podman) {
    // both installed — prefer docker only if its CLI actually executes
    if (/docker version/i.test(await probe("docker", ["--version"], 20000))) return "docker";
    return "podman";
  }
  if (docker) return "docker";
  if (podman) return "podman";
  // neither found — fall back to docker; spawn errors will surface in the app logs
  return "docker";
}

function looksLikeError(out: string) {
  return /error|cannot connect|failed to connect|no such file|not recognized/i.test(out);
}

/** Which container daemon is actually reachable right now (machine/daemon up). */
export async function runtimeDaemon(): Promise<ContainerRuntime | null> {
  const docker = await probe("docker", ["info"], 15000);
  if (docker.length > 0 && !looksLikeError(docker)) return "docker";
  const podman = await probe("podman", ["info", "--format", "{{.Host.OS}}"], 15000);
  if (podman.length > 0 && !looksLikeError(podman)) return "podman";
  return null;
}

/** Quick TCP reachability check for a localhost port (works for non-HTTP services too). */
export function portOpen(port: number, timeoutMs = 1200): Promise<boolean> {
  return new Promise((resolve) => {
    const sock = connect({ host: "127.0.0.1", port });
    const done = (ok: boolean) => {
      clearTimeout(timer);
      sock.destroy();
      resolve(ok);
    };
    const timer = setTimeout(() => done(false), timeoutMs);
    sock.once("connect", () => done(true));
    sock.once("error", () => done(false));
  });
}
