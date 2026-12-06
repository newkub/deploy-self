import { randomUUID } from "node:crypto";
import { existsSync, rmSync } from "node:fs";
import { join } from "node:path";
import { desc, eq, sql } from "drizzle-orm";
import { db, schema } from "./db";
import { catalogById, slugify, type CatalogApp } from "../../shared/catalog";
import { detectProject, type RunPlan } from "./projects";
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
import { isRunning as runnerRunning, pidOf, startProcess, stopProcess } from "./runner";
import {
  alias as portlessAlias,
  portlessAvailable,
  portlessVersion,
  proxyUp,
  unalias as portlessUnalias,
} from "./portless";
import { spawn } from "node:child_process";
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

export type DeployKind = "catalog" | "local" | "git" | "image";

export type DeployRequest = {
  kind?: DeployKind;
  catalogId?: string;
  name?: string;
  port?: number;
  domain?: string;
  env?: Record<string, string>;
  /** local: absolute path to a git repo · git: clone URL · image: image ref */
  source?: string;
  /** host = run on this machine · container = build a Dockerfile + compose */
  mode?: "host" | "container";
  /** image only: port the container listens on */
  containerPort?: number;
};

export type RunJson = RunPlan & { mode: "host" | "container"; source: string };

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

async function recordLine(appId: string, deploymentId: string | null, line: string) {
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
  void db
    .insert(Deployments)
    .values({
      id: depId,
      appId: slug,
      task,
      status: "running",
      startedAt: now(),
    })
    .run()
    .catch(() => {});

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
      await recordLine(
        slug,
        depId,
        `[my-computer] ${task} ${ok ? "finished" : `failed (exit ${code})`}`,
      );
      await pruneLogs(slug);
      await opts.onExitStatus(ok);
    },
  });
  return depId;
}

/** Decorate app rows with their portless pretty URL (null when portless is absent). */
async function decorateApps<T extends { id: string }>(rows: T[]) {
  if (!(await portlessAvailable())) return rows.map((r) => ({ ...r, prettyUrl: null }));
  return Promise.all(
    rows.map(async (r) => ({ ...r, prettyUrl: `https://${r.id}.localhost` })),
  );
}

export async function listApps() {
  const apps = await db.select().from(Apps).orderBy(desc(Apps.createdAt)).all();
  return decorateApps(apps);
}

export async function listCatalog() {
  const { catalog } = await import("../../shared/catalog");
  const deployed = await decorateApps(await db.select().from(Apps).all());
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
  return { ...(await decorateApps([app]))[0], deployments };
}

/** Best-effort portless route for a freshly deployed app — never fatal. */
function registerAlias(slug: string, port: number) {
  void portlessAlias(slug, port).catch(() => {});
}

/** Re-register portless routes for every existing app (called once at boot). */
export async function reconcileAliases() {
  const apps = await db.select().from(Apps).all();
  for (const a of apps) void portlessAlias(a.id, a.port).catch(() => {});
  // the hub itself gets a stable name too: https://computer.localhost
  void portlessAlias("computer", Number(process.env.PORT ?? 7400)).catch(() => {});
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
  return deployCatalog(input);
}

/** Dispatch on deploy kind — catalog apps, local git repos, git URLs, raw images. */
export async function deploy(req: DeployRequest) {
  switch (req.kind ?? "catalog") {
    case "catalog":
      if (!req.catalogId) throw new Error("catalogId is required");
      return deployCatalog(req as DeployInput & { kind: "catalog" });
    case "local":
      return deploySource({ ...req, kind: "local" });
    case "git":
      return deploySource({ ...req, kind: "git" });
    case "image":
      return deployImage(req);
    default:
      throw new Error(`Unknown deploy kind: ${(req as any).kind}`);
  }
}

async function slugFor(name: string | undefined, fallback: string) {
  const slug = slugify(name?.trim() || fallback);
  if (!slug) throw new Error("Invalid name");
  const existing = await db.select().from(Apps).where(eq(Apps.id, slug)).get();
  if (existing) throw new Error(`An app named "${slug}" already exists`);
  return slug;
}

async function deployCatalog(input: DeployInput) {
  const app = catalogById(input.catalogId);
  if (!app) throw new Error(`Unknown catalog app: ${input.catalogId}`);
  const slug = await slugFor(input.name, app.id);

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
    kind: "catalog",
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
  registerAlias(slug, port);

  return { slug, runtime };
}

