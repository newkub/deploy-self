import { spawn } from "node:child_process";
import { spawn as bunSpawn } from "bun";
import { existsSync, readdirSync, statfsSync, statSync } from "node:fs";
import { homedir, tmpdir, platform } from "node:os";
import { basename, join, normalize } from "node:path";
import { hasCmd, probe } from "./mise";
import { dataDir } from "./paths";
import { detectProject } from "./projects";
import { db, schema } from "./db";
import { eq, desc } from "drizzle-orm";

/**
 * "my-computer" hub APIs — read-only-ish views of the local machine:
 * project scan, listening ports, installed programs, data stores,
 * disk usage + cleanup, HTTP playground, and chat agents.
 */

const now = () => Date.now();
const isWin = platform() === "win32";

function run(
  cmd: string,
  args: string[],
  opts: { timeoutMs?: number; maxBuffer?: number; stderr?: boolean } = {},
): Promise<{ code: number | null; out: string }> {
  // Bun.spawn: no shell (argv-safe on Windows), lower spawn overhead.
  const timeoutMs = opts.timeoutMs ?? 20000;
  const cap = opts.maxBuffer ?? 4 * 1024 * 1024;
  let proc: ReturnType<typeof bunSpawn>;
  try {
    proc = bunSpawn([cmd, ...args], {
      stdout: "pipe",
      stderr: "pipe",
      env: process.env,
    });
  } catch {
    return Promise.resolve({ code: 1, out: "" });
  }
  const read = async (stream: ReadableStream<Uint8Array> | undefined) => {
    if (!stream) return "";
    const text = await new Response(stream).text();
    return text.length > cap ? `${text.slice(0, cap)}\n[output truncated]` : text;
  };
  const timer = setTimeout(() => {
    try {
      proc.kill();
    } catch {
      /* already dead */
    }
  }, timeoutMs);
  return (async () => {
    try {
      const [out, err] = await Promise.all([
        read(proc.stdout as ReadableStream<Uint8Array>),
        opts.stderr === false
          ? Promise.resolve("")
          : read(proc.stderr as ReadableStream<Uint8Array>),
      ]);
      const code = await proc.exited;
      return { code, out: out + err };
    } finally {
      clearTimeout(timer);
    }
  })();
}

// ---------------------------------------------------------------- drives

export function listDrives(): { letter: string; path: string }[] {
  if (!isWin) return [{ letter: "/", path: "/" }];
  const out: { letter: string; path: string }[] = [];
  for (let i = 67; i <= 90; i++) {
    // C..Z
    const letter = String.fromCharCode(i);
    const p = `${letter}:\\`;
    try {
      if (statSync(p).isDirectory()) out.push({ letter, path: p });
    } catch {
      /* no such drive */
    }
  }
  return out;
}

// ------------------------------------------------------- project scan

const SKIP_DIRS = new Set([
  "node_modules",
  ".git",
  ".svn",
  ".hg",
  "appdata",
  "windows",
  "program files",
  "program files (x86)",
  "programdata",
  "$recycle.bin",
  "system volume information",
  "recovery",
  "perf_logs",
  ".deploy-self",
  ".my-computer",
  ".cache",
  ".npm",
  ".cargo",
  ".rustup",
  "documents and settings",
  // tool / package-manager install trees — not user projects
  "mise",
  "scoop",
  "chocolatey",
  "node_modules",
  "target",
  "dist",
  "build",
  "out",
  "vendor",
  "__pycache__",
  "venv",
  "site-packages",
  ".tox",
  "elm-stuff",
  "deps",
  "_build",
]);

const MARKERS = [
  ".git",
  "package.json",
  "Cargo.toml",
  "go.mod",
  "pyproject.toml",
  "pom.xml",
  "build.gradle",
  "composer.json",
  "pubspec.yaml",
];

type ScannedProject = {
  name: string;
  path: string;
  isGit: boolean;
  stack: string | null;
  label: string | null;
  port: number | null;
};

let scanCache: { at: number; data: ScannedProject[] } | null = null;
const SCAN_TTL = 120_000;

function hasMarker(dir: string) {
  for (const m of MARKERS) if (existsSync(join(dir, m))) return true;
  return false;
}

/** Breadth-first walk of drive roots looking for project marker files. */
export async function scanProjects(force = false): Promise<ScannedProject[]> {
  if (!force && scanCache && now() - scanCache.at < SCAN_TTL) return scanCache.data;
  const found = new Map<string, ScannedProject>();
  const deadline = now() + 25_000;

  for (const drive of listDrives()) {
    const queue: { dir: string; depth: number }[] = [{ dir: drive.path, depth: 0 }];
    let visited = 0;
    while (queue.length && now() < deadline && visited < 6000) {
      const { dir, depth } = queue.shift()!;
      visited++;
      let entries: string[];
      try {
        entries = readdirSync(dir);
      } catch {
        continue;
      }
      const isGit = existsSync(join(dir, ".git"));
      if (hasMarker(dir) && (isGit || depth > 0)) {
        const name = basename(dir);
        if (!found.has(dir.toLowerCase())) {
          try {
            const det = detectProject(dir);
            found.set(dir.toLowerCase(), {
              name,
              path: dir,
              isGit,
              stack: det.stack,
              label: det.label,
              port: det.plan?.port ?? null,
            });
          } catch {
            /* detectProject is sync & total, but stay safe */
          }
        }
      }
      if (depth >= 4) continue;
      for (const e of entries) {
        if (visited >= 6000 || now() >= deadline) break;
        const low = e.toLowerCase();
        if (SKIP_DIRS.has(low) || low.startsWith(".")) continue;
        const p = join(dir, e);
        try {
          if (statSync(p).isDirectory()) queue.push({ dir: p, depth: depth + 1 });
        } catch {
          /* skip */
        }
      }
    }
  }
  const data = [...found.values()].sort((a, b) => a.path.localeCompare(b.path));
  scanCache = { at: now(), data };
  return data;
}

// ---------------------------------------------------------------- ports

type PortInfo = { port: number; pid: number; process: string; address: string };

let portsCache: { at: number; data: PortInfo[] } | null = null;

export async function listPorts(): Promise<PortInfo[]> {
  if (portsCache && now() - portsCache.at < 15_000) return portsCache.data;
  const { out } = await run("netstat", ["-ano", "-p", "tcp"], { timeoutMs: 15000 });
  const listening = new Map<number, { port: number; pid: number; address: string }>();
  for (const line of out.split(/\r?\n/)) {
    const m = line.match(/TCP\s+(\S+):(\d+)\s+\S+\s+LISTENING\s+(\d+)/);
    if (!m) continue;
    const port = Number(m[2]);
    const pid = Number(m[3]);
    if (!listening.has(port)) listening.set(port, { port, pid, address: m[1] });
  }
  // pid -> process name
  const names = new Map<number, string>();
  const { out: tasks } = await run("tasklist", ["/fo", "csv", "/nh"], { timeoutMs: 15000 });
  for (const line of tasks.split(/\r?\n/)) {
    const m = line.match(/^"([^"]+)","(\d+)",/);
    if (m) names.set(Number(m[2]), m[1]);
  }
  const data = [...listening.values()]
    .map((l) => ({ ...l, process: names.get(l.pid) ?? "?" }))
    .sort((a, b) => a.port - b.port);
  portsCache = { at: now(), data };
  return data;
}

// ------------------------------------------------------------- programs

type Program = {
  name: string;
  version: string;
  publisher: string;
  uninstall: string;
  location: string;
};

let programsCache: { at: number; data: Program[] } | null = null;

export async function listPrograms(): Promise<Program[]> {
  if (programsCache && now() - programsCache.at < 300_000) return programsCache.data;
  if (!isWin) return [];
  const ps = [
    "Get-ItemProperty 'HKLM:\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\*',",
    "'HKLM:\\SOFTWARE\\WOW6432Node\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\*',",
    "'HKCU:\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\*'",
    "-ErrorAction SilentlyContinue |",
    "Where-Object { $_.DisplayName } |",
    "Select-Object DisplayName,DisplayVersion,Publisher,InstallLocation | ConvertTo-Json -Compress",
  ].join(" ");
  // -EncodedCommand (UTF-16LE base64) survives shell:true arg concatenation on Windows
  const encoded = Buffer.from(ps, "utf16le").toString("base64");
  const { out } = await run("powershell", ["-NoProfile", "-EncodedCommand", encoded], {
    timeoutMs: 30000,
    maxBuffer: 8 * 1024 * 1024,
    stderr: false,
  });
  try {
    const parsed = JSON.parse(out.trim() || "[]");
    const arr = Array.isArray(parsed) ? parsed : [parsed];
    const data = arr
      .filter((p: any) => p?.DisplayName)
      .map((p: any) => ({
        name: String(p.DisplayName),
        version: String(p.DisplayVersion ?? ""),
        publisher: String(p.Publisher ?? ""),
        uninstall: String(p.QuietUninstallString ?? p.UninstallString ?? ""),
        location: String(p.InstallLocation ?? ""),
      }))
      .sort((a, b) => a.name.localeCompare(b.name));
    programsCache = { at: now(), data };
    return data;
  } catch {
    return [];
  }
}

// ---------------------------------------------------------- data stores

const KNOWN_STORES: { kind: string; name: string; port: number }[] = [
  { kind: "postgres", name: "PostgreSQL", port: 5432 },
  { kind: "mysql", name: "MySQL/MariaDB", port: 3306 },
  { kind: "mongodb", name: "MongoDB", port: 27017 },
  { kind: "redis", name: "Redis", port: 6379 },
  { kind: "mssql", name: "SQL Server", port: 1433 },
];

