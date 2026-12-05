import { spawn } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { hasCmd, portOpen, probe } from "./mise";

/**
 * portless.sh integration — gives every deployed app a stable
 * https://<slug>.localhost URL through the local portless proxy.
 * Everything here is best-effort: when the portless binary or proxy is
 * missing, deploys still work on plain localhost:<port>.
 */

const stateDir = () => join(homedir(), ".portless");

let binCache: Promise<boolean> | null = null;
export function portlessAvailable(): Promise<boolean> {
  return (binCache ??= hasCmd("portless"));
}

/** Spawn `portless <args>` and resolve with combined output. */
function run(args: string[], timeoutMs = 15000): Promise<string> {
  return new Promise((resolve) => {
    const child = spawn("portless", args, {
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

let proxyStarted = false;

/** Make sure the portless proxy daemon is up (idempotent, fire-and-forget). */
export async function ensureProxy() {
  if (!(await portlessAvailable()) || proxyStarted) return;
  proxyStarted = true;
  // `proxy start` stays in the foreground when it launches the daemon — detach it
  spawn("portless", ["proxy", "start"], {
    stdio: "ignore",
    shell: process.platform === "win32",
    detached: true,
  }).unref();
}

/** Register (or refresh) https://<name>.localhost -> 127.0.0.1:<port>. */
export async function alias(name: string, port: number): Promise<boolean> {
  if (!(await portlessAvailable())) return false;
  const slug = name.toLowerCase().replace(/[^a-z0-9-]+/g, "-").replace(/^-+|-+$/g, "");
  if (!slug) return false;
  await ensureProxy();
  const out = await run(["alias", slug, String(port)]);
  return /registered/i.test(out) || /already/i.test(out) || out.length === 0;
}

export async function unalias(name: string): Promise<void> {
  if (!(await portlessAvailable())) return;
  const slug = name.toLowerCase().replace(/[^a-z0-9-]+/g, "-").replace(/^-+|-+$/g, "");
  if (!slug) return;
  await run(["alias", "--remove", slug], 10000);
}

/** https://<slug>.localhost when portless is installed, else null. */
export async function prettyUrl(slug: string): Promise<string | null> {
  if (!(await portlessAvailable())) return null;
  return `https://${slug.toLowerCase()}.localhost`;
}

/** Port the proxy listens on (from its state file), for status display. */
export function proxyPort(): number | null {
  try {
    const f = join(stateDir(), "proxy.port");
    if (!existsSync(f)) return null;
    const n = Number(readFileSync(f, "utf8").trim());
    return Number.isInteger(n) && n > 0 ? n : null;
  } catch {
    return null;
  }
}

/** Quick health for /api/system: is the proxy accepting connections? */
export async function proxyUp(): Promise<boolean> {
  const p = proxyPort() ?? 443;
  return portOpen(p, 1500);
}

export async function portlessVersion(): Promise<string> {
  if (!(await portlessAvailable())) return "not found";
  const out = await probe("portless", ["--version"], 8000);
  return out ? out.split(/\r?\n/)[0] : "installed";
}
