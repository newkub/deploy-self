import { Elysia } from "elysia";
import { join, normalize } from "node:path";
import { fileURLToPath } from "node:url";
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import {
  appLogs,
  deleteApp,
  deploy,
  detectLocalProject,
  getApp,
  getAppEnv,
  getSystemStatus,
  listApps,
  listCatalog,
  recentActivity,
  reconcileAliases,
  refreshStatuses,
  resetStaleStatuses,
  restartApp,
  stopApp,
  updateAppEnv,
  upgradeApp,
} from "./apps";
import { onLog } from "./mise";
import {
  cleanupReport,
  containerAction,
  containerLogs,
  deleteSecret,
  diskUsage,
  gitInfo,
  gitPull,
  githubRepos,
  githubStatus,
  killProcess,
  listAgents,
  listAutostart,
  listContainers,
  listDatastores,
  listDir,
  listPorts,
  listProcesses,
  listPrograms,
  listScheduledTasks,
  listSecrets,
  listServices,
  listTunnels,
  playground,
  removeAutostart,
  resolveSecretRefs,
  runAgent,
  runCleanup,
  scanProjects,
  setSecret,
  systemStats,
} from "./hub";

const here = fileURLToPath(new URL(".", import.meta.url));
const repoRoot = join(here, "..", "..");
const webOut = join(repoRoot, "app", ".nsh", "out");

const MIME: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".wasm": "application/wasm",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".svg": "image/svg+xml",
  ".ico": "image/x-icon",
  ".woff2": "font/woff2",
  ".map": "application/json",
  ".webmanifest": "application/manifest+json",
  ".bin": "application/octet-stream",
};