const DB_EXT = /\.(db|sqlite3?|duckdb)$/i;

async function dirSize(dir: string, cap = 4000): Promise<number> {
  let total = 0;
  let seen = 0;
  const stack = [dir];
  while (stack.length && seen < cap) {
    const d = stack.pop()!;
    let entries;
    try {
      entries = readdirSync(d, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const e of entries) {
      if (++seen > cap) break;
      const p = join(d, e.name);
      try {
        if (e.isDirectory()) stack.push(p);
        else if (e.isFile()) total += statSync(p).size;
      } catch {
        /* skip */
      }
    }
  }
  return total;
}

export async function listDatastores() {
  const { portOpen } = await import("./mise");
  const services = await Promise.all(
    KNOWN_STORES.map(async (s) => ({
      ...s,
      running: await portOpen(s.port, 800),
    })),
  );
  // sqlite-ish files under home, depth-limited
  const files: { path: string; size: number }[] = [];
  const home = homedir();
  const roots = [home, join(home, "Documents"), join(home, "Desktop")];
  const skip = new Set(["node_modules", ".git", "appdata", "library"]);
  outer: for (const root of roots) {
    const stack: { dir: string; depth: number }[] = [{ dir: root, depth: 0 }];
    while (stack.length && files.length < 300) {
      const { dir, depth } = stack.pop()!;
      let entries;
      try {
        entries = readdirSync(dir, { withFileTypes: true });
      } catch {
        continue;
      }
      for (const e of entries) {
        if (files.length >= 300) break outer;
        const low = e.name.toLowerCase();
        if (e.isDirectory()) {
          if (depth < 4 && !skip.has(low) && !low.startsWith("."))
            stack.push({ dir: join(dir, e.name), depth: depth + 1 });
        } else if (DB_EXT.test(e.name)) {
          try {
            files.push({ path: join(dir, e.name), size: statSync(join(dir, e.name)).size });
          } catch {
            /* skip */
          }
        }
      }
    }
  }
  files.sort((a, b) => b.size - a.size);
  return { services, files: files.slice(0, 100) };
}

// ------------------------------------------------------------- disk

export function diskUsage() {
  return listDrives().map((d) => {
    try {
      const s = statfsSync(d.path);
      const total = Number(s.blocks) * Number(s.bsize);
      const avail = Number(s.bavail) * Number(s.bsize);
      return { ...d, total, free: avail, used: total - avail };
    } catch {
      return { ...d, total: 0, free: 0, used: 0 };
    }
  });
}

// ----------------------------------------------------------- cleanup

export type CleanTarget = { id: string; label: string; path: string; size: number };

function cleanTargets(): { id: string; label: string; path: string }[] {
  const local = process.env.LOCALAPPDATA ?? join(homedir(), "AppData", "Local");
  const roaming = process.env.APPDATA ?? join(homedir(), "AppData", "Roaming");
  const t: { id: string; label: string; path: string }[] = [
    { id: "temp", label: "Windows temp", path: tmpdir() },
    {
      id: "bun-cache",
      label: "Bun install cache",
      path: join(homedir(), ".bun", "install", "cache"),
    },
    { id: "npm-cache", label: "npm cache", path: join(roaming, "npm-cache") },
    {
      id: "mise-downloads",
      label: "mise downloads",
      path: join(homedir(), ".local", "share", "mise", "downloads"),
    },
    { id: "pip-cache", label: "pip cache", path: join(local, "pip", "cache") },
    { id: "uv-cache", label: "uv cache", path: join(local, "uv", "cache") },
    { id: "podman-build", label: "podman build cache", path: join(local, "containers", "podman") },
  ];
  return t.filter((x) => existsSync(x.path));
}

let cleanCache: { at: number; data: CleanTarget[] } | null = null;

export async function cleanupReport(force = false): Promise<CleanTarget[]> {
  if (!force && cleanCache && now() - cleanCache.at < 60_000) return cleanCache.data;
  const data: CleanTarget[] = [];
  for (const t of cleanTargets()) {
    data.push({ ...t, size: await dirSize(t.path, 8000) });
  }
  data.sort((a, b) => b.size - a.size);
  cleanCache = { at: now(), data };
  return data;
}

/** Delete *contents* of the given target ids (never the dir itself). */
export async function runCleanup(
  ids: string[],
): Promise<{ id: string; freed: number; error?: string }[]> {
  const targets = cleanTargets().filter((t) => ids.includes(t.id));
  const results: { id: string; freed: number; error?: string }[] = [];
  for (const t of targets) {
    let freed = 0;
    try {
      for (const e of readdirSync(t.path)) {
        const p = join(t.path, e);
        try {
          freed += statSync(p).isDirectory() ? await dirSize(p, 20000) : statSync(p).size;
        } catch {
          /* ignore */
        }
        const { rmSync } = await import("node:fs");
        rmSync(p, { recursive: true, force: true });
      }
      cleanCache = null;
      results.push({ id: t.id, freed });
    } catch (e: any) {
      results.push({ id: t.id, freed, error: e?.message ?? "failed" });
    }
  }
  return results;
}

// ---------------------------------------------------------- playground

export async function playground(req: {
  method?: string;
  url: string;
  headers?: Record<string, string>;
  body?: string;
  timeoutMs?: number;
}) {
  const url = req.url?.trim();
  if (!url || !/^https?:\/\//i.test(url)) throw new Error("url must start with http(s)://");
  const method = (req.method ?? "GET").toUpperCase();
  const timeout = Math.min(Math.max(req.timeoutMs ?? 20000, 1000), 60000);
  const start = now();
  try {
    const res = await fetch(url, {
      method,
      headers: req.headers ?? {},
      body: method === "GET" || method === "HEAD" ? undefined : req.body,
      signal: AbortSignal.timeout(timeout),
      redirect: "follow",
    });
    const text = await res.text();
    return {
      ok: true,
      status: res.status,
      statusText: res.statusText,
      headers: Object.fromEntries(res.headers.entries()),
      body: text.slice(0, 65536),
      truncated: text.length > 65536,
      durationMs: now() - start,
    };
  } catch (e: any) {
    return { ok: false, error: e?.message ?? "request failed", durationMs: now() - start };
  }
}

// --------------------------------------------------------------- chat

export type AgentDef = { name: string; command: string };

const AGENT_CANDIDATES: { name: string; command: string }[] = [
  { name: "devin", command: "devin --print --permission-mode smart -- {prompt}" },
  { name: "claude", command: "claude -p {prompt}" },
  { name: "aider", command: "aider --message {prompt}" },
  { name: "gemini", command: "gemini -p {prompt}" },
  { name: "codex", command: "codex exec {prompt}" },
  { name: "qoder", command: "qoder -p {prompt}" },
];

export async function listAgents(): Promise<AgentDef[]> {
  const found: AgentDef[] = [];
  for (const c of AGENT_CANDIDATES) {
    const bin = c.command.split(/\s+/)[0];
    if (await hasCmd(bin)) found.push(c);
  }
  return found;
}

/** Spawn an agent CLI with the prompt; streams stdout+stderr lines via onLine. */
export function runAgent(opts: {
  command: string;
  prompt: string;
  cwd?: string;
  onLine: (line: string) => void;
  onExit: (code: number | null) => void;
}) {
  // {prompt} placeholder is replaced with the shell-quoted prompt
  const quoted = `"${opts.prompt.replace(/"/g, '\\"').replace(/\n/g, " ")}"`;
  const cmd = opts.command.includes("{prompt}")
    ? opts.command.replaceAll("{prompt}", quoted)
    : `${opts.command} ${quoted}`;
  const child = spawn(cmd, {
    cwd: opts.cwd ?? homedir(),
    env: process.env,
    stdio: ["ignore", "pipe", "pipe"],
    shell: true,
  });
  let buf = "";
  const feed = (chunk: Buffer) => {
    buf += chunk.toString("utf8");
    const parts = buf.split(/\r?\n/);
    buf = parts.pop() ?? "";
    for (const p of parts) if (p.trim()) opts.onLine(p);
  };
  child.stdout?.on("data", feed);
  child.stderr?.on("data", feed);
  child.on("error", (err) => {
    opts.onLine(`[my-computer] failed to spawn agent: ${err.message}`);
    opts.onExit(1);
  });
  child.on("close", (code) => {
    if (buf.trim()) opts.onLine(buf);
    opts.onExit(code);
  });
  return child;
}

export { probe };

// ================================================================ processes

export type ProcessInfo = {
  pid: number;
  name: string;
  cpu: number | null;
  memMb: number;
};

let procCache: { at: number; data: ProcessInfo[] } | null = null;

/** Run a PowerShell script that emits JSON on stdout (CLIXML stderr ignored). */
async function psJson<T>(script: string, timeoutMs = 20000): Promise<T | null> {
  const encoded = Buffer.from(script, "utf16le").toString("base64");
  const { out } = await run("powershell", ["-NoProfile", "-EncodedCommand", encoded], {
    timeoutMs,
    maxBuffer: 16 * 1024 * 1024,
    stderr: false,
  });
  try {
    const t = out.trim();
    if (!t) return null;
    return JSON.parse(t) as T;
  } catch {
    return null;
  }
}

export async function listProcesses(): Promise<ProcessInfo[]> {
  if (procCache && now() - procCache.at < 10_000) return procCache.data;
  if (!isWin) {
    const { out } = await run("ps", ["-eo", "pid,comm,%cpu,rss"], { timeoutMs: 10000 });
    const data = out
      .trim()
      .split("\n")
      .slice(1)
      .map((l) => l.trim().split(/\s+/))
      .filter((p) => p.length >= 4)
      .map((p) => ({
        pid: Number(p[0]),
        name: p[1],
        cpu: Number(p[2]) || null,
        memMb: Math.round(Number(p[3]) / 1024),
      }))
      .sort((a, b) => b.memMb - a.memMb);
    procCache = { at: now(), data };
    return data;
  }
  const parsed = await psJson<any[]>(
    "Get-Process | Sort-Object WorkingSet64 -Descending | Select-Object -First 300 Id,ProcessName,CPU,WorkingSet64 | ConvertTo-Json -Compress",
    25000,
  );
  const arr = Array.isArray(parsed) ? parsed : parsed ? [parsed] : [];
  const data = arr
    .map((p) => ({
      pid: Number(p.Id),
      name: String(p.ProcessName ?? "?"),
      cpu: p.CPU == null ? null : Number(p.CPU),
      memMb: Math.round(Number(p.WorkingSet64 ?? 0) / 1048576),
    }))
    .filter((p) => p.pid > 0)
    .sort((a, b) => b.memMb - a.memMb);
  procCache = { at: now(), data };
  return data;
}

export async function killProcess(pid: number): Promise<{ ok: boolean; error?: string }> {
  if (!Number.isInteger(pid) || pid <= 0 || pid === process.pid) {
    return { ok: false, error: "invalid pid" };
  }
  if (isWin) {
    const { code } = await run("taskkill", ["/PID", String(pid), "/F"], { timeoutMs: 10000 });
    procCache = null;
    return code === 0 ? { ok: true } : { ok: false, error: `taskkill exit ${code}` };
  }
  const { code } = await run("kill", ["-9", String(pid)], { timeoutMs: 10000 });
  procCache = null;
  return code === 0 ? { ok: true } : { ok: false, error: `kill exit ${code}` };
}

// =============================================================== containers

export type ContainerInfo = {
  id: string;
  name: string;
  image: string;
  status: string;
  ports: string;
  runtime: "docker" | "podman";
};

async function containerRuntime(): Promise<"docker" | "podman" | null> {
  const { runtimeDaemon } = await import("./mise");
  return runtimeDaemon();
}

export async function listContainers(): Promise<ContainerInfo[]> {
  const rt = await containerRuntime();
  if (!rt) return [];
  const { out } = await run(rt, ["ps", "-a", "--format", "json"], {
    timeoutMs: 15000,
    maxBuffer: 8 * 1024 * 1024,
  });
  try {
    const parsed = JSON.parse(out.trim() || "[]");
    const arr = Array.isArray(parsed) ? parsed : [parsed];
    const fmtPorts = (p: unknown): string => {
      if (Array.isArray(p)) {
        return p
          .map((x: any) =>
            typeof x === "object" && x !== null
              ? `${x.host_ip ?? ""}:${x.host_port ?? ""}->${x.container_port ?? ""}/${x.protocol ?? "tcp"}`
              : String(x),
          )
          .join(", ");
      }
      return String(p ?? "");
    };
    return arr
      .map((c: any) => ({
        id: String(c.ID ?? c.Id ?? "").slice(0, 12),
        name: String(c.Names ?? c.Name ?? "?"),
        image: String(c.Image ?? c.ImageName ?? "?"),
        status: String(c.Status ?? c.State ?? "?"),
        ports: fmtPorts(c.Ports ?? c.ports),
        runtime: rt,
      }))
      .filter((c) => c.name !== "?");
  } catch {
    return [];
  }
}

export async function containerAction(
  name: string,
  action: "start" | "stop" | "restart",
): Promise<{ ok: boolean; error?: string }> {
  if (!/^[\w./:-]+$/.test(name)) return { ok: false, error: "bad name" };
  const rt = await containerRuntime();
  if (!rt) return { ok: false, error: "no container runtime" };
  const { code, out } = await run(rt, [action, name], { timeoutMs: 60000 });
  return code === 0 ? { ok: true } : { ok: false, error: out.slice(0, 300) || `exit ${code}` };
}

export async function containerLogs(name: string, tail = 200): Promise<string[]> {
  if (!/^[\w./:-]+$/.test(name)) return [];
  const rt = await containerRuntime();
  if (!rt) return [];
  const { out } = await run(rt, ["logs", "--tail", String(Math.min(tail, 1000)), name], {
    timeoutMs: 20000,
    maxBuffer: 4 * 1024 * 1024,
  });
  return out.split(/\r?\n/).filter(Boolean).slice(-tail);
}

// ================================================================== git info

export type GitInfo = {
  path: string;
  branch: string | null;
  dirty: number;
  remote: string | null;
  lastCommit: string | null;
  isGitHub: boolean;
  log: string[];
};

export async function gitInfo(path: string): Promise<GitInfo | null> {
  if (!existsSync(join(path, ".git"))) return null;
  const git = (args: string[]) => run("git", ["-C", path, ...args], { timeoutMs: 15000 });
  const [branch, status, remote, log, recent] = await Promise.all([
    git(["branch", "--show-current"]),
    git(["status", "--porcelain"]),
    git(["remote", "get-url", "origin"]),
    git(["log", "-1", "--oneline"]),
    git(["log", "-8", "--oneline"]),
  ]);
  const remoteUrl = remote.out.trim() || null;
  return {
    path,
    branch: branch.out.trim() || null,
    dirty: status.out.split("\n").filter((l) => l.trim()).length,
    remote: remoteUrl,
    lastCommit: log.out.trim() || null,
    isGitHub: !!remoteUrl && /github\.com/i.test(remoteUrl),
    log: recent.out
      .split("\n")
      .map((l) => l.trim())
      .filter(Boolean),
  };
}

export async function gitPull(path: string): Promise<{ ok: boolean; out: string }> {
  if (!existsSync(join(path, ".git"))) return { ok: false, out: "not a git repo" };
  const { code, out } = await run("git", ["-C", path, "pull", "--ff-only"], {
    timeoutMs: 120000,
    maxBuffer: 1024 * 1024,
  });
  return { ok: code === 0, out: out.slice(-2000) };
}

// ================================================================== monitor

export type SystemStats = {
  cpuPercent: number | null;
  memTotalMb: number;
  memUsedMb: number;
  memPercent: number;
  uptimeSec: number | null;
};

let statsCache: { at: number; data: SystemStats } | null = null;
const STATS_TTL_MS = 2000;

export async function systemStats(): Promise<SystemStats> {
  if (statsCache && now() - statsCache.at < STATS_TTL_MS) return statsCache.data;
  const os = await import("node:os");
  const total = Math.round(os.totalmem() / 1048576);
  const free = Math.round(os.freemem() / 1048576);
  let cpu: number | null = null;
  let uptime: number | null = null;
  if (isWin) {
    // one PowerShell spawn for both values — they were two separate spawns
    // before, and the monitor polls this every few seconds.
    const parsed = await psJson<{ cpu?: number; up?: number }>(
      "$cpu=(Get-CimInstance Win32_Processor | Measure-Object -Property LoadPercentage -Average).Average;" +
        "$up=[math]::Round(((Get-Date)-(Get-CimInstance Win32_OperatingSystem).LastBootUpTime).TotalSeconds);" +
        "ConvertTo-Json @{cpu=$cpu;up=$up}",
      10000,
    );
    cpu = typeof parsed?.cpu === "number" ? Math.round(parsed.cpu) : null;
    uptime = typeof parsed?.up === "number" ? parsed.up : null;
  } else {
    const loads = os.loadavg();
    cpu = Math.min(100, Math.round(loads[0] * 100));
    uptime = Math.round(os.uptime());
  }
  const data: SystemStats = {
    cpuPercent: cpu,
    memTotalMb: total,
    memUsedMb: total - free,
    memPercent: Math.round(((total - free) / Math.max(total, 1)) * 100),
    uptimeSec: uptime,
  };
  statsCache = { at: now(), data };
  return data;
}

// ================================================================ tasks

export type ScheduledTask = { name: string; nextRun: string; status: string };

export async function listScheduledTasks(): Promise<ScheduledTask[]> {
  const { out } = await run("schtasks", ["/query", "/fo", "csv", "/nh"], {
    timeoutMs: 20000,
    maxBuffer: 8 * 1024 * 1024,
  });
  return out
    .split(/\r?\n/)
    .slice(1)
    .map((l) => {
      const m = l.match(/^"((?:[^"]|"")*)","((?:[^"]|"")*)","((?:[^"]|"")*)"/);
      if (!m) return null;
      return {
        name: m[1].replace(/""/g, '"'),
        nextRun: m[2],
        status: m[3],
      };
    })
    .filter((t): t is ScheduledTask => !!t && !t.name.startsWith("\\Microsoft\\"))
    .slice(0, 300);
}

