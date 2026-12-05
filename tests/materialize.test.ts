import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import {
  appDir,
  composePath,
  envPath,
  materializeApp,
  readEnvFile,
  removeAppDir,
  writeEnvFile,
} from "../server/src/materialize";
import type { CatalogApp } from "../shared/catalog";

const tmp = mkdtempSync(join(tmpdir(), "ds-mat-"));
process.env.DEPLOY_SELF_ROOT = tmp;

const fakeApp: CatalogApp = {
  id: "testapp",
  name: "Test App",
  description: "test",
  category: "test",
  image: "example/test:1",
  port: 9999,
  containerPort: 80,
  env: [{ key: "FOO", required: true }],
  composeExtra: "    volumes:\n      - testapp-data:/data",
};

afterAll(() => rmSync(tmp, { recursive: true, force: true }));

describe("env file", () => {
  it("writeEnvFile + readEnvFile round-trip", () => {
    const dir = mkdtempSync(join(tmpdir(), "ds-env-"));
    writeEnvFile(dir, { A: "1", B: "two words", C: "" });
    const parsed = readEnvFile(dir);
    expect(parsed.A).toBe("1");
    expect(parsed.B).toBe("two words");
    expect(parsed.C).toBe("");
    rmSync(dir, { recursive: true, force: true });
  });

  it("readEnvFile ignores comments/blanks/malformed", () => {
    const dir = mkdtempSync(join(tmpdir(), "ds-env-"));
    writeEnvFile(dir, {});
    writeFileSync(
      envPath(dir),
      "# comment\n\nGOOD=1\nNOEQUALS\n=noname\n spaced = v \n",
    );
    const parsed = readEnvFile(dir);
    expect(parsed.GOOD).toBe("1");
    expect(parsed.NOEQUALS).toBeUndefined();
    expect(parsed.noname).toBeUndefined();
    expect(parsed.spaced).toBe("v");
    rmSync(dir, { recursive: true, force: true });
  });

  it("missing file reads as empty", () => {
    expect(readEnvFile(join(tmp, "does-not-exist"))).toEqual({});
  });
});

describe("materializeApp", () => {
  it("writes compose, .env and mise.toml", () => {
    const dir = materializeApp(fakeApp, { slug: "test-app", port: 1234, env: { FOO: "bar" } });
    expect(dir).toBe(appDir("test-app"));

    const compose = readFileSync(composePath(dir), "utf8");
    expect(compose).toContain("image: example/test:1");
    expect(compose).toContain('"1234:80"');
    expect(compose).toContain("env_file: .env");
    expect(compose).toContain("restart: unless-stopped");
    expect(compose).toContain("testapp-data:");

    const mise = readFileSync(join(dir, "mise.toml"), "utf8");
    for (const t of ["up", "down", "restart", "upgrade", "logs", "status"]) {
      expect(mise).toContain(`[tasks.${t}]`);
    }

    const env = readEnvFile(dir);
    expect(env.FOO).toBe("bar");

    removeAppDir(dir);
  });

  it("omits env_file when env is empty", () => {
    const dir = materializeApp(fakeApp, { slug: "noenv", port: 1234, env: {} });
    const compose = readFileSync(composePath(dir), "utf8");
    expect(compose).not.toContain("env_file");
    removeAppDir(dir);
  });

  it("generates podman compose tasks when runtime is podman", () => {
    const dir = materializeApp(fakeApp, { slug: "podapp", port: 1234, env: {}, runtime: "podman" });
    const mise = readFileSync(join(dir, "mise.toml"), "utf8");
    expect(mise).toContain('run = "podman compose up -d"');
    expect(mise).toContain('run = "podman compose pull && podman compose up -d"');
    expect(mise).not.toContain("docker compose");
    removeAppDir(dir);
  });
});
