import { spawn, type ChildProcess } from "node:child_process";

/**
 * Long-running host processes (local/git project deploys).
 * Unlike mise tasks these don't exit — we track the child, stream its
 * output into the app's log, and kill the whole tree on stop.
 */

const procs = new Map<string, ChildProcess>();
/** slugs whose next exit was requested via stopProcess — consumed on close. */
const expectedStops = new Set<string>();

type LineFn = (line: string) => void;

/** Returns a flush() that emits any partial last line. */
function pipe(child: ChildProcess, onLine: LineFn): () => void {
  let buf = "";
  const feed = (chunk: Buffer) => {
    buf += chunk.toString("utf8");
    const parts = buf.split(/\r?\n/);
    buf = parts.pop() ?? "";
    for (const p of parts) if (p.trim()) onLine(p);
  };
  child.stdout?.on("data", feed);
  child.stderr?.on("data", feed);
  return () => {
    if (buf.trim()) onLine(buf);
    buf = "";
  };
}

/** Spawn a shell command in `dir` as a tracked long-running process. */
export function startProcess(opts: {
  slug: string;
  dir: string;
  command: string;
  env?: Record<string, string>;
  onLine: LineFn;
  onExit: (code: number | null, expectedStop: boolean) => void;
}) {
  stopProcess(opts.slug);
  const child = spawn(opts.command, {
    cwd: opts.dir,
    env: { ...process.env, ...opts.env },
    stdio: ["ignore", "pipe", "pipe"],
    shell: true,
    // own process group on posix so we can kill the whole tree
    detached: process.platform !== "win32",
  });
  procs.set(opts.slug, child);
  const flush = pipe(child, opts.onLine);
  child.on("error", (err) => {
    opts.onLine(`[my-computer] failed to spawn: ${err.message}`);
    procs.delete(opts.slug);
    opts.onExit(1, expectedStops.delete(opts.slug));
  });
  child.on("close", (code) => {
    flush();
    procs.delete(opts.slug);
    opts.onExit(code, expectedStops.delete(opts.slug));
  });
  return child;
}

/** Kill the tracked process (and its children on Windows via taskkill /T). */
export function stopProcess(slug: string) {
  const child = procs.get(slug);
  if (!child || child.killed || child.exitCode !== null) return false;
  expectedStops.add(slug);
  try {
    if (process.platform === "win32" && child.pid) {
      spawn("taskkill", ["/pid", String(child.pid), "/T", "/F"], { stdio: "ignore", shell: true });
    } else {
      try {
        process.kill(-(child.pid ?? 0), "SIGTERM");
      } catch {
        child.kill("SIGTERM");
      }
    }
  } catch {
    try {
      child.kill();
    } catch {
      /* already gone */
    }
  }
  procs.delete(slug);
  return true;
}

export function isRunning(slug: string) {
  const child = procs.get(slug);
  return !!child && !child.killed && child.exitCode === null;
}

export function pidOf(slug: string) {
  return procs.get(slug)?.pid ?? null;
}
