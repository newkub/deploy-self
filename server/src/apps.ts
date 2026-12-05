import { randomUUID } from "node:crypto";
import { desc, eq, sql } from "drizzle-orm";
import { db, schema } from "./db";
import { catalogById, slugify, type CatalogApp } from "../../shared/catalog";
import {
  appDir,
  deployRoot,
  materializeApp,
  readEnvFile,
  removeAppDir,
  writeEnvFile,
  writeTasksFile,
} from "./materialize";
import { detectRuntime, emitLog, isRunning, portOpen, probe, runTask, runtimeDaemon } from "./mise";
import { homedir, platform } from "node:os";

const now = () => Date.now();
const uid = () => randomUUID();
const { Apps, Deployments, Logs } = schema;

export type DeployInput = {
  catalogId: string;
  name?: string;
  port?: number;
  domain?: string;
  env?: Record<string, string>;
};

export function resolveEnv(app: CatalogApp, input?: Record<string, string>) {
  const env: Record<string, string> = {};
  const missing: string[] = [];
  for (const v of app.env) {
    const val = input?.[v.key] ?? v.default ?? "";
    if (!val) {
      if (v.required) missing.push(v.key);
      continue;
    }
    env[v.key] = val;
  }
  return { env, missing };
}

async function recordLine(appId: string, deploymentId: string, line: string) {
  const row = { appId, deploymentId, ts: now(), line };
  const inserted = await db.insert(Logs).values(row).returning({ id: Logs.id }).get();
  emitLog({ appId, id: inserted.id, ts: row.ts, line });
}

async function pruneLogs(appId: string, keep = 500) {
  await db.run(sql`
    DELETE FROM logs WHERE app_id = ${appId} AND id NOT IN (
      SELECT id FROM logs WHERE app_id = ${appId} ORDER BY id DESC LIMIT ${keep}
    )
  `);
}

/** Shared runner: spawns `mise run <task>` and records deployment + logs. */
function runAppTask(opts: {
  slug: string;
  dir: string;
  task: string;
  onExitStatus: (ok: boolean) => Promise<void>;
  finalStatus: string;
}) {
  const { slug, dir, task } = opts;
  const key = `app:${slug}`;
  if (isRunning(key)) throw new Error(`Task already running for ${slug}`);

  const depId = uid();
  void db.insert(Deployments).values({
    id: depId,
    appId: slug,
    task,
    status: "running",
    startedAt: now(),
  });

  let lineCount = 0;
  runTask({
    key,
    dir,
    task,
    onLine: (line) => {
      lineCount++;
      void recordLine(slug, depId, line);
      if (lineCount % 100 === 0) void pruneLogs(slug);
    },
    onExit: async (code) => {
      const ok = code === 0;
      await db
        .update(Deployments)
        .set({ status: ok ? "success" : "failed", exitCode: code, finishedAt: now() })
        .where(eq(Deployments.id, depId));
      await db
        .update(Apps)
        .set({ status: ok ? opts.finalStatus : "failed", updatedAt: now() })
        .where(eq(Apps.id, slug));
      await recordLine(slug, depId, `[deploy-self] ${task} ${ok ? "finished" : `failed (exit ${code})`}`);
      await pruneLogs(slug);
      await opts.onExitStatus(ok);
    },
  });
  return depId;
}

export async function listApps() {
  return db.select().from(Apps).orderBy(desc(Apps.createdAt)).all();
}

export async function listCatalog() {
  const { catalog } = await import("../../shared/catalog");
  const deployed = await db.select().from(Apps).all();
  const byCatalog = new Map(deployed.map((a) => [a.catalogId, a]));
  return catalog.map((c) => ({ ...c, deployed: byCatalog.get(c.id) ?? null }));
}

export async function getApp(slug: string) {
  const app = await db.select().from(Apps).where(eq(Apps.id, slug)).get();
  if (!app) return null;
  const deployments = await db
    .select()
    .from(Deployments)
    .where(eq(Deployments.appId, slug))
    .orderBy(desc(Deployments.startedAt))
    .limit(10)
    .all();
  return { ...app, deployments };
}

