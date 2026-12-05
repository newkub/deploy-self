import { spawn, type ChildProcess } from "node:child_process";

const running = new Map<string, ChildProcess>();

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

/** Run a short command and resolve with its first stdout line (for status checks). */
export function probe(cmd: string, args: string[], timeoutMs = 8000): Promise<string> {
  return new Promise((resolve) => {
    const child = spawn(cmd, args, { stdio: ["ignore", "pipe", "pipe"] });
    let out = "";
    const timer = setTimeout(() => {
      child.kill();
      resolve("");
    }, timeoutMs);
    child.stdout?.on("data", (d) => (out += d.toString()));
    child.on("error", () => {
      clearTimeout(timer);
      resolve("");
    });
    child.on("close", () => {
      clearTimeout(timer);
      resolve(out.split(/\r?\n/).find((l) => l.trim())?.trim() ?? "");
    });
  });
}