// ============================================================== autostart

export type AutostartItem = {
  name: string;
  command: string;
  source: "HKCU" | "HKLM" | "HKLM32" | "startup-folder";
};

const RUN_KEYS: [AutostartItem["source"], string][] = [
  ["HKCU", "HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Run"],
  ["HKLM", "HKLM\\Software\\Microsoft\\Windows\\CurrentVersion\\Run"],
  ["HKLM32", "HKLM\\Software\\WOW6432Node\\Microsoft\\Windows\\CurrentVersion\\Run"],
];

export async function listAutostart(): Promise<AutostartItem[]> {
  const items: AutostartItem[] = [];
  if (!isWin) return items;
  for (const [source, key] of RUN_KEYS) {
    const { out } = await run("reg", ["query", key], { timeoutMs: 10000 });
    for (const line of out.split(/\r?\n/)) {
      const m = line.match(/^\s+(\S+)\s+REG_SZ\s+(.+)$/);
      if (m) items.push({ name: m[1], command: m[2].trim(), source });
    }
  }
  const startup = join(
    process.env.APPDATA ?? "",
    "Microsoft",
    "Windows",
    "Start Menu",
    "Programs",
    "Startup",
  );
  try {
    for (const e of readdirSync(startup)) {
      items.push({ name: e, command: join(startup, e), source: "startup-folder" });
    }
  } catch {
    /* none */
  }
  return items;
}