/** Ad-hoc image from any registry (docker hub, ghcr, private…). */
async function deployImage(req: DeployRequest) {
  const image = req.source?.trim();
  if (!image) throw new Error("image source is required (e.g. ghcr.io/org/app:latest)");
  if (/\s/.test(image)) throw new Error("Invalid image reference");
  const slug = await slugFor(req.name, image.split("/").pop()!.split(":")[0]);
  const port = req.port;
  const containerPort = req.containerPort ?? port;
  if (!port || !Number.isInteger(port) || port < 1 || port > 65535)
    throw new Error("Invalid host port");
  if (!containerPort || containerPort < 1 || containerPort > 65535)
    throw new Error("Invalid container port");
  const env = req.env ?? {};

  // pseudo catalog entry — compose just needs image + ports + env_file
  const pseudo: CatalogApp = {
    id: "custom",
    name: req.name?.trim() || slug,
    description: image,
    category: "custom",
    image,
    port,
    containerPort,
    env: [],
  };
  const runtime = await detectRuntime();
  const dir = materializeApp(pseudo, { slug, port, env, runtime });

  await db.insert(Apps).values({
    id: slug,
    catalogId: "custom",
    name: pseudo.name,
    dir,
    port,
    domain: req.domain?.trim() || null,
    env: JSON.stringify(env),
    kind: "image",
    source: image,
    status: "deploying",
    createdAt: now(),
    updatedAt: now(),
  });

  runAppTask({ slug, dir, task: "up", finalStatus: "running", onExitStatus: async () => {} });
  registerAlias(slug, port);
  return { slug, runtime };
}

/** Source dir for git clones — kept under the deploy root, never the user's disk elsewhere. */
function gitSrcDir(slug: string) {
  return join(deployRoot(), "src", slug);
}

/** Spawn a one-shot shell command, streaming lines into a deployment's logs. */
function runShell(opts: {
  slug: string;
  dir: string;
  command: string;
  env?: Record<string, string>;
  deploymentId: string;
  onLine: (line: string) => void;
}): Promise<number | null> {
  return new Promise((resolve) => {
    const child = spawn(opts.command, {
      cwd: opts.dir,
      env: { ...process.env, ...opts.env },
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
      opts.onLine(`[my-computer] spawn failed: ${err.message}`);
      resolve(1);
    });
    child.on("close", (code) => {
      if (buf.trim()) opts.onLine(buf);
      resolve(code);
    });
  });
}

async function runSetupSteps(
  slug: string,
  dir: string,
  depId: string,
  plan: RunPlan,
  env: Record<string, string>,
) {
  const steps = [plan.install, plan.build].filter((s): s is string => !!s);
  for (const cmd of steps) {
    const code = await runShell({
      slug,
      dir,
      command: cmd,
      env,
      deploymentId: depId,
      onLine: (line) => void recordLine(slug, depId, line),
    });
    if (code !== 0) throw new Error(`Step failed (${code}): ${cmd}`);
  }
}

/** Start (or restart) the long-running host process for a local/git app. */
function startHostApp(
  app: {
    id: string;
    dir: string;
    port: number;
    run: string | null;
    env: string | null;
  },
  task: string,
) {
  const plan = app.run ? (JSON.parse(app.run) as RunJson) : null;
  if (!plan?.start) throw new Error("No start command in run plan");
  const env = app.env ? (JSON.parse(app.env) as Record<string, string>) : {};
  const depId = uid();
  void db
    .insert(Deployments)
    .values({
      id: depId,
      appId: app.id,
      task,
      status: "running",
      startedAt: now(),
    })
    .run()
    .catch(() => {});
  const procEnv = {
    ...env,
    PORT: String(app.port),
    ...(plan.portEnv ? { [plan.portEnv]: String(app.port) } : {}),
  };
  startProcess({
    slug: app.id,
    dir: plan.source,
    command: plan.start,
    env: procEnv,
    onLine: (line) => void recordLine(app.id, depId, line),
    onExit: async (code, expectedStop) => {
      const ok = expectedStop || code === 0;
      await db
        .update(Deployments)
        .set({
          status: expectedStop ? "stopped" : ok ? "success" : "failed",
          exitCode: code,
          finishedAt: now(),
        })
        .where(eq(Deployments.id, depId));
      await db
        .update(Apps)
        .set({
          status: expectedStop ? "stopped" : code === 0 ? "stopped" : "failed",
          pid: null,
          updatedAt: now(),
        })
        .where(eq(Apps.id, app.id));
      await recordLine(app.id, depId, `[my-computer] process exited (code ${code})`);
      await pruneLogs(app.id);
    },
  });
  void db
    .update(Apps)
    .set({ pid: pidOf(app.id), status: "running", updatedAt: now() })
    .where(eq(Apps.id, app.id))
    .run()
    .catch(() => {});
  return depId;
}

