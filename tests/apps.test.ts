import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { afterAll, describe, expect, it } from "vitest";
import { catalogById } from "../shared/catalog";
import { db, schema } from "../server/src/db";
import { appDir } from "../server/src/materialize";
import { resolveEnv } from "../server/src/apps";

const { Apps, Deployments, Logs } = schema;
const slug = `test-${randomUUID().slice(0, 8)}`;

const cleanup = async () => {
  await db.delete(Logs).where(eq(Logs.appId, slug));
  await db.delete(Deployments).where(eq(Deployments.appId, slug));
  await db.delete(Apps).where(eq(Apps.id, slug));
};

afterAll(cleanup);

describe("resolveEnv", () => {
  const app = catalogById("postgres")!;

  it("uses defaults and input, collects missing required", () => {
    const { env, missing } = resolveEnv(app, { POSTGRES_PASSWORD: "pw" });
    expect(env.POSTGRES_USER).toBe("postgres");
    expect(env.POSTGRES_DB).toBe("app");
    expect(env.POSTGRES_PASSWORD).toBe("pw");
    expect(missing).toEqual([]);
  });

  it("reports missing required keys", () => {
    const { missing } = resolveEnv(app, {});
    expect(missing).toContain("POSTGRES_PASSWORD");
    expect(missing).not.toContain("POSTGRES_USER"); // has default
  });

  it("skips empty optional vars", () => {
    const { env } = resolveEnv(catalogById("uptime-kuma")!, {});
    expect(env).toEqual({});
  });
});

describe("app env + logs (db)", () => {
  it("getAppEnv masks secrets, updateAppEnv filters keys", async () => {
    const { getAppEnv, updateAppEnv } = await import("../server/src/apps");
    await db.insert(Apps).values({
      id: slug,
      catalogId: "postgres",
      name: "Test PG",
      dir: appDir(slug),
      port: 15432,
      status: "stopped",
      env: JSON.stringify({ POSTGRES_PASSWORD: "s3cret", POSTGRES_USER: "u" }),
      createdAt: Date.now(),
      updatedAt: Date.now(),
    });

    const got = await getAppEnv(slug);
    const pw = got.vars.find((v) => v.key === "POSTGRES_PASSWORD")!;
    const user = got.vars.find((v) => v.key === "POSTGRES_USER")!;
    expect(pw.secret).toBe(true);
    expect(pw.value).toBe(""); // never sent back
    expect(pw.hasValue).toBe(true);
    expect(user.secret).toBe(false);
    expect(user.value).toBe("u");

    // unknown keys are dropped; empty values are dropped
    await updateAppEnv(slug, {
      POSTGRES_PASSWORD: "newpw",
      POSTGRES_USER: "  ",
      EVIL_KEY: "x",
    });
    const after = await getAppEnv(slug);
    const keys = after.vars.map((v) => v.key).sort();
    expect(keys).toEqual(["POSTGRES_PASSWORD"]);
    const pw2 = after.vars[0];
    expect(pw2.hasValue).toBe(true);
  });

  it("appLogs returns filtered, ordered lines", async () => {
    const { appLogs } = await import("../server/src/apps");
    await db.insert(Logs).values([
      { appId: slug, deploymentId: null, ts: 1, line: "alpha error" },
      { appId: slug, deploymentId: null, ts: 2, line: "beta info" },
      { appId: slug, deploymentId: null, ts: 3, line: "gamma ERROR" },
    ]);
    const all = await appLogs(slug);
    expect(all.map((l) => l.line)).toEqual(["alpha error", "beta info", "gamma ERROR"]);
    const filtered = await appLogs(slug, 0, 500, "error");
    expect(filtered.map((l) => l.line)).toEqual(["alpha error", "gamma ERROR"]);
    const since = await appLogs(slug, all[1].id);
    expect(since.map((l) => l.line)).toEqual(["gamma ERROR"]);
  });

  it("getApp returns null for unknown, detail for known", async () => {
    const { getApp } = await import("../server/src/apps");
    expect(await getApp("no-such-app")).toBeNull();
    const detail = await getApp(slug);
    expect(detail?.name).toBe("Test PG");
    expect(Array.isArray(detail?.deployments)).toBe(true);
  });
});
