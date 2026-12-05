"use server";
import { randomUUID } from "node:crypto";
import { desc, eq, sql } from "drizzle-orm";
import { db } from "./db";
import { Apps, Deployments, Logs } from "../../drizzle/schema";
import { catalogById, slugify, type CatalogApp } from "../catalog/apps";
import { materializeApp } from "../server/materialize";
import { probe, runTask } from "../server/mise";
import { getUser } from "./server";
import { homedir, platform } from "node:os";

const now = () => Date.now();
const uid = () => randomUUID();

async function requireUser() {
  await getUser();
}

type DeployInput = {
  catalogId: string;
  name?: string;
  port?: number;
  domain?: string;
  env?: Record<string, string>;
};

function resolveEnv(app: CatalogApp, input?: Record<string, string>) {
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

export async function listApps() {
  await requireUser();
  return db.select().from(Apps).orderBy(desc(Apps.createdAt)).all();
}

export async function listCatalog() {
  await requireUser();
  const deployed = await db.select().from(Apps).all();
  const byCatalog = new Map(deployed.map((a) => [a.catalogId, a]));
  const { catalog } = await import("../catalog/apps");
  return catalog.map((c) => ({ ...c, deployed: byCatalog.get(c.id) ?? null }));
}

export async function getApp(slug: string) {
  await requireUser();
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

export async function appLogs(slug: string, sinceId = 0, limit = 500) {
  await requireUser();
  const rows = await db
    .select()
    .from(Logs)
    .where(eq(Logs.appId, slug))
    .orderBy(desc(Logs.id))
    .limit(limit)
    .all();
  return rows.reverse().filter((r) => r.id > sinceId);
}

export async function recentActivity() {
  await requireUser();
  const rows = await db
    .select()
    .from(Deployments)
    .orderBy(desc(Deployments.startedAt))
    .limit(12)
    .all();
  const apps = await db.select().from(Apps).all();
  const names = new Map(apps.map((a) => [a.id, a.name]));
  return rows.map((d) => ({ ...d, appName: names.get(d.appId) ?? d.appId }));
}

export async function deployApp(input: DeployInput) {
  await requireUser();
  const app = catalogById(input.catalogId);
  if (!app) throw new Error(`Unknown catalog app: ${input.catalogId}`);

  const slug = slugify(input.name?.trim() || app.id);
  if (!slug) throw new Error("Invalid name");
  const existing = await db.select().from(Apps).where(eq(Apps.id, slug)).get();
  if (existing) throw new Error(`An app named "${slug}" already exists`);

  const { env, missing } = resolveEnv(app, input.env);
  if (missing.length) throw new Error(`Missing required env: ${missing.join(", ")}`);

  const port = input.port ?? app.port;
  const domain = input.domain?.trim() || null;
  const dir = materializeApp(app, { slug, port, env });

  const id = uid();
  await db.insert(Apps).values({
    id: slug,
    catalogId: app.id,
    name: input.name?.trim() || app.name,
    dir,
    port,
    domain,
    status: "deploying",
    createdAt: now(),
    updatedAt: now(),
  });

  const depId = uid();
  await db.insert(Deployments).values({
    id: depId,
    appId: slug,
    task: "up",
    status: "running",
    startedAt: now(),
  });

  let lineCount = 0;
  const onLine = async (line: string) => {
    lineCount++;
    await db.insert(Logs).values({ appId: slug, deploymentId: depId, ts: now(), line });
    if (lineCount % 100 === 0) await pruneLogs(slug);
  };

  runTask({
    key: `app:${slug}`,
    dir,
    task: "up",
    onLine,
    onExit: async (code) => {
      const ok = code === 0;
      await db
        .update(Deployments)
        .set({ status: ok ? "success" : "failed", exitCode: code, finishedAt: now() })
        .where(eq(Deployments.id, depId));
      await db
        .update(Apps)
        .set({ status: ok ? "running" : "failed", updatedAt: now() })
        .where(eq(Apps.id, slug));
      await onLine(`[deploy-self] ${ok ? "deploy finished" : `deploy failed (exit ${code})`}`);
      await pruneLogs(slug);
    },
  });

  return { slug };
}

export async function stopApp(slug: string) {
  await requireUser();
  const app = await db.select().from(Apps).where(eq(Apps.id, slug)).get();
  if (!app) throw new Error("App not found");
  await runControl(slug, app.dir, "down", "stopped");
  return { ok: true };
}

export async function restartApp(slug: string) {
  await requireUser();
  const app = await db.select().from(Apps).where(eq(Apps.id, slug)).get();
  if (!app) throw new Error("App not found");
  await runControl(slug, app.dir, "restart", "running");
  return { ok: true };
}

async function runControl(slug: string, dir: string, task: string, okStatus: string) {
  const depId = uid();
  await db.insert(Deployments).values({ id: depId, appId: slug, task, status: "running", startedAt: now() });
  await db.update(Apps).set({ status: "deploying", updatedAt: now() }).where(eq(Apps.id, slug));

  let lineCount = 0;
  const onLine = async (line: string) => {
    lineCount++;
    await db.insert(Logs).values({ appId: slug, deploymentId: depId, ts: now(), line });
    if (lineCount % 100 === 0) await pruneLogs(slug);
  };

  runTask({
    key: `app:${slug}`,
    dir,
    task,
    onLine,
    onExit: async (code) => {
      const ok = code === 0;
      await db
        .update(Deployments)
        .set({ status: ok ? "success" : "failed", exitCode: code, finishedAt: now() })
        .where(eq(Deployments.id, depId));
      await db
        .update(Apps)
        .set({ status: ok ? okStatus : "failed", updatedAt: now() })
        .where(eq(Apps.id, slug));
      await onLine(`[deploy-self] ${task} ${ok ? "finished" : `failed (exit ${code})`}`);
      await pruneLogs(slug);
    },
  });
}

async function pruneLogs(appId: string, keep = 500) {
  await db.run(sql`
    DELETE FROM logs WHERE app_id = ${appId} AND id NOT IN (
      SELECT id FROM logs WHERE app_id = ${appId} ORDER BY id DESC LIMIT ${keep}
    )
  `);
}

export async function getSystemStatus() {
  await requireUser();
  const [mise, docker, node] = await Promise.all([
    probe("mise", ["--version"]),
    probe("docker", ["--version"]),
    Promise.resolve(process.version),
  ]);
  return {
    platform: platform(),
    arch: process.arch,
    node,
    mise: mise || "not found",
    docker: docker || "not found",
    deployRoot: (await import("../server/materialize")).deployRoot(),
    home: homedir(),
  };
}
