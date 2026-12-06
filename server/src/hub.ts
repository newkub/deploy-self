import { spawn } from "node:child_process";
import { existsSync, readdirSync, statfsSync, statSync } from "node:fs";
import { homedir, tmpdir, platform } from "node:os";
import { basename, join, normalize } from "node:path";
import { hasCmd, probe } from "./mise";
import { detectProject } from "./projects";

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
  return new Promise((resolve) => {
    const child = spawn(cmd, args, {
      stdio: ["ignore", "pipe", "pipe"],
      shell: isWin,
    });
    let out = "";
    let truncated = false;
    const cap = opts.maxBuffer ?? 4 * 1024 * 1024;
    const timer = setTimeout(() => {
      child.kill();
      resolve({ code: null, out });
    }, opts.timeoutMs ?? 20000);
    const feed = (d: Buffer) => {
      if (out.length < cap) out += d.toString();
      else truncated = true;
    };
    child.stdout?.on("data", feed);
    if (opts.stderr !== false) child.stderr?.on("data", feed);
    child.on("error", () => {
      clearTimeout(timer);
      resolve({ code: 1, out });
    });
    child.on("close", (code) => {
      clearTimeout(timer);
      resolve({ code, out: truncated ? out + "\n[output truncated]" : out });
    });
  });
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

const MARKERS = [".git", "package.json", "Cargo.toml", "go.mod", "pyproject.toml", "pom.xml", "build.gradle", "composer.json", "pubspec.yaml"];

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

type Program = { name: string; version: string; publisher: string };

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
    "Select-Object DisplayName,DisplayVersion,Publisher | ConvertTo-Json -Compress",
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
    { id: "bun-cache", label: "Bun install cache", path: join(homedir(), ".bun", "install", "cache") },
    { id: "npm-cache", label: "npm cache", path: join(roaming, "npm-cache") },
    { id: "mise-downloads", label: "mise downloads", path: join(homedir(), ".local", "share", "mise", "downloads") },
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
export async function runCleanup(ids: string[]): Promise<{ id: string; freed: number; error?: string }[]> {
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
};

export async function gitInfo(path: string): Promise<GitInfo | null> {
  if (!existsSync(join(path, ".git"))) return null;
  const git = (args: string[]) => run("git", ["-C", path, ...args], { timeoutMs: 15000 });
  const [branch, status, remote, log] = await Promise.all([
    git(["branch", "--show-current"]),
    git(["status", "--porcelain"]),
    git(["remote", "get-url", "origin"]),
    git(["log", "-1", "--oneline"]),
  ]);
  const remoteUrl = remote.out.trim() || null;
  return {
    path,
    branch: branch.out.trim() || null,
    dirty: status.out.split("\n").filter((l) => l.trim()).length,
    remote: remoteUrl,
    lastCommit: log.out.trim() || null,
    isGitHub: !!remoteUrl && /github\.com/i.test(remoteUrl),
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

export async function systemStats(): Promise<SystemStats> {
  const total = Math.round((await import("node:os")).totalmem() / 1048576);
  const free = Math.round((await import("node:os")).freemem() / 1048576);
  let cpu: number | null = null;
  let uptime: number | null = null;
  if (isWin) {
    const parsed = await psJson<number>(
      "(Get-CimInstance Win32_Processor | Measure-Object -Property LoadPercentage -Average).Average",
      10000,
    );
    cpu = typeof parsed === "number" ? Math.round(parsed) : null;
    const up = await psJson<number>(
      "[math]::Round(((Get-Date) - (Get-CimInstance Win32_OperatingSystem).LastBootUpTime).TotalSeconds)",
      10000,
    );
    uptime = typeof up === "number" ? up : null;
  } else {
    const loads = (await import("node:os")).loadavg();
    cpu = Math.min(100, Math.round(loads[0] * 100));
    uptime = Math.round((await import("node:os")).uptime());
  }
  return {
    cpuPercent: cpu,
    memTotalMb: total,
    memUsedMb: total - free,
    memPercent: Math.round(((total - free) / Math.max(total, 1)) * 100),
    uptimeSec: uptime,
  };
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
    .filter((t): t is ScheduledTask => !!t && !t.name.startsWith("\Microsoft\\"))
    .slice(0, 300);
}

// ============================================================== autostart

export type AutostartItem = {
  name: string;
  command: string;
  source: "HKCU" | "HKLM" | "HKLM32" | "startup-folder";
};

const RUN_KEYS: [AutostartItem["source"], string][] = [
  ["HKCU", "HKCU\Software\Microsoft\Windows\CurrentVersion\Run"],
  ["HKLM", "HKLM\Software\Microsoft\Windows\CurrentVersion\Run"],
  ["HKLM32", "HKLM\Software\WOW6432Node\Microsoft\Windows\CurrentVersion\Run"],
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
    "Microsoft", "Windows", "Start Menu", "Programs", "Startup",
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
          "Microsoft", "Windows", "Start Menu", "Programs", "Startup",
          item.name,
        ),
        { force: true },
      );
      return { ok: true };
    }
    const key =
      item.source === "HKCU"
        ? "HKCU\Software\Microsoft\Windows\CurrentVersion\Run"
        : item.source === "HKLM32"
          ? "HKLM\Software\WOW6432Node\Microsoft\Windows\CurrentVersion\Run"
          : "HKLM\Software\Microsoft\Windows\CurrentVersion\Run";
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
    "1": "Stopped", "2": "StartPending", "3": "StopPending", "4": "Running",
    "5": "ContinuePending", "6": "PausePending", "7": "Paused",
  };
  const SVC_START: Record<string, string> = {
    "0": "Boot", "1": "System", "2": "Automatic", "3": "Manual", "4": "Disabled",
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

export async function listDir(path: string): Promise<{ path: string; entries: FsEntry[] } | { error: string }> {
  const abs = normalize(path);
  const allowed = listDrives().some(
    (d) => abs === d.path || abs.startsWith(d.path + "\\") || abs.startsWith(d.path + "/"),
  );
  if (!allowed) return { error: "path must be inside a drive root" };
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
    entries.sort((a, b) => (a.kind === b.kind ? a.name.localeCompare(b.name) : a.kind === "dir" ? -1 : 1));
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
  return Promise.all(
    candidates.map(async (c) => ({ ...c, installed: await hasCmd(c.command) })),
  );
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

export async function githubStatus(): Promise<{ installed: boolean; authed: boolean; user?: string }> {
  if (!(await hasCmd("gh"))) return { installed: false, authed: false };
  const { code, out } = await run("gh", ["auth", "status"], { timeoutMs: 15000 });
  const user = out.match(/account\s+(\S+)/)?.[1];
  return { installed: true, authed: code === 0, user };
}

export async function githubRepos(): Promise<GithubRepo[]> {
  if (!(await hasCmd("gh"))) return [];
  const { out } = await run(
    "gh",
    ["repo", "list", "--limit", "40", "--json", "name,nameWithOwner,url,description,updatedAt,isPrivate"],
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
import { readFileSync as rf, writeFileSync as wf, mkdirSync } from "node:fs";

const VAULT_DIR = join(homedir(), ".deploy-self");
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
  wf(VAULT_FILE, JSON.stringify({ iv: iv.toString("base64"), data: Buffer.concat([c.getAuthTag(), ct]).toString("base64") }));
}

export function listSecrets(): { key: string; note: string; updatedAt: number; hasValue: boolean }[] {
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
