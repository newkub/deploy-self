// Detached restart helper — spawned by POST /api/hub/server/restart.
// Waits for the old server to release the port, then imports the real
// entrypoint. Run via `cmd /c start` so it survives the parent's exit.
import { connect } from "node:net";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

const port = Number(process.env.PORT ?? 7400);
const entry = pathToFileURL(join(import.meta.dir, "index.ts")).href;

const waitForPort = () =>
  new Promise<void>((resolve) => {
    const c = connect(port, "127.0.0.1");
    c.on("connect", () => {
      c.destroy();
      setTimeout(waitForPort, 300);
    });
    c.on("error", () => resolve());
  });

await waitForPort();
await import(entry);