export async function appLogs(slug: string, sinceId = 0, limit = 500, query = "") {
  const q = query.trim().toLowerCase();
  const rows = await db
    .select()
    .from(Logs)
    .where(eq(Logs.appId, slug))
    .orderBy(desc(Logs.id))
    .limit(limit * 4)
    .all();
  let out = rows.reverse().filter((r) => r.id > sinceId);
  if (q) out = out.filter((r) => r.line.toLowerCase().includes(q));
  return out.slice(-limit);
}

export async function recentActivity(limit = 50) {
  const rows = await db
    .select()
    .from(Deployments)
    .orderBy(desc(Deployments.startedAt))
    .limit(limit)
    .all();
  const apps = await db.select().from(Apps).all();
  const names = new Map(apps.map((a) => [a.id, a.name]));
  return rows.map((d) => ({ ...d, appName: names.get(d.appId) ?? d.appId }));
}

export async function deployApp(input: DeployInput) {
  const app = catalogById(input.catalogId);
  if (!app) throw new Error(`Unknown catalog app: ${input.catalogId}`);

  const slug = slugify(input.name?.trim() || app.id);
  if (!slug) throw new Error("Invalid name");
  const existing = await db.select().from(Apps).where(eq(Apps.id, slug)).get();
  if (existing) throw new Error(`An app named "${slug}" already exists`);

  const { env, missing } = resolveEnv(app, input.env);
  if (missing.length) throw new Error(`Missing required env: ${missing.join(", ")}`);

  const port = input.port ?? app.port;
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error("Invalid port");
  const domain = input.domain?.trim() || null;
  const runtime = await detectRuntime();
  const dir = materializeApp(app, { slug, port, env, runtime });

  await db.insert(Apps).values({
    id: slug,
    catalogId: app.id,
    name: input.name?.trim() || app.name,
    dir,
    port,
    domain,
    env: JSON.stringify(env),
    status: "deploying",
    createdAt: now(),
    updatedAt: now(),
  });

  runAppTask({
    slug,
    dir,
    task: "up",
    finalStatus: "running",
    onExitStatus: async () => {},
  });

  return { slug, runtime };
}

async function getAppOrThrow(slug: string) {
  const app = await db.select().from(Apps).where(eq(Apps.id, slug)).get();
  if (!app) throw new Error("App not found");
  return app;
}

/** Keep a deployed app's mise tasks on whichever container CLI is installed now. */
async function syncTasks(dir: string) {
  writeTasksFile(dir, await detectRuntime());
}

export async function stopApp(slug: string) {
  const app = await getAppOrThrow(slug);
  await syncTasks(app.dir);
  await db.update(Apps).set({ status: "deploying", updatedAt: now() }).where(eq(Apps.id, slug));
  runAppTask({
    slug,
    dir: app.dir,
    task: "down",
    finalStatus: "stopped",
    onExitStatus: async () => {},
  });
  return { ok: true };
}

export async function restartApp(slug: string) {
  const app = await getAppOrThrow(slug);
  await syncTasks(app.dir);
  await db.update(Apps).set({ status: "deploying", updatedAt: now() }).where(eq(Apps.id, slug));
  runAppTask({
    slug,
    dir: app.dir,
    task: "restart",
    finalStatus: "running",
    onExitStatus: async () => {},
  });
  return { ok: true };
}

export async function upgradeApp(slug: string) {
  const app = await getAppOrThrow(slug);
  await syncTasks(app.dir);
  await db.update(Apps).set({ status: "deploying", updatedAt: now() }).where(eq(Apps.id, slug));
  runAppTask({
    slug,
    dir: app.dir,
    task: "upgrade",
    finalStatus: "running",
    onExitStatus: async () => {},
  });
  return { ok: true };
}