const api = new Elysia({ prefix: "/api" })
  .get("/apps", () => listApps())
  .get("/catalog", () => listCatalog())
  .get("/apps/:slug", ({ params }) => getApp(params.slug))
  .get("/apps/:slug/logs", ({ params, query }) =>
    appLogs(
      params.slug,
      Number((query as Record<string, unknown>).since) || 0,
      Math.min(Number((query as Record<string, unknown>).limit) || 500, 2000),
      String((query as Record<string, unknown>).q ?? ""),
    ),
  )
  .get("/apps/:slug/logs/stream", ({ params, request }) => {
    const slug = params.slug;
    const encoder = new TextEncoder();
    let unsub: (() => void) | null = null;
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        const send = (data: unknown) => {
          try {
            controller.enqueue(encoder.encode(`data: ${JSON.stringify(data)}\n\n`));
          } catch {
            /* closed */
          }
        };
        send({ type: "ready" });
        unsub = onLog(slug, (row) => send({ type: "log", ...row }));
        const hb = setInterval(() => {
          try {
            controller.enqueue(encoder.encode(`: hb\n\n`));
          } catch {
            /* closed */
          }
        }, 15000);
        request.signal.addEventListener("abort", () => {
          clearInterval(hb);
          unsub?.();
          try {
            controller.close();
          } catch {
            /* already closed */
          }
        });
      },
      cancel() {
        unsub?.();
      },
    });
    return new Response(stream, {
      headers: {
        "content-type": "text/event-stream",
        "cache-control": "no-cache",
        connection: "keep-alive",
      },
    });
  })
  .post("/deploy", async ({ body, set }) => {
    try {
      return await deploy(body as never);
    } catch (e: any) {
      set.status = 400;
      return { error: e?.message ?? "Deploy failed" };
    }
  })
  .post("/projects/detect", async ({ body, set }) => {
    try {
      return await detectLocalProject(String((body as { path?: string })?.path ?? ""));
    } catch (e: any) {
      set.status = 400;
      return { error: e?.message ?? "Detection failed" };
    }
  })
  .post("/apps/:slug/stop", async ({ params, set }) => {
    try {
      return await stopApp(params.slug);
    } catch (e: any) {
      set.status = 400;
      return { error: e?.message ?? "Failed" };
    }
  })
  .post("/apps/:slug/restart", async ({ params, set }) => {
    try {
      return await restartApp(params.slug);
    } catch (e: any) {
      set.status = 400;
      return { error: e?.message ?? "Failed" };
    }
  })
  .post("/apps/:slug/upgrade", async ({ params, set }) => {
    try {
      return await upgradeApp(params.slug);
    } catch (e: any) {
      set.status = 400;
      return { error: e?.message ?? "Failed" };
    }
  })
  .post("/apps/:slug/env", async ({ params, body, set }) => {
    try {
      return await updateAppEnv(params.slug, (body as { env?: Record<string, string> })?.env ?? {});
    } catch (e: any) {
      set.status = 400;
      return { error: e?.message ?? "Failed" };
    }
  })
  .get("/apps/:slug/env", ({ params, set }) => {
    return getAppEnv(params.slug).catch((e: any) => {
      set.status = 400;
      return { error: e?.message ?? "Failed" };
    });
  })
  .delete("/apps/:slug", async ({ params, set }) => {
    try {
      return await deleteApp(params.slug);
    } catch (e: any) {
      set.status = 400;
      return { error: e?.message ?? "Failed" };
    }
  })
  .get("/activity", ({ query }) =>
    recentActivity(Math.min(Number((query as Record<string, unknown>).limit) || 50, 200)),
  )
  .get("/system", () => getSystemStatus())
  .post("/system/refresh", async () => {
    await refreshStatuses();
    return { ok: true };
  })
  // ---- my-computer hub ----
  .get("/hub/projects", async ({ query }) =>
    scanProjects(String((query as Record<string, unknown>).force) === "1"),
  )
  .get("/hub/ports", () => listPorts())
  .get("/hub/programs", () => listPrograms())
  .get("/hub/datastores", () => listDatastores())
  .get("/hub/disk", () => diskUsage())
  .get("/hub/cleanup", async ({ query }) =>
    cleanupReport(String((query as Record<string, unknown>).force) === "1"),
  )
  .post("/hub/cleanup", async ({ body, set }) => {
    try {
      return await runCleanup(
        ((body as { ids?: string[] })?.ids ?? []).filter((x) => typeof x === "string"),
      );
    } catch (e: any) {
      set.status = 400;
      return { error: e?.message ?? "Cleanup failed" };
    }
  })
  .post("/hub/playground", async ({ body, set }) => {
    try {
      const b = (body ?? {}) as Record<string, unknown>;
      // {{vault:KEY}} refs in headers/body resolve to stored secrets
      if (b.headers && typeof b.headers === "object") {
        b.headers = Object.fromEntries(
          Object.entries(b.headers as Record<string, string>).map(([k, v]) => [
            k,
            resolveSecretRefs(String(v)),
          ]),
        );
      }
      if (typeof b.body === "string") b.body = resolveSecretRefs(b.body);
      return await playground(b as never);
    } catch (e: any) {
      set.status = 400;
      return { error: e?.message ?? "Request failed" };
    }
  })
  .get("/hub/agents", () => listAgents())
  .get("/hub/processes", () => listProcesses())
  .post("/hub/processes/kill", async ({ body, set }) => {
    const pid = Number((body as { pid?: number })?.pid);
    const r = await killProcess(pid);
    if (!r.ok) {
      set.status = 400;
      return { error: r.error ?? "kill failed" };
    }
    return r;
  })
  .get("/hub/containers", () => listContainers())
  .post("/hub/containers/action", async ({ body, set }) => {
    const b = (body ?? {}) as { name?: string; action?: string };
    const action = b.action as "start" | "stop" | "restart";
    if (!["start", "stop", "restart"].includes(action) || !b.name) {
      set.status = 400;
      return { error: "bad action" };
    }
    const r = await containerAction(b.name, action);
    if (!r.ok) {
      set.status = 400;
      return { error: r.error ?? "failed" };
    }
    return r;
  })
  .get("/hub/containers/logs", async ({ query }) => {
    const q = (query ?? {}) as Record<string, unknown>;
    return containerLogs(String(q.name ?? ""), Number(q.tail ?? 200) || 200);
  })
  .get("/hub/git", async ({ query }) => {
    const path = String((query as Record<string, unknown>)?.path ?? "");
    const info = await gitInfo(path);
    if (!info) {
      return { error: "not a git repo" };
    }
    return info;
  })
  .post("/hub/git/pull", async ({ body, set }) => {
    const path = String((body as { path?: string })?.path ?? "");
    const r = await gitPull(path);
    if (!r.ok) {
      set.status = 400;
      return { error: r.out.slice(0, 300) || "pull failed" };
    }
    return r;
  })
  .get("/hub/stats", () => systemStats())
  .get("/hub/tasks", () => listScheduledTasks())
  .get("/hub/autostart", () => listAutostart())
  .post("/hub/autostart/remove", async ({ body, set }) => {
    const r = await removeAutostart((body ?? {}) as { name: string; source: string });
    if (!r.ok) {
      set.status = 400;
      return { error: r.error ?? "failed" };
    }
    return r;
  })
  .get("/hub/services", () => listServices())
  .get("/hub/fs", async ({ query }) => {
    const path = String((query as Record<string, unknown>)?.path ?? "");
    return listDir(path);
  })
  .get("/hub/tunnels", () => listTunnels())
  .get("/hub/github", async () => ({ status: await githubStatus(), repos: await githubRepos() }))
  .get("/hub/secrets", () => listSecrets())
  .post("/hub/secrets", async ({ body, set }) => {
    const b = (body ?? {}) as { key?: string; value?: string; note?: string };
    if (!b.key || b.value === undefined) {
      set.status = 400;
      return { error: "key and value required" };
    }
    const r = setSecret(b.key, b.value, b.note ?? "");
    if (!r.ok) {
      set.status = 400;
      return { error: "invalid key" };
    }
    return r;
  })
  .delete("/hub/secrets/:key", ({ params, set }) => {
    const r = deleteSecret(String(params.key));
    if (!r.ok) {
      set.status = 404;
      return { error: "not found" };
    }
    return r;
  })
  .post("/hub/chat", ({ body, request }) => {
    const b = (body ?? {}) as { prompt?: string; command?: string };
    const prompt = String(b.prompt ?? "").trim();
    if (!prompt) return new Response("prompt required", { status: 400 });
    const encoder = new TextEncoder();
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        const send = (data: unknown) => {
          try {
            controller.enqueue(encoder.encode(`data: ${JSON.stringify(data)}\n\n`));
          } catch {
            /* closed */
          }
        };
        send({ type: "ready" });
        // resolve agent: explicit command wins, else first detected CLI
        void (async () => {
          let command = b.command?.trim();
          if (!command) {
            const agents = await listAgents();
            command = agents[0]?.command;
          }
          if (!command) {
            send({ type: "error", line: "no agent CLI found — install devin/claude/aider/gemini/codex or set a custom command" });
            send({ type: "done", code: 1 });
            controller.close();
            return;
          }
          send({ type: "agent", command });
          const child = runAgent({
            command,
            prompt,
            onLine: (line) => send({ type: "line", line }),
            onExit: (code) => {
              send({ type: "done", code });
              try {
                controller.close();
              } catch {
                /* closed */
              }
            },
          });
          request.signal.addEventListener("abort", () => child.kill());
        })();
      },
    });
    return new Response(stream, {
      headers: {
        "content-type": "text/event-stream",
        "cache-control": "no-cache",
        connection: "keep-alive",
      },
    });
  })
  // ---- favicon proxy for marketplace logos (avoids CORS) ----
  .get("/icon", async ({ query, set }) => {
    const domain = String((query as Record<string, unknown>).domain ?? "").trim();
    if (!/^[a-z0-9.-]+\.[a-z]{2,}$/i.test(domain)) {
      set.status = 400;
      return { error: "bad domain" };
    }
    try {
      const res = await fetch(
        `https://www.google.com/s2/favicons?domain=${encodeURIComponent(domain)}&sz=128`,
        { signal: AbortSignal.timeout(8000) },
      );
      if (!res.ok) throw new Error(`icon ${res.status}`);
      const buf = await res.arrayBuffer();
      return new Response(buf, {
        headers: { "content-type": res.headers.get("content-type") ?? "image/png" },
      });
    } catch {
      set.status = 404;
      return { error: "no icon" };
    }
  });

