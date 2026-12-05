import { Elysia } from "elysia";
import { eq } from "drizzle-orm";
import { join, normalize } from "node:path";
import { fileURLToPath } from "node:url";
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { db, schema } from "./db";
import {
  COOKIE_NAME,
  clearLoginFailures,
  createSession,
  destroySession,
  getUserById,
  hashPassword,
  loginAllowed,
  recordLoginFailure,
  resolveSession,
  validatePassword,
  validateUsername,
  verifyPassword,
} from "./auth";
import {
  appLogs,
  deleteApp,
  deployApp,
  getApp,
  getAppEnv,
  getSystemStatus,
  listApps,
  listCatalog,
  recentActivity,
  refreshStatuses,
  restartApp,
  stopApp,
  updateAppEnv,
  upgradeApp,
} from "./apps";
import { onLog } from "./mise";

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

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });

function cookieHeader(name: string, value: string, maxAgeSec: number) {
  return `${name}=${value}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAgeSec}`;
}

const SESSION_MAX_AGE = 60 * 60 * 24 * 30;

const api = new Elysia({ prefix: "/api" })
  .post("/auth/login", async ({ body, set }) => {
    const { username, password, mode } = body as {
      username?: string;
      password?: string;
      mode?: string;
    };
    const uname = String(username ?? "").trim();
    const pw = String(password ?? "");
    const err =
      validateUsername(uname) ??
      validatePassword(pw) ??
      (mode !== "login" && mode !== "register" ? "mode must be login|register" : null);
    if (err) return json({ error: err }, 400);
    if (!loginAllowed(uname)) {
      return json({ error: "Too many attempts — try again in a minute" }, 429);
    }

    try {
      let user;
      if (mode === "register") {
        const existing = await db
          .select()
          .from(schema.Users)
          .where(eq(schema.Users.username, uname))
          .get();
        if (existing) throw new Error("User already exists");
        const hash = await hashPassword(pw);
        user = await db
          .insert(schema.Users)
          .values({ username: uname, password: hash })
          .returning()
          .get();
      } else {
        user = await db
          .select()
          .from(schema.Users)
          .where(eq(schema.Users.username, uname))
          .get();
        if (!user || !(await verifyPassword(pw, user.password))) {
          recordLoginFailure(uname);
          throw new Error("Invalid login");
        }
      }
      clearLoginFailures(uname);
      const token = await createSession(user.id);
      set.headers["set-cookie"] = cookieHeader(COOKIE_NAME, token, SESSION_MAX_AGE);
      return json({ user: { id: user.id, username: user.username } });
    } catch (e: any) {
      return json({ error: e?.message ?? "Auth failed" }, 401);
    }
  })
  .post("/auth/logout", async ({ cookie, set }) => {
    await destroySession(cookie[COOKIE_NAME]?.value as string | undefined);
    set.headers["set-cookie"] = cookieHeader(COOKIE_NAME, "", 0);
    return json({ ok: true });
  })
  .get("/me", async ({ cookie }) => {
    const userId = await resolveSession(cookie[COOKIE_NAME]?.value as string | undefined);
    if (userId === null) return json({ user: null });
    const user = await getUserById(userId);
    return json({ user: user ? { id: user.id, username: user.username } : null });
  });

const guarded = new Elysia({ prefix: "/api" })
  .onBeforeHandle(async ({ cookie }) => {
    const userId = await resolveSession(cookie[COOKIE_NAME]?.value as string | undefined);
    if (userId === null) return json({ error: "Unauthorized" }, 401);
    const user = await getUserById(userId);
    if (!user) return json({ error: "Unauthorized" }, 401);
  })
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
      return await deployApp(body as never);
    } catch (e: any) {
      set.status = 400;
      return { error: e?.message ?? "Deploy failed" };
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
  });

const app = new Elysia().use(api).use(guarded);

// ---- status refresher: reconcile app status every 20s ----
setInterval(() => {
  refreshStatuses().catch(() => {});
}, 20_000);
void refreshStatuses().catch(() => {});

// ---- static web build (NSH app) ----
function webRoot(): string | null {
  if (!existsSync(webOut)) return null;
  try {
    // nsh package writes to .nsh/out/<name>/ — pick the first dir that has an index.html
    for (const entry of readdirSync(webOut)) {
      const candidate = join(webOut, entry);
      if (statSync(candidate).isDirectory() && existsSync(join(candidate, "index.html"))) {
        return candidate;
      }
    }
  } catch {
    /* ignore */
  }
  return null;
}

const root = webRoot();
if (root) {
  app.get("/*", ({ request, set }) => {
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
app.listen(port);
console.log(`deploy-self listening on http://localhost:${port}`);
