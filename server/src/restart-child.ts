// Detached restart helper — spawned by POST /api/hub/server/restart.
// Polls :7400 with fetch until the old server releases it, then imports
// the real entrypoint. Run detached so it survives the parent's exit.
import { join } from "node:path";
import { pathToFileURL } from "node:url";

const port = Number(process.env.PORT ?? 7400);
const entry = pathToFileURL(join(import.meta.dir, "index.ts")).href;
const url = `http://127.0.0.1:${port}/`;

const waitForPort = async () => {
  for (let i = 0; i < 120; i++) {
    try {
      await fetch(url, { signal: AbortSignal.timeout(800) });
    } catch {
      return; // connection refused — port is free
    }
    await new Promise((r) => setTimeout(r, 250));
  }
};

await waitForPort();
await import(entry);