export async function removeAutostart(item: {
  name: string;
  source: string;
}): Promise<{ ok: boolean; error?: string }> {
  if (!isWin) return { ok: false, error: "windows only" };
  try {
    if (item.source === "startup-folder") {
      const { rmSync } = await import("node:fs");
      rmSync(
        join(
          process.env.APPDATA ?? "",
          "Microsoft",
          "Windows",
          "Start Menu",
          "Programs",
          "Startup",
          item.name,
        ),
        { force: true },
      );
      return { ok: true };
    }
    const key =
      item.source === "HKCU"
        ? "HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Run"
        : item.source === "HKLM32"
          ? "HKLM\\Software\\WOW6432Node\\Microsoft\\Windows\\CurrentVersion\\Run"
          : "HKLM\\Software\\Microsoft\\Windows\\CurrentVersion\\Run";
    const { code, out } = await run("reg", ["delete", key, "/v", item.name, "/f"], {
      timeoutMs: 10000,
    });
    return code === 0 ? { ok: true } : { ok: false, error: out.slice(0, 200) || `exit ${code}` };
  } catch (e: any) {
    return { ok: false, error: e?.message ?? "failed" };
  }
}

// ============================================================== services

export type ServiceInfo = { name: string; displayName: string; status: string; startType: string };

export async function listServices(): Promise<ServiceInfo[]> {
  if (!isWin) return [];
  const parsed = await psJson<any[]>(
    "Get-Service | Select-Object Name,DisplayName,Status,StartType | ConvertTo-Json -Compress",
    30000,
  );
  const arr = Array.isArray(parsed) ? parsed : parsed ? [parsed] : [];
  const SVC_STATUS: Record<string, string> = {
    "1": "Stopped",
    "2": "StartPending",
    "3": "StopPending",
    "4": "Running",
    "5": "ContinuePending",
    "6": "PausePending",
    "7": "Paused",
  };
  const SVC_START: Record<string, string> = {
    "0": "Boot",
    "1": "System",
    "2": "Automatic",
    "3": "Manual",
    "4": "Disabled",
  };
  const mapEnum = (v: unknown, table: Record<string, string>) => {
    const s = String(v ?? "?");
    return table[s] ?? s;
  };
  return arr
    .map((s) => ({
      name: String(s.Name ?? ""),
      displayName: String(s.DisplayName ?? s.Name ?? ""),
      status: mapEnum(s.Status, SVC_STATUS),
      startType: mapEnum(s.StartType, SVC_START),
    }))
    .filter((s) => s.name)
    .sort((a, b) => a.displayName.localeCompare(b.displayName));
}

// ==================================================================== fs

export type FsEntry = { name: string; path: string; kind: "dir" | "file" | "link"; size: number };

export async function listDir(
  path: string,
): Promise<{ path: string; entries: FsEntry[] } | { error: string }> {
  const abs = normalize(path);
  if (!pathAllowed(abs)) return { error: "path must be inside a drive root" };
  try {
    const entries: FsEntry[] = [];
    for (const e of readdirSync(abs, { withFileTypes: true }).slice(0, 500)) {
      if (e.name.startsWith(".") && e.name !== ".git") continue;
      const p = join(abs, e.name);
      let size = 0;
      try {
        if (e.isFile()) size = statSync(p).size;
      } catch {
        /* ignore */
      }
      entries.push({
        name: e.name,
        path: p,
        kind: e.isDirectory() ? "dir" : e.isSymbolicLink() ? "link" : "file",
        size,
      });
    }
    entries.sort((a, b) =>
      a.kind === b.kind ? a.name.localeCompare(b.name) : a.kind === "dir" ? -1 : 1,
    );
    return { path: abs, entries };
  } catch (e: any) {
    return { error: e?.message ?? "cannot read directory" };
  }
}

// =============================================================== tunnels

export type TunnelTool = { name: string; command: string; installed: boolean };

export async function listTunnels(): Promise<TunnelTool[]> {
  const candidates = [
    { name: "cloudflared", command: "cloudflared" },
    { name: "ngrok", command: "ngrok" },
    { name: "localtunnel", command: "lt" },
  ];
  return Promise.all(candidates.map(async (c) => ({ ...c, installed: await hasCmd(c.command) })));
}

// ---- live quick tunnels (cloudflared trycloudflare) ----

export type ActiveTunnel = {
  id: string;
  port: number;
  url: string | null;
  startedAt: number;
};

const activeTunnels = new Map<string, ActiveTunnel & { proc: ReturnType<typeof bunSpawn> }>();

export function exposeTunnel(port: number): { ok: boolean; id?: string; error?: string } {
  if (!Number.isInteger(port) || port < 1 || port > 65535) return { ok: false, error: "bad port" };
  const existing = [...activeTunnels.values()].find((t) => t.port === port);
  if (existing) return { ok: true, id: existing.id };
  const id = `tun-${Date.now().toString(36)}`;
  let proc: ReturnType<typeof bunSpawn>;
  try {
    proc = bunSpawn(
      ["cloudflared", "tunnel", "--url", `http://localhost:${port}`, "--no-autoupdate"],
      { stdout: "pipe", stderr: "pipe" },
    );
  } catch (e: any) {
    return { ok: false, error: e?.message ?? "spawn failed" };
  }
  const t = { id, port, url: null as string | null, startedAt: now(), proc };
  activeTunnels.set(id, t);
  const onData = (text: string) => {
    const m = text.match(/https:\/\/[a-z0-9-]+\.trycloudflare\.com/i);
    if (m && !t.url) t.url = m[0];
  };
  void (async () => {
    const dec = new TextDecoder();
    for (const stream of [proc.stdout, proc.stderr]) {
      if (!stream) continue;
      const reader = (stream as ReadableStream<Uint8Array>).getReader();
      try {
        for (;;) {
          const { done, value } = await reader.read();
          if (done) break;
          onData(dec.decode(value, { stream: true }));
        }
      } catch {
        /* closed */
      }
    }
  })();
  void proc.exited.then(() => activeTunnels.delete(id));
  return { ok: true, id };
}

export function listActiveTunnels(): ActiveTunnel[] {
  return [...activeTunnels.values()].map(({ proc: _proc, ...t }) => t);
}

export function stopTunnel(id: string): { ok: boolean } {
  const t = activeTunnels.get(id);
  if (t) {
    try {
      t.proc.kill();
    } catch {
      /* already dead */
    }
    activeTunnels.delete(id);
  }
  return { ok: true };
}

// ================================================================= github

export type GithubRepo = {
  name: string;
  nameWithOwner: string;
  url: string;
  description: string;
  updatedAt: string;
  isPrivate: boolean;
};

export async function githubStatus(): Promise<{
  installed: boolean;
  authed: boolean;
  user?: string;
}> {
  if (!(await hasCmd("gh"))) return { installed: false, authed: false };
  const { code, out } = await run("gh", ["auth", "status"], { timeoutMs: 15000 });
  const user = out.match(/account\s+(\S+)/)?.[1];
  return { installed: true, authed: code === 0, user };
}

export async function githubRepos(): Promise<GithubRepo[]> {
  if (!(await hasCmd("gh"))) return [];
  const { out } = await run(
    "gh",
    [
      "repo",
      "list",
      "--limit",
      "40",
      "--json",
      "name,nameWithOwner,url,description,updatedAt,isPrivate",
    ],
    { timeoutMs: 30000, maxBuffer: 4 * 1024 * 1024 },
  );
  try {
    return JSON.parse(out.trim() || "[]") as GithubRepo[];
  } catch {
    return [];
  }
}

// ================================================================== vault

import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";
import { readFileSync as rf, writeFileSync as wf, mkdirSync, rmSync } from "node:fs";

const VAULT_DIR = dataDir();
const VAULT_FILE = join(VAULT_DIR, "vault.json");
const VAULT_KEY_FILE = join(VAULT_DIR, "vault.key");

type VaultEntry = { value: string; note: string; updatedAt: number };
type VaultFile = { iv: string; data: string };

function vaultKey(): Buffer {
  mkdirSync(VAULT_DIR, { recursive: true });
  try {
    const k = rf(VAULT_KEY_FILE);
    if (k.length === 32) return k;
  } catch {
    /* generate */
  }
  const k = randomBytes(32);
  wf(VAULT_KEY_FILE, k);
  return k;
}

function vaultRead(): Record<string, VaultEntry> {
  try {
    const f: VaultFile = JSON.parse(rf(VAULT_FILE, "utf8"));
    const raw = Buffer.from(f.data, "base64");
    const d = createDecipheriv("aes-256-gcm", vaultKey(), Buffer.from(f.iv, "base64"));
    d.setAuthTag(raw.subarray(0, 16));
    const pt = Buffer.concat([d.update(raw.subarray(16)), d.final()]);
    return JSON.parse(pt.toString("utf8"));
  } catch {
    return {};
  }
}

function vaultWrite(entries: Record<string, VaultEntry>) {
  mkdirSync(VAULT_DIR, { recursive: true });
  const iv = randomBytes(12);
  const c = createCipheriv("aes-256-gcm", vaultKey(), iv);
  const ct = Buffer.concat([c.update(JSON.stringify(entries), "utf8"), c.final()]);
  wf(
    VAULT_FILE,
    JSON.stringify({
      iv: iv.toString("base64"),
      data: Buffer.concat([c.getAuthTag(), ct]).toString("base64"),
    }),
  );
}