/** Deploy a local directory (must be a git repo) or clone a git URL, then host-run or containerize. */
async function deploySource(req: DeployRequest & { kind: "local" | "git" }) {
  const mode = req.mode ?? "host";
  const source = req.source?.trim();
  if (!source) throw new Error("source path/URL is required");

  // resolve the project dir — clone first for git kind
  let projectDir = source;
  let slug: string;
  if (req.kind === "git") {
    slug = await slugFor(
      req.name,
      source
        .split("/")
        .filter(Boolean)
        .pop()
        ?.replace(/\.git$/, "") ?? "repo",
    );
    projectDir = gitSrcDir(slug);
    const depId = uid();
    await db
      .insert(Deployments)
      .values({ id: depId, appId: slug, task: "clone", status: "running", startedAt: now() });
    const code = await runShell({
      slug,
      dir: deployRoot(),
      command: `git clone --depth 1 ${JSON.stringify(source)} ${JSON.stringify(projectDir)}`,
      deploymentId: depId,
      onLine: (line) => void recordLine(slug, depId, line),
    });
    await db
      .update(Deployments)
      .set({ status: code === 0 ? "success" : "failed", exitCode: code, finishedAt: now() })
      .where(eq(Deployments.id, depId));
    if (code !== 0) {
      await db.insert(Apps).values({
        id: slug,
        catalogId: "git",
        name: req.name?.trim() || slug,
        dir: projectDir,
        port: req.port ?? 3000,
        env: null,
        kind: "git",
        source,
        status: "failed",
        createdAt: now(),
        updatedAt: now(),
      });
      throw new Error(`git clone failed (exit ${code}) — see logs`);
    }
  } else {
    if (!existsSync(source)) throw new Error(`Path does not exist: ${source}`);
    slug = await slugFor(req.name, source.split(/[\\/]/).filter(Boolean).pop() ?? "project");
  }

  const det = detectProject(projectDir);
  if (!det.plan) throw new Error(det.notes.join(" ") || "Unsupported project");

  const port = req.port ?? det.plan.port;
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error("Invalid port");
  const env = req.env ?? {};
  const dir = appDir(slug); // my-computer managed dir for env/compose/mise artifacts

  const runJson: RunJson = { ...det.plan, mode, source: projectDir };
  await db.insert(Apps).values({
    id: slug,
    catalogId: det.stack ?? "project",
    name: req.name?.trim() || det.label || slug,
    dir,
    port,
    domain: req.domain?.trim() || null,
    env: JSON.stringify(env),
    kind: req.kind,
    source: projectDir,
    run: JSON.stringify(runJson),
    status: "deploying",
    createdAt: now(),
    updatedAt: now(),
  });
  writeEnvFile(dir, env);

  if (mode === "host") {
    // install + build as a deployment, then hand off to the long-running runner
    const depId = uid();
    void db
      .insert(Deployments)
      .values({ id: depId, appId: slug, task: "setup", status: "running", startedAt: now() })
      .run()
      .catch(() => {});
    try {
      await runSetupSteps(slug, projectDir, depId, det.plan, { ...env, PORT: String(port) });
      await db
        .update(Deployments)
        .set({ status: "success", finishedAt: now() })
        .where(eq(Deployments.id, depId));
      await recordLine(slug, depId, "[my-computer] setup done — starting process");
      startHostApp(
        { id: slug, dir, port, run: JSON.stringify(runJson), env: JSON.stringify(env) },
        "start",
      );
      registerAlias(slug, port);
    } catch (e: any) {
      await db
        .update(Deployments)
        .set({ status: "failed", finishedAt: now() })
        .where(eq(Deployments.id, depId));
      await db.update(Apps).set({ status: "failed", updatedAt: now() }).where(eq(Apps.id, slug));
      await recordLine(slug, depId, `[my-computer] ${e?.message ?? e}`);
    }
  } else {
    // containerize: Dockerfile goes inside the build context (the project dir)
    // under a managed name so we never clobber a repo's own Dockerfile.
    const { writeFileSync, mkdirSync } = await import("node:fs");
    mkdirSync(dir, { recursive: true });
    let dockerfileRef: string | null = null;
    if (det.dockerfile) {
      dockerfileRef = "Dockerfile.my-computer";
      writeFileSync(join(projectDir, dockerfileRef), det.dockerfile);
    }
    const runtime = await detectRuntime();
    writeFileSync(
      join(dir, "docker-compose.yml"),
      [
        "services:",
        "  app:",
        "    build:",
        `      context: ${JSON.stringify(projectDir)}`,
        ...(dockerfileRef ? [`      dockerfile: ${dockerfileRef}`] : []),
        `    container_name: my-computer-${slug}`,
        "    restart: unless-stopped",
        "    ports:",
        `      - "${port}:${port}"`,
        "    environment:",
        `      - PORT=${port}`,
        ...(Object.keys(env).length ? ["    env_file: .env"] : []),
        "",
      ].join("\n"),
    );
    writeTasksFile(dir, runtime);
    runAppTask({ slug, dir, task: "up", finalStatus: "running", onExitStatus: async () => {} });
    registerAlias(slug, port);
  }

  return { slug, mode, stack: det.stack };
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

function isHostRunApp(app: { kind: string | null; run: string | null }) {
  if (app.kind !== "local" && app.kind !== "git") return false;
  if (!app.run) return true;
  try {
    return (JSON.parse(app.run) as RunJson).mode !== "container";
  } catch {
    return true;
  }
}

export async function stopApp(slug: string) {
  const app = await getAppOrThrow(slug);
  if (isHostRunApp(app)) {
    if (runnerRunning(slug)) {
      stopProcess(slug);
      await db
        .update(Apps)
        .set({ status: "stopped", pid: null, updatedAt: now() })
        .where(eq(Apps.id, slug));
      await recordLine(slug, null, "[my-computer] stopped host process");
    } else {
      await db.update(Apps).set({ status: "stopped", updatedAt: now() }).where(eq(Apps.id, slug));
    }
    return { ok: true };
  }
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
  if (isHostRunApp(app)) {
    if (isRunning(`app:${slug}`)) throw new Error("Task is running — wait for it to finish");
    await db.update(Apps).set({ status: "deploying", updatedAt: now() }).where(eq(Apps.id, slug));
    try {
      const plan = app.run ? (JSON.parse(app.run) as RunJson) : null;
      if (plan?.build) {
        const depId = uid();
        await db
          .insert(Deployments)
          .values({ id: depId, appId: slug, task: "build", status: "running", startedAt: now() });
        const env = app.env ? (JSON.parse(app.env) as Record<string, string>) : {};
        const code = await runShell({
          slug,
          dir: plan.source,
          command: plan.build,
          env: { ...env, PORT: String(app.port) },
          deploymentId: depId,
          onLine: (line) => void recordLine(slug, depId, line),
        });
        await db
          .update(Deployments)
          .set({ status: code === 0 ? "success" : "failed", exitCode: code, finishedAt: now() })
          .where(eq(Deployments.id, depId));
        if (code !== 0) throw new Error(`build failed (exit ${code})`);
      }
      startHostApp(app, "restart");
    } catch (e: any) {
      await db.update(Apps).set({ status: "failed", updatedAt: now() }).where(eq(Apps.id, slug));
      await recordLine(slug, null, `[my-computer] restart failed: ${e?.message ?? e}`);
    }
    return { ok: true };
  }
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
  if (isHostRunApp(app)) {
    // git apps pull first; local apps just rebuild + restart
    const plan = app.run ? (JSON.parse(app.run) as RunJson) : null;
    const depId = uid();
    await db
      .insert(Deployments)
      .values({ id: depId, appId: slug, task: "upgrade", status: "running", startedAt: now() });
    try {
      if (app.kind === "git" && plan?.source) {
        const code = await runShell({
          slug,
          dir: plan.source,
          command: "git pull --ff-only",
          deploymentId: depId,
          onLine: (line) => void recordLine(slug, depId, line),
        });
        if (code !== 0)
          await recordLine(
            slug,
            depId,
            "[my-computer] git pull failed — continuing with local state",
          );
      }
      const env = app.env ? (JSON.parse(app.env) as Record<string, string>) : {};
      if (plan)
        await runSetupSteps(slug, plan.source, depId, plan, { ...env, PORT: String(app.port) });
      await db
        .update(Deployments)
        .set({ status: "success", finishedAt: now() })
        .where(eq(Deployments.id, depId));
      startHostApp(app, "restart");
    } catch (e: any) {
      await db
        .update(Deployments)
        .set({ status: "failed", finishedAt: now() })
        .where(eq(Deployments.id, depId));
      await db.update(Apps).set({ status: "failed", updatedAt: now() }).where(eq(Apps.id, slug));
      await recordLine(slug, depId, `[my-computer] upgrade failed: ${e?.message ?? e}`);
    }
    return { ok: true };
  }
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
  await portlessUnalias(slug);

  if (isHostRunApp(app)) {
    stopProcess(slug);
    await db
      .update(Apps)
      .set({ status: "stopped", pid: null, updatedAt: now() })
      .where(eq(Apps.id, slug));
  } else if (app.status === "running") {
    // best-effort compose down before removing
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
  // never delete the user's source checkout — only our managed dir (+ git clone for git kind)
  removeAppDir(app.dir);
  if (app.kind === "git" && app.source) removeAppDir(app.source);
  try {
    if (app.source) {
      rmSync(join(app.source, "Dockerfile.my-computer"), { force: true });
      rmSync(join(app.source, "Dockerfile.deploy-self"), { force: true });
    }
  } catch {
    /* best effort */
  }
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
    // catalog apps restrict to declared keys; custom/local/image apps accept any key
    if (catalogApp && !allowed.has(k)) continue;
    if (typeof v === "string" && v.trim()) clean[k] = v.trim();
  }
  writeEnvFile(app.dir, clean);
  await db
    .update(Apps)
    .set({ env: JSON.stringify(clean), updatedAt: now() })
    .where(eq(Apps.id, slug));
  return { ok: true };
}

// --- system ---

/** Preview what deploySource would do with a local path — powers the deploy form. */
export async function detectLocalProject(path: string) {
  const p = path?.trim();
  if (!p) throw new Error("path is required");
  if (!existsSync(p)) throw new Error(`Path does not exist: ${p}`);
  const det = detectProject(p);
  return {
    dir: det.dir,
    isGit: det.isGit,
    stack: det.stack,
    label: det.label,
    plan: det.plan
      ? {
          install: det.plan.install ?? null,
          build: det.plan.build ?? null,
          start: det.plan.start,
          port: det.plan.port,
          portEnv: det.plan.portEnv ?? null,
        }
      : null,
    dockerfile: !!det.dockerfile,
    notes: det.notes,
  };
}

export async function getSystemStatus() {
  const [miseOut, dockerOut, podmanOut, node, runtime, portless, proxy] = await Promise.all([
    probe("mise", ["--version"]),
    probe("docker", ["--version"], 15000),
    probe("podman", ["--version"], 15000),
    Promise.resolve(process.version),
    detectRuntime(),
    portlessVersion(),
    proxyUp(),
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
    portless,
    proxy,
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
    // host-run source apps: alive iff our runner has the process or the port answers
    const runMode = app.run ? (JSON.parse(app.run) as RunJson).mode : null;
    const isHostRun = (app.kind === "local" || app.kind === "git") && runMode !== "container";
    let up = false;
    if (isHostRun) {
      const { isRunning: runnerAlive } = await import("./runner");
      up = runnerAlive(app.id) || (await portOpen(app.port));
    } else if (daemon) {
      // container_name is my-computer-<slug> for new deploys; older apps used deploy-self- or the catalog id
      const names = [
        ...new Set([
          `my-computer-${app.id}`,
          `my-computer-${app.catalogId}`,
          `deploy-self-${app.id}`,
          `deploy-self-${app.catalogId}`,
        ]),
      ];
      up = false;
      for (const name of names) {
        const out = await probe(daemon, ["inspect", "-f", "{{.State.Running}}", name], 5000);
        if (out.trim() === "true") {
          up = true;
          break;
        }
      }
    } else {
      up = await portOpen(app.port);
    }
    // `failed` is sticky while down — it records the last deploy error; a live
    // probe still promotes it to running. `deploying` is skipped above.
    const next = up ? "running" : app.status === "failed" ? "failed" : "stopped";
    if (next !== app.status) {
      await db.update(Apps).set({ status: next, updatedAt: now() }).where(eq(Apps.id, app.id));
    }
  }
}

/** Call once at boot: tasks don't survive a restart, so nothing is really deploying. */
export async function resetStaleStatuses() {
  await db
    .update(Apps)
    .set({ status: "stopped", updatedAt: now() })
    .where(eq(Apps.status, "deploying"));
}