const app = new Elysia().use(api);

// ---- status reconciler: reconcile app status every 20s ----
setInterval(() => {
  refreshStatuses().catch(() => {});
}, 20_000);
void resetStaleStatuses()
  .then(() => refreshStatuses())
  .then(() => reconcileAliases())
  .catch(() => {});

// ---- static web build (NSH app) ----
function webRoot(): string | null {
  if (!existsSync(webOut)) return null;
  try {
    // nsh package writes to .nsh/out/<name>/ — serve the most recently built one
    let best: { dir: string; mtime: number } | null = null;
    for (const entry of readdirSync(webOut)) {
      const candidate = join(webOut, entry);
      const index = join(candidate, "index.html");
      if (!statSync(candidate).isDirectory() || !existsSync(index)) continue;
      const mtime = statSync(index).mtimeMs;
      if (!best || mtime > best.mtime) best = { dir: candidate, mtime };
    }
    return best?.dir ?? null;
  } catch {
    /* ignore */
  }
  return null;
}

const root = webRoot();
if (root) {
  app.get("/*", ({ request }) => {
    const url = new URL(request.url);
    const path = normalize(decodeURIComponent(url.pathname)).replace(/^([/\\])+/, "");
    let file = join(root, path);
    if (!file.startsWith(root)) return new Response("Forbidden", { status: 403 });
    if (!existsSync(file) || statSync(file).isDirectory()) {
      file = join(root, "index.html");
    }
    if (!existsSync(file)) return new Response("Not found", { status: 404 });
    const ext = file.slice(file.lastIndexOf("."));
    return new Response(readFileSync(file), {
      headers: { "content-type": MIME[ext] ?? "application/octet-stream" },
    });
  });
}

const port = Number(process.env.PORT ?? 7400);
// localhost-only: this is a single-user local tool, never expose it on the LAN
app.listen({ port, hostname: "127.0.0.1" });
console.log(`my-computer listening on http://localhost:${port}`);