export function listSecrets(): {
  key: string;
  note: string;
  updatedAt: number;
  hasValue: boolean;
}[] {
  return Object.entries(vaultRead())
    .map(([key, e]) => ({ key, note: e.note, updatedAt: e.updatedAt, hasValue: !!e.value }))
    .sort((a, b) => a.key.localeCompare(b.key));
}

export function setSecret(key: string, value: string, note = ""): { ok: boolean } {
  if (!/^[\w.@-]{1,100}$/.test(key)) return { ok: false };
  const entries = vaultRead();
  entries[key] = { value, note, updatedAt: now() };
  vaultWrite(entries);
  return { ok: true };
}

export function deleteSecret(key: string): { ok: boolean } {
  const entries = vaultRead();
  if (!(key in entries)) return { ok: false };
  delete entries[key];
  vaultWrite(entries);
  return { ok: true };
}

/** Decrypt a secret for server-side use (e.g. substituting {{vault:KEY}} in playground headers). */
export function resolveSecretRefs(input: string): string {
  return input.replace(/\{\{vault:([\w.@-]+)\}\}/g, (m, k) => vaultRead()[k]?.value ?? m);
}

// ============================================================ vault backup

export function getSecret(key: string): { value: string } | null {
  const e = vaultRead()[key];
  return e ? { value: e.value } : null;
}

export function exportSecrets(): { entries: Record<string, VaultEntry> } {
  return { entries: vaultRead() };
}

export function importSecrets(entries: Record<string, VaultEntry>): { ok: boolean; count: number } {
  const clean: Record<string, VaultEntry> = {};
  for (const [k, v] of Object.entries(entries ?? {})) {
    if (/^[\w.@-]{1,100}$/.test(k) && v && typeof v.value === "string") {
      clean[k] = {
        value: v.value,
        note: String(v.note ?? "").slice(0, 200),
        updatedAt: Number(v.updatedAt) || now(),
      };
    }
  }
  vaultWrite(clean);
  return { ok: true, count: Object.keys(clean).length };
}

// ============================================================== fs read

export type FsFileInfo = {
  path: string;
  size: number;
  kind: "text" | "image" | "binary";
  content?: string;
  truncated?: boolean;
  error?: string;
};

const TEXT_EXT = new Set([
  ".txt",
  ".md",
  ".json",
  ".jsonc",
  ".yaml",
  ".yml",
  ".toml",
  ".ini",
  ".cfg",
  ".conf",
  ".env",
  ".log",
  ".csv",
  ".ts",
  ".tsx",
  ".js",
  ".jsx",
  ".mjs",
  ".cjs",
  ".rs",
  ".go",
  ".py",
  ".java",
  ".c",
  ".h",
  ".cpp",
  ".hpp",
  ".cs",
  ".rb",
  ".php",
  ".swift",
  ".kt",
  ".html",
  ".htm",
  ".css",
  ".scss",
  ".xml",
  ".svg",
  ".sh",
  ".ps1",
  ".bat",
  ".cmd",
  ".gitignore",
  ".gitattributes",
  ".editorconfig",
  ".lock",
  ".sql",
  ".graphql",
]);
const IMAGE_EXT = new Set([".png", ".jpg", ".jpeg", ".gif", ".webp", ".ico", ".bmp", ".svg"]);

