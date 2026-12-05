import { spawn, type ChildProcess } from "node:child_process";
import { connect } from "node:net";

const running = new Map<string, ChildProcess>();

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
    env: { ...process.env },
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
    onLine(`[deploy-self] failed to spawn mise: ${err.message}`);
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

/** Which container CLI to put in generated mise tasks: docker if present, else podman. */
export async function detectRuntime(): Promise<ContainerRuntime> {
  // probe merges stderr, so a missing binary yields shell error text — match real version output
  if (/docker version/i.test(await probe("docker", ["--version"], 5000))) return "docker";
  if (/podman version/i.test(await probe("podman", ["--version"], 5000))) return "podman";
  return "docker"; // neither found — spawn errors will surface in the app logs
}

function looksLikeError(out: string) {
  return /error|cannot connect|failed to connect|no such file|not recognized/i.test(out);
}

/** Which container daemon is actually reachable right now (machine/daemon up). */
export async function runtimeDaemon(): Promise<ContainerRuntime | null> {
  const docker = await probe("docker", ["info"], 6000);
  if (docker.length > 0 && !looksLikeError(docker)) return "docker";
  const podman = await probe("podman", ["info", "--format", "{{.Host.OS}}"], 6000);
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