export async function deleteApp(slug: string) {
  const app = await getAppOrThrow(slug);
  const key = `app:${slug}`;
  if (isRunning(key)) throw new Error("Task is running — stop it first");

  // best-effort compose down before removing
  if (app.status === "running") {
    await syncTasks(app.dir);
    await new Promise<void>((resolve) => {
      runTask({
        key: `cleanup:${slug}`,
        dir: app.dir,
        task: "down",
        onLine: () => {},
        onExit: () => resolve(),
      });
    });
  }
  removeAppDir(app.dir);
  await db.delete(Logs).where(eq(Logs.appId, slug));
  await db.delete(Deployments).where(eq(Deployments.appId, slug));
  await db.delete(Apps).where(eq(Apps.id, slug));
  return { ok: true };
}

// --- env editing ---

export async function getAppEnv(slug: string) {
  const app = await getAppOrThrow(slug);
  const stored = app.env ? (JSON.parse(app.env) as Record<string, string>) : readEnvFile(app.dir);
  const catalogApp = catalogById(app.catalogId);
  const secretKeys = new Set((catalogApp?.env ?? []).filter((v) => v.secret).map((v) => v.key));
  const vars = Object.entries(stored).map(([key, value]) => ({
    key,
    secret: secretKeys.has(key),
    // secrets are never sent back to the client — only whether a value exists
    value: secretKeys.has(key) ? "" : value,
    hasValue: value.length > 0,
  }));
  return { vars, catalogEnv: catalogApp?.env ?? [] };
}

export async function updateAppEnv(slug: string, env: Record<string, string>) {
  const app = await getAppOrThrow(slug);
  if (isRunning(`app:${slug}`)) throw new Error("Task is running — wait for it to finish");
  const catalogApp = catalogById(app.catalogId);
  const allowed = new Set((catalogApp?.env ?? []).map((v) => v.key));
  const clean: Record<string, string> = {};
  for (const [k, v] of Object.entries(env)) {
    if (!allowed.has(k)) continue;
    if (typeof v === "string" && v.trim()) clean[k] = v.trim();
  }
  writeEnvFile(app.dir, clean);
  await db.update(Apps).set({ env: JSON.stringify(clean), updatedAt: now() }).where(eq(Apps.id, slug));
  return { ok: true };
}

// --- system ---

export async function getSystemStatus() {
  const [miseOut, dockerOut, podmanOut, node, runtime] = await Promise.all([
    probe("mise", ["--version"]),
    probe("docker", ["--version"]),
    probe("podman", ["--version"]),
    Promise.resolve(process.version),
    detectRuntime(),
  ]);
  const firstLine = (s: string) => (s ? s.split(/\r?\n/)[0] : "not found");
  const versionLine = (s: string, re: RegExp) => (re.test(s) ? firstLine(s) : "not found");
  return {
    platform: platform(),
    arch: process.arch,
    node,
    mise: miseOut || "not found",
    docker: versionLine(dockerOut, /docker version/i),
    podman: versionLine(podmanOut, /podman version/i),
    runtime,
    deployRoot: deployRoot(),
    home: homedir(),
    appDirExample: appDir("<slug>"),
  };
}

/** Reconcile app.status with reality: container inspect when a daemon is up, else TCP probe on the port. */
export async function refreshStatuses() {
  const apps = await db.select().from(Apps).all();
  if (!apps.length) return;
  const daemon = await runtimeDaemon();
  for (const app of apps) {
    if (app.status === "deploying") continue; // a task is driving it
    let up = false;
    if (daemon) {
      const name = `deploy-self-${app.catalogId}`;
      const out = await probe(
        daemon,
        ["inspect", "-f", "{{.State.Running}}", name],
        5000,
      );
      up = out.trim() === "true";
    } else {
      up = await portOpen(app.port);
    }
    const next = up ? "running" : "stopped";
    if (next !== app.status) {
      await db.update(Apps).set({ status: next, updatedAt: now() }).where(eq(Apps.id, app.id));
    }
  }
}