function pathAllowed(abs: string): boolean {
  const norm = abs.replace(/\//g, "\\");
  return listDrives().some((d) => {
    const root = d.path.replace(/[\\/]+$/, "");
    const prefix = root.endsWith(":") ? root + "\\" : root + "/";
    return norm === root || norm === d.path || norm.startsWith(prefix);
  });
}

export function fsReadFile(filePath: string): FsFileInfo {
  const abs = normalize(filePath);
  if (!pathAllowed(abs))
    return { path: abs, size: 0, kind: "binary", error: "path must be inside a drive root" };
  try {
    const st = statSync(abs);
    if (!st.isFile()) return { path: abs, size: 0, kind: "binary", error: "not a file" };
    const ext = abs.includes(".") ? abs.slice(abs.lastIndexOf(".")).toLowerCase() : "";
    const base = basename(abs).toLowerCase();
    const isTextName =
      TEXT_EXT.has(ext) ||
      base.startsWith(".env") ||
      base === "dockerfile" ||
      base.startsWith("makefile");
    const isImage = IMAGE_EXT.has(ext);
    if (isImage) return { path: abs, size: st.size, kind: "image" };
    if (!isTextName || st.size > 2 * 1024 * 1024) {
      return { path: abs, size: st.size, kind: "binary" };
    }
    const buf = rf(abs, "utf8");
    const isBinary = buf.includes("\0");
    if (isBinary) return { path: abs, size: st.size, kind: "binary" };
    const CAP = 256 * 1024;
    const content = buf.length > CAP ? buf.slice(0, CAP) : buf;
    return {
      path: abs,
      size: st.size,
      kind: "text",
      content,
      truncated: buf.length > CAP,
    };
  } catch (e: any) {
    return { path: abs, size: 0, kind: "binary", error: e?.message ?? "cannot read file" };
  }
}

// ============================================================ program uninstall

export async function uninstallProgram(
  uninstallString: string,
): Promise<{ ok: boolean; out: string }> {
  const cmd = uninstallString.trim();
  if (!cmd || cmd.length > 1000) return { ok: false, out: "no uninstall string" };
  // UninstallString may be `"C:\path\uninstall.exe" /S` — run through cmd so quoting works
  const { code, out } = await run("cmd", ["/c", cmd], {
    timeoutMs: 120000,
    maxBuffer: 2 * 1024 * 1024,
  });
  if (code === 0) programsCache = null;
  return { ok: code === 0, out: out.slice(-2000) };
}

// ============================================================ fs write ops

const FS_WRITE_CAP = 1024 * 1024;

function driveRootOf(abs: string): string | null {
  // "C:\foo" -> "C:\\" ; refuses deleting a drive root itself
  const m = abs.replace(/\//g, "\\").match(/^([A-Za-z]:\\?)/);
  return m ? m[1] : null;
}

export function fsWriteFile(filePath: string, content: string): { ok: boolean; error?: string } {
  const abs = normalize(filePath);
  if (!pathAllowed(abs)) return { ok: false, error: "path must be inside a drive root" };
  if (Buffer.byteLength(content, "utf8") > FS_WRITE_CAP)
    return { ok: false, error: "content too large (max 1MB)" };
  try {
    if (existsSync(abs) && statSync(abs).isDirectory())
      return { ok: false, error: "path is a directory" };
    wf(abs, content);
    return { ok: true };
  } catch (e: any) {
    return { ok: false, error: e?.message ?? "write failed" };
  }
}

export function fsMkdir(dirPath: string): { ok: boolean; error?: string } {
  const abs = normalize(dirPath);
  if (!pathAllowed(abs)) return { ok: false, error: "path must be inside a drive root" };
  try {
    mkdirSync(abs, { recursive: true });
    return { ok: true };
  } catch (e: any) {
    return { ok: false, error: e?.message ?? "mkdir failed" };
  }
}

export function fsDelete(targetPath: string): { ok: boolean; error?: string } {
  const abs = normalize(targetPath);
  if (!pathAllowed(abs)) return { ok: false, error: "path must be inside a drive root" };
  const root = driveRootOf(abs);
  const norm = abs.replace(/\//g, "\\").replace(/\\+$/, "");
  if (root && norm.replace(/\\+$/, "") === root.replace(/\\+$/, ""))
    return { ok: false, error: "refusing to delete a drive root" };
  try {
    rmSync(abs, { recursive: true, force: true });
    return { ok: true };
  } catch (e: any) {
    return { ok: false, error: e?.message ?? "delete failed" };
  }
}

/** Reveal a file/folder in the OS file manager (Explorer / Finder / xdg-open). */
export async function revealPath(targetPath: string): Promise<{ ok: boolean; error?: string }> {
  const abs = normalize(targetPath);
  if (!pathAllowed(abs)) return { ok: false, error: "path must be inside a drive root" };
  try {
    if (isWin) {
      // explorer /select, works for files; for dirs it opens the folder itself
      const isDir = existsSync(abs) && statSync(abs).isDirectory();
      const arg = isDir ? abs : `/select,${abs}`;
      const child = bunSpawn(["explorer.exe", arg], { stdout: "ignore", stderr: "ignore" });
      void child.exited;
      return { ok: true };
    }
    if (platform() === "darwin") {
      const isDir = existsSync(abs) && statSync(abs).isDirectory();
      const child = bunSpawn(["open", isDir ? abs : "-R", abs], {
        stdout: "ignore",
        stderr: "ignore",
      });
      void child.exited;
      return { ok: true };
    }
    const dir = existsSync(abs) && statSync(abs).isDirectory() ? abs : join(abs, "..");
    const child = bunSpawn(["xdg-open", dir], { stdout: "ignore", stderr: "ignore" });
    void child.exited;
    return { ok: true };
  } catch (e: any) {
    return { ok: false, error: e?.message ?? "reveal failed" };
  }
}

// ============================================================ network actions

export async function flushDns(): Promise<{ ok: boolean; out: string }> {
  if (!isWin) return { ok: false, out: "windows only" };
  const { code, out } = await run("ipconfig", ["/flushdns"], { timeoutMs: 15000 });
  return { ok: code === 0, out: out.slice(-500) };
}

// ============================================================ portless aliases

import { alias as portlessAlias, unalias as portlessUnalias, portlessAvailable } from "./portless";

export type AliasInfo = { name: string; port: number; url: string };

export async function listAliases(): Promise<AliasInfo[]> {
  if (!(await portlessAvailable())) return [];
  const { out } = await run("portless", ["list"], { timeoutMs: 15000 });
  const aliases: AliasInfo[] = [];
  for (const line of out.split("\n")) {
    const m = line.match(/https:\/\/([\w-]+)\.localhost\s*->\s*localhost:(\d+)/);
    if (m) aliases.push({ name: m[1], port: Number(m[2]), url: `https://${m[1]}.localhost` });
  }
  return aliases;
}

export async function addAlias(
  name: string,
  port: number,
): Promise<{ ok: boolean; error?: string }> {
  if (!/^[a-z0-9][a-z0-9-]{0,40}$/i.test(name)) return { ok: false, error: "name must be a-z0-9-" };
  if (!Number.isInteger(port) || port < 1 || port > 65535) return { ok: false, error: "bad port" };
  const ok = await portlessAlias(name, port);
  return ok ? { ok: true } : { ok: false, error: "portless alias failed (is proxy running?)" };
}

export async function removeAlias(name: string): Promise<{ ok: boolean }> {
  await portlessUnalias(name);
  return { ok: true };
}

// ============================================================ container stats

export type ContainerStat = {
  name: string;
  cpu: string;
  memUsage: string;
  memPercent: string;
  netIo: string;
  blockIo: string;
};

export async function containerStats(): Promise<ContainerStat[]> {
  const rt = await containerRuntime();
  if (!rt) return [];
  const { out } = await run(rt, ["stats", "--no-stream", "--format", "json"], {
    timeoutMs: 20000,
    maxBuffer: 4 * 1024 * 1024,
  });
  try {
    const parsed = JSON.parse(out.trim() || "[]");
    const arr = Array.isArray(parsed) ? parsed : [parsed];
    return arr.map((c: any) => ({
      name: String(c.Name ?? c.name ?? "?"),
      cpu: String(c.CPUPerc ?? c.cpu_percent ?? "?"),
      memUsage: String(c.MemUsage ?? "?"),
      memPercent: String(c.MemPerc ?? c.mem_percent ?? "?"),
      netIo: String(c.NetIO ?? c.net_io ?? "?"),
      blockIo: String(c.BlockIO ?? c.block_io ?? "?"),
    }));
  } catch {
    return [];
  }
}

// ============================================================ network info

export type NetAdapter = {
  name: string;
  description: string;
  status: string;
  linkSpeed: string;
  ipv4: string[];
  gateway: string[];
  dns: string[];
};

export async function networkInfo(): Promise<NetAdapter[]> {
  if (!isWin) return [];
  const adapters = await psJson<any[]>(
    "Get-NetAdapter | Select-Object Name,InterfaceDescription,Status,LinkSpeed | ConvertTo-Json -Compress",
    20000,
  );
  const configs = await psJson<any[]>(
    "Get-NetIPConfiguration | Select-Object InterfaceAlias,IPv4Address,IPv4DefaultGateway,DNSServer | ConvertTo-Json -Compress",
    20000,
  );
  const cfgArr = Array.isArray(configs) ? configs : configs ? [configs] : [];
  const cfgByName = new Map<string, any>(
    cfgArr.map((c: any) => [String(c.InterfaceAlias ?? ""), c]),
  );
  const adArr = Array.isArray(adapters) ? adapters : adapters ? [adapters] : [];
  const flat = <T>(v: T | T[] | null | undefined): T[] =>
    v == null ? [] : Array.isArray(v) ? v : [v];
  return adArr
    .map((a: any) => {
      const name = String(a.Name ?? "");
      const cfg = cfgByName.get(name);
      const ip = flat<any>(cfg?.IPv4Address)
        .map((x) => String(x.IPAddress ?? ""))
        .filter(Boolean);
      const gw = flat<any>(cfg?.IPv4DefaultGateway)
        .map((x) => String(x.NextHop ?? ""))
        .filter(Boolean);
      const dns = flat<any>(cfg?.DNSServer)
        .map((x) => String(x.ServerAddress ?? ""))
        .filter(Boolean);
      return {
        name,
        description: String(a.InterfaceDescription ?? ""),
        status: String(a.Status ?? "?"),
        linkSpeed: String(a.LinkSpeed ?? "?"),
        ipv4: ip,
        gateway: gw,
        dns,
      };
    })
    .filter((a) => a.name);
}

// ============================================================ machine info

export type MachineInfo = {
  cpu: string;
  cores: number;
  threads: number;
  gpu: string[];
  ramGb: number;
  ramModules: number;
  os: string;
  osBuild: string;
  model: string;
};

export async function machineInfo(): Promise<MachineInfo | null> {
  if (!isWin) return null;
  const [cpu, ram, os, cs, gpu] = await Promise.all([
    psJson<any>(
      "Get-CimInstance Win32_Processor | Select-Object Name,NumberOfCores,NumberOfLogicalProcessors | ConvertTo-Json -Compress",
      20000,
    ),
    psJson<any[]>(
      "Get-CimInstance Win32_PhysicalMemory | Select-Object Capacity,Speed | ConvertTo-Json -Compress",
      20000,
    ),
    psJson<any>(
      "Get-CimInstance Win32_OperatingSystem | Select-Object Caption,Version,BuildNumber | ConvertTo-Json -Compress",
      20000,
    ),
    psJson<any>(
      "Get-CimInstance Win32_ComputerSystem | Select-Object Manufacturer,Model | ConvertTo-Json -Compress",
      20000,
    ),
    psJson<any[]>(
      "Get-CimInstance Win32_VideoController | Select-Object Name | ConvertTo-Json -Compress",
      20000,
    ),
  ]);
  const ramArr = Array.isArray(ram) ? ram : ram ? [ram] : [];
  const gpuArr = Array.isArray(gpu) ? gpu : gpu ? [gpu] : [];
  return {
    cpu: String(cpu?.Name ?? "?"),
    cores: Number(cpu?.NumberOfCores ?? 0),
    threads: Number(cpu?.NumberOfLogicalProcessors ?? 0),
    gpu: gpuArr.map((g: any) => String(g.Name ?? "")).filter(Boolean),
    ramGb: Math.round(
      ramArr.reduce((s: number, m: any) => s + Number(m.Capacity ?? 0), 0) / 1073741824,
    ),
    ramModules: ramArr.length,
    os: String(os?.Caption ?? "?"),
    osBuild: String(os?.BuildNumber ?? "?"),
    model: [cs?.Manufacturer, cs?.Model].filter(Boolean).join(" ") || "?",
  };
}

// ============================================================ env files

export type EnvKey = { key: string; value: string; line: number };
export type EnvFile = { file: string; path: string; keys: EnvKey[] };

const ENV_NAMES = [".env", ".env.local", ".env.development", ".env.production", ".env.test"];

function parseEnv(text: string): EnvKey[] {
  const keys: EnvKey[] = [];
  text.split(/\r?\n/).forEach((line, i) => {
    const m = line.match(/^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$/);
    if (m) keys.push({ key: m[1], value: m[2].replace(/^["']|["']$/g, ""), line: i });
  });
  return keys;
}

export function listEnvFiles(projectPath: string): EnvFile[] | { error: string } {
  const abs = normalize(projectPath);
  if (!existsSync(abs) || !statSync(abs).isDirectory()) return { error: "not a directory" };
  if (!pathAllowed(abs)) return { error: "path must be inside a drive root" };
  const files: EnvFile[] = [];
  for (const name of ENV_NAMES) {
    const p = join(abs, name);
    try {
      if (!existsSync(p)) continue;
      const st = statSync(p);
      if (st.size > 512 * 1024) continue;
      files.push({ file: name, path: p, keys: parseEnv(rf(p, "utf8")) });
    } catch {
      /* skip */
    }
  }
  return files;
}

export function envSetKey(
  projectPath: string,
  file: string,
  key: string,
  value: string,
): { ok: boolean; error?: string } {
  if (!/^[A-Za-z_][A-Za-z0-9_]{0,100}$/.test(key)) return { ok: false, error: "bad key" };
  if (!/^\.env[\w.]*$/.test(file)) return { ok: false, error: "bad file" };
  const abs = normalize(projectPath);
  if (!pathAllowed(abs)) return { ok: false, error: "path must be inside a drive root" };
  const p = join(abs, file);
  try {
    const text = existsSync(p) ? rf(p, "utf8") : "";
    const lines = text.split(/\r?\n/);
    const re = new RegExp(`^\\s*(?:export\\s+)?${key.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\s*=`);
    const idx = lines.findIndex((l) => re.test(l));
    const nl = `${key}=${value}`;
    if (idx >= 0) lines[idx] = nl;
    else {
      while (lines.length && lines[lines.length - 1].trim() === "") lines.pop();
      lines.push(nl, "");
    }
    wf(p, lines.join("\r\n"));
    return { ok: true };
  } catch (e: any) {
    return { ok: false, error: e?.message ?? "write failed" };
  }
}

export function envDeleteKey(
  projectPath: string,
  file: string,
  key: string,
): { ok: boolean; error?: string } {
  if (!/^[A-Za-z_][A-Za-z0-9_]{0,100}$/.test(key)) return { ok: false, error: "bad key" };
  if (!/^\.env[\w.]*$/.test(file)) return { ok: false, error: "bad file" };
  const abs = normalize(projectPath);
  if (!pathAllowed(abs)) return { ok: false, error: "path must be inside a drive root" };
  const p = join(abs, file);
  try {
    if (!existsSync(p)) return { ok: false, error: "file not found" };
    const lines = rf(p, "utf8").split(/\r?\n/);
    const re = new RegExp(`^\\s*(?:export\\s+)?${key.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\s*=`);
    const kept = lines.filter((l) => !re.test(l));
    wf(p, kept.join("\r\n"));
    return { ok: true };
  } catch (e: any) {
    return { ok: false, error: e?.message ?? "write failed" };
  }
}

// ============================================================ autostart add

export async function addAutostart(
  name: string,
  command: string,
): Promise<{ ok: boolean; error?: string }> {
  if (!isWin) return { ok: false, error: "windows only" };
  if (!/^[\w .()@-]{1,80}$/.test(name)) return { ok: false, error: "bad name" };
  if (!command.trim() || command.length > 500) return { ok: false, error: "bad command" };
  const ps = `New-ItemProperty -Path 'HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Run' -Name '${name.replace(/'/g, "''")}' -Value '${command.replace(/'/g, "''")}' -PropertyType String -Force | Out-Null`;
  const encoded = Buffer.from(ps, "utf16le").toString("base64");
  const { code, out } = await run("powershell", ["-NoProfile", "-EncodedCommand", encoded], {
    timeoutMs: 15000,
    stderr: false,
  });
  return code === 0 ? { ok: true } : { ok: false, error: out.slice(0, 200) || `exit ${code}` };
}

// ============================================================ sqlite browser

export type DbTable = { name: string; rows: number | null };

async function dbClient(dbPath: string) {
  const { createClient } = await import("@libsql/client");
  const abs = normalize(dbPath);
  if (!pathAllowed(abs) || !existsSync(abs)) throw new Error("bad path");
  return createClient({ url: `file:${abs}` });
}

export async function dbTables(dbPath: string): Promise<DbTable[] | { error: string }> {
  try {
    const c = await dbClient(dbPath);
    const r = await c.execute(
      "SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name",
    );
    const tables: DbTable[] = [];
    for (const row of r.rows) {
      const name = String(row.name ?? "");
      let rows: number | null = null;
      try {
        const c2 = await c.execute(`SELECT COUNT(*) AS n FROM "${name.replace(/"/g, "")}"`);
        rows = Number(c2.rows[0]?.n ?? null);
      } catch {
        /* ignore */
      }
      tables.push({ name, rows });
    }
    c.close();
    return tables;
  } catch (e: any) {
    return { error: e?.message ?? "cannot open database" };
  }
}

export async function dbRows(
  dbPath: string,
  table: string,
): Promise<{ columns: string[]; rows: Record<string, unknown>[] } | { error: string }> {
  if (!/^[\w]+$/.test(table)) return { error: "bad table name" };
  try {
    const c = await dbClient(dbPath);
    const r = await c.execute(`SELECT * FROM "${table}" LIMIT 100`);
    const columns = r.columns.map(String);
    const rows = r.rows.map((row) => {
      const o: Record<string, unknown> = {};
      columns.forEach((col, i) => {
        const v = row[col];
        o[col] =
          typeof v === "bigint" ? Number(v) : v instanceof Uint8Array ? `[blob ${v.length}B]` : v;
      });
      return o;
    });
    c.close();
    return { columns, rows };
  } catch (e: any) {
    return { error: e?.message ?? "query failed" };
  }
}

export async function gitCommitAll(
  path: string,
  message: string,
): Promise<{ ok: boolean; out: string }> {
  if (!existsSync(join(path, ".git"))) return { ok: false, out: "not a git repo" };
  const msg = message.trim() || "chore: update via my-computer";
  const add = await run("git", ["-C", path, "add", "-A"], { timeoutMs: 120000 });
  if (add.code !== 0) return { ok: false, out: add.out.slice(-2000) };
  const { code, out } = await run("git", ["-C", path, "commit", "-m", msg], {
    timeoutMs: 120000,
    maxBuffer: 1024 * 1024,
  });
  if (code === 0) return { ok: true, out };
  if (/nothing to commit/i.test(out)) return { ok: true, out: "nothing to commit" };
  return { ok: false, out: out.slice(-2000) };
}

export async function gitPush(path: string): Promise<{ ok: boolean; out: string }> {
  if (!existsSync(join(path, ".git"))) return { ok: false, out: "not a git repo" };
  const { code, out } = await run("git", ["-C", path, "push"], {
    timeoutMs: 120000,
    maxBuffer: 1024 * 1024,
  });
  return { ok: code === 0, out: out.slice(-2000) };
}

// ================================================================== exec

const BLOCKED_CMD = /\b(format|diskpart|bcdedit|shutdown|restart-computer|stop-computer)\b/i;

export async function execCommand(
  command: string,
  cwd?: string,
): Promise<{ ok: boolean; code: number | null; out: string }> {
  const cmd = command.trim();
  if (!cmd || cmd.length > 2000) return { ok: false, code: 1, out: "empty or too long" };
  if (BLOCKED_CMD.test(cmd)) return { ok: false, code: 1, out: "blocked command" };
  const dir = cwd && existsSync(cwd) ? cwd : undefined;
  const shell = isWin ? "cmd" : "sh";
  const args = isWin ? ["/c", cmd] : ["-c", cmd];
  const proc = bunSpawn([shell, ...args], {
    stdout: "pipe",
    stderr: "pipe",
    env: process.env,
    cwd: dir,
  });
  const timer = setTimeout(() => {
    try {
      proc.kill();
    } catch {
      /* dead */
    }
  }, 60000);
  try {
    const [out, err] = await Promise.all([
      new Response(proc.stdout).text(),
      new Response(proc.stderr).text(),
    ]);
    const code = await proc.exited;
    const text = (out + err).slice(-20000);
    return { ok: code === 0, code, out: text || "(no output)" };
  } finally {
    clearTimeout(timer);
  }
}

// ================================================================== search

export type SearchHit = { path: string; line: number; text: string };

export async function searchFiles(query: string, roots: string[]): Promise<SearchHit[]> {
  const q = query.trim();
  if (q.length < 2 || q.length > 200) return [];
  if (!(await hasCmd("rg"))) return [];
  const hits: SearchHit[] = [];
  for (const root of roots.slice(0, 8)) {
    if (hits.length >= 30 || !existsSync(root)) continue;
    const { out } = await run(
      "rg",
      ["--line-number", "--max-count", "3", "--max-filesize", "512K", "-e", q, root],
      { timeoutMs: 15000, maxBuffer: 512 * 1024, stderr: false },
    );
    for (const l of out.split("\n")) {
      const m = l.match(/^(.*?):(\d+):(.*)$/);
      if (m) hits.push({ path: m[1], line: Number(m[2]), text: m[3].slice(0, 200) });
      if (hits.length >= 30) break;
    }
  }
  return hits;
}

// ================================================================== connections

export type ConnInfo = {
  local: string;
  remote: string;
  pid: number | null;
  process: string;
};

export async function listConnections(): Promise<ConnInfo[]> {
  if (!isWin) return [];
  const ps = (cmd: string) =>
    run("powershell", ["-NoProfile", "-Command", cmd], {
      timeoutMs: 20000,
      maxBuffer: 4 * 1024 * 1024,
    });
  const { out } = await ps(
    "Get-NetTCPConnection -State Established | Select-Object LocalAddress,LocalPort,RemoteAddress,RemotePort,OwningProcess | ConvertTo-Json -Compress",
  );
  if (!out.trim()) return [];
  try {
    const raw = JSON.parse(out);
    const arr = (Array.isArray(raw) ? raw : [raw]).slice(0, 300);
    const pids = [...new Set(arr.map((c: any) => c.OwningProcess).filter(Boolean))].slice(0, 200);
    const names = new Map<number, string>();
    if (pids.length) {
      const { out: po } = await ps(
        `Get-Process -Id ${pids.join(",")} -ErrorAction SilentlyContinue | Select-Object Id,ProcessName | ConvertTo-Json -Compress`,
      );
      try {
        const pr = JSON.parse(po);
        for (const p of Array.isArray(pr) ? pr : [pr]) names.set(p.Id, p.ProcessName);
      } catch {
        /* ignore */
      }
    }
    return arr.map((c: any) => ({
      local: `${c.LocalAddress}:${c.LocalPort}`,
      remote: `${c.RemoteAddress}:${c.RemotePort}`,
      pid: c.OwningProcess ?? null,
      process: names.get(c.OwningProcess) ?? "",
    }));
  } catch {
    return [];
  }
}

// ================================================================== wsl

export type WslInfo = { name: string; state: string; version: number; isDefault: boolean };

export async function wslDistros(): Promise<WslInfo[]> {
  if (!isWin || !(await hasCmd("wsl.exe"))) return [];
  const { out } = await run("wsl.exe", ["-l", "-v"], { timeoutMs: 15000 });
  const text = out.replace(/\0/g, "");
  return text
    .split(/\r?\n/)
    .slice(1)
    .map((l) => l.trim())
    .filter(Boolean)
    .map((l) => {
      const parts = l.split(/\s{2,}|\t/).filter(Boolean);
      return {
        name: parts[0] ?? "",
        state: parts[1] ?? "",
        version: Number(parts[2]) || 0,
        isDefault: l.includes("*"),
      };
    })
    .filter((d) => d.name);
}

// ================================================================== images

export type ImageInfo = { repo: string; tag: string; id: string; size: string; created: string };

export async function listImages(): Promise<ImageInfo[]> {
  const rt = await containerRuntime();
  if (!rt) return [];
  const { out } = await run(
    rt,
    ["images", "--format", "{{.Repository}}|{{.Tag}}|{{.ID}}|{{.Size}}|{{.CreatedSince}}"],
    { timeoutMs: 20000, maxBuffer: 1024 * 1024 },
  );
  return out
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean)
    .map((l) => {
      const [repo = "", tag = "", id = "", size = "", created = ""] = l.split("|");
      return { repo, tag, id, size, created };
    })
    .filter((i) => i.repo);
}

export async function removeImage(ref: string): Promise<{ ok: boolean; out: string }> {
  const rt = await containerRuntime();
  if (!rt || !/^[\w./:@-]+$/.test(ref)) return { ok: false, out: "invalid ref" };
  const { code, out } = await run(rt, ["rmi", ref], { timeoutMs: 120000 });
  return { ok: code === 0, out: out.slice(-2000) };
}

export async function pruneImages(): Promise<{ ok: boolean; out: string }> {
  const rt = await containerRuntime();
  if (!rt) return { ok: false, out: "no container runtime" };
  const { code, out } = await run(rt, ["image", "prune", "-f"], { timeoutMs: 120000 });
  return { ok: code === 0, out: out.slice(-2000) };
}

// ================================================================== process detail

export async function processDetail(pid: number) {
  if (!isWin || !Number.isInteger(pid) || pid <= 0) return null;
  const { out } = await run(
    "powershell",
    [
      "-NoProfile",
      "-Command",
      `Get-CimInstance Win32_Process -Filter "ProcessId=${pid}" | Select-Object ProcessId,Name,CommandLine,ParentProcessId,ExecutablePath,CreationDate | ConvertTo-Json -Compress`,
    ],
    { timeoutMs: 15000 },
  );
  if (!out.trim()) return null;
  try {
    return JSON.parse(out);
  } catch {
    return null;
  }
}

// ================================================================== git files

export type GitFile = { status: string; file: string };

export async function gitChangedFiles(path: string): Promise<GitFile[]> {
  if (!existsSync(join(path, ".git"))) return [];
  const { out } = await run("git", ["-C", path, "status", "--porcelain"], {
    timeoutMs: 15000,
  });
  return out
    .split("\n")
    .map((l) => l.trimEnd())
    .filter(Boolean)
    .map((l) => ({ status: l.slice(0, 2).trim(), file: l.slice(3).trim() }))
    .slice(0, 100);
}

// ================================================================== cleanup suggest

export type CleanSuggestion = { id: string; label: string; path: string; sizeMb: number | null };

export async function cleanupSuggestions(): Promise<CleanSuggestion[]> {
  const candidates: [string, string][] = [
    ["npm-cache", join(homedir(), "AppData", "Local", "npm-cache")],
    ["bun-cache", join(homedir(), ".bun", "install", "cache")],
    ["pnpm-store", join(homedir(), "AppData", "Local", "pnpm", "store")],
    ["temp", tmpdir()],
  ];
  const targets = await Promise.all(
    candidates.map(async ([id, p]): Promise<CleanSuggestion | null> => {
      if (!existsSync(p)) return null;
      try {
        const { out } = await run(
          "powershell",
          [
            "-NoProfile",
            "-Command",
            `(Get-ChildItem -LiteralPath '${p.replace(/'/g, "''")}' -Recurse -Force -ErrorAction SilentlyContinue | Measure-Object Length -Sum).Sum / 1MB`,
          ],
          { timeoutMs: 30000, maxBuffer: 64 * 1024 },
        );
        const mb = Number(out.trim());
        return {
          id,
          label: id,
          path: p,
          sizeMb: Number.isFinite(mb) ? Math.round(mb) : null,
        };
      } catch {
        return { id, label: id, path: p, sizeMb: null };
      }
    }),
  );
  return targets.filter((t): t is CleanSuggestion => t !== null);
}

const CLEAN_ALLOWED: Record<string, string> = {
  "npm-cache": join(homedir(), "AppData", "Local", "npm-cache"),
  "bun-cache": join(homedir(), ".bun", "install", "cache"),
  "pnpm-store": join(homedir(), "AppData", "Local", "pnpm", "store"),
};

export async function runCleanupTarget(id: string): Promise<{ ok: boolean; out: string }> {
  const p = CLEAN_ALLOWED[id];
  if (!p || !existsSync(p)) return { ok: false, out: "unknown target" };
  const { code, out } = await run(
    "powershell",
    [
      "-NoProfile",
      "-Command",
      `Get-ChildItem -LiteralPath '${p.replace(/'/g, "''")}' -Force -ErrorAction SilentlyContinue | Remove-Item -Recurse -Force -ErrorAction SilentlyContinue; "done"`,
    ],
    { timeoutMs: 120000 },
  );
  return { ok: code === 0, out: out.slice(-2000) };
}

// ================================================================== health path

export async function pingHealth(pathOrUrl: string): Promise<{ ok: boolean; ms: number | null }> {
  try {
    const t0 = now();
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 5000);
    const res = await fetch(pathOrUrl, { signal: ctrl.signal, redirect: "manual" });
    clearTimeout(timer);
    return { ok: res.status < 500, ms: now() - t0 };
  } catch {
    return { ok: false, ms: null };
  }
}

// ================================================================== backup

function backupZipPath(): string {
  return join(tmpdir(), `my-computer-backup-${Date.now()}.zip`);
}

export async function createBackup(): Promise<{ ok: boolean; path?: string; out: string }> {
  const src = dataDir();
  if (!existsSync(src)) return { ok: false, out: "data dir missing" };
  const zip = backupZipPath();
  const inner = src.endsWith("\\") ? src.slice(0, -1) : src;
  const { code, out } = await run(
    "powershell",
    [
      "-NoProfile",
      "-Command",
      `Compress-Archive -Path '${inner}\\*' -DestinationPath '${zip}' -Force; "done"`,
    ],
    { timeoutMs: 300000, maxBuffer: 1024 * 1024 },
  );
  if (code !== 0 || !existsSync(zip)) return { ok: false, out: out.slice(-1000) };
  return { ok: true, path: zip, out: zip };
}

export async function restoreBackup(zipPath: string): Promise<{ ok: boolean; out: string }> {
  if (!existsSync(zipPath) || !zipPath.toLowerCase().endsWith(".zip")) {
    return { ok: false, out: "zip not found" };
  }
  const dest = dataDir();
  const { code, out } = await run(
    "powershell",
    [
      "-NoProfile",
      "-Command",
      `Expand-Archive -Path '${zipPath.replace(/'/g, "''")}' -DestinationPath '${dest.replace(/'/g, "''")}' -Force; "done"`,
    ],
    { timeoutMs: 300000, maxBuffer: 1024 * 1024 },
  );
  return { ok: code === 0, out: out.slice(-1000) };
}

// ---------- mini scheduler + notifications ----------

const { HubJobs, Notifications } = schema;

export async function hubNotify(kind: string, title: string, body = "") {
  await db.insert(Notifications).values({ kind, title, body: body.slice(0, 500), ts: Date.now() });
}

export async function hubNotifications() {
  const rows = await db
    .select()
    .from(Notifications)
    .orderBy(desc(Notifications.ts))
    .limit(100)
    .all();
  return rows;
}

export async function hubNotificationsRead(ids?: number[]) {
  if (ids?.length) {
    for (const id of ids)
      await db.update(Notifications).set({ read: 1 }).where(eq(Notifications.id, id));
  } else {
    await db.update(Notifications).set({ read: 1 });
  }
  return { ok: true };
}

export async function hubJobs() {
  return db.select().from(HubJobs).orderBy(desc(HubJobs.createdAt)).all();
}

export async function hubJobCreate(input: { name: string; command: string; everyMin: number }) {
  const id = crypto.randomUUID().slice(0, 8);
  await db.insert(HubJobs).values({
    id,
    name: input.name.slice(0, 80),
    command: input.command,
    everyMin: Math.max(1, Math.min(10080, input.everyMin | 0)),
    createdAt: Date.now(),
  });
  return { id };
}

export async function hubJobUpdate(
  id: string,
  patch: { enabled?: boolean; name?: string; command?: string; everyMin?: number },
) {
  const row = await db.select().from(HubJobs).where(eq(HubJobs.id, id)).get();
  if (!row) return null;
  await db
    .update(HubJobs)
    .set({
      ...(patch.enabled !== undefined ? { enabled: patch.enabled ? 1 : 0 } : {}),
      ...(patch.name !== undefined ? { name: patch.name.slice(0, 80) } : {}),
      ...(patch.command !== undefined ? { command: patch.command } : {}),
      ...(patch.everyMin !== undefined
        ? { everyMin: Math.max(1, Math.min(10080, patch.everyMin | 0)) }
        : {}),
    })
    .where(eq(HubJobs.id, id));
  return { ok: true };
}

export async function hubJobDelete(id: string) {
  await db.delete(HubJobs).where(eq(HubJobs.id, id));
  return { ok: true };
}

export async function runJobNow(id: string) {
  await runJob(id);
  return { ok: true };
}

async function runJob(id: string) {
  const job = await db.select().from(HubJobs).where(eq(HubJobs.id, id)).get();
  if (!job) return;
  const r = await execCommand(job.command);
  const status = r.code === 0 ? "ok" : `exit ${r.code}`;
  await db
    .update(HubJobs)
    .set({ lastRunAt: Date.now(), lastStatus: status })
    .where(eq(HubJobs.id, id));
  await hubNotify(
    r.code === 0 ? "info" : "error",
    `Job "${job.name}" ${r.code === 0 ? "done" : "failed"}`,
    `${status}\n${r.out.slice(-300)}`,
  );
}

/** called every minute from index.ts */
export async function hubJobsTick() {
  const jobs = await db.select().from(HubJobs).where(eq(HubJobs.enabled, 1)).all();
  const now = Date.now();
  for (const j of jobs) {
    const due = !j.lastRunAt || now - j.lastRunAt >= j.everyMin * 60_000;
    if (due) runJob(j.id).catch(() => {});
  }
}
