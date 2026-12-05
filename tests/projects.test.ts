import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, test } from "vitest";
import { detectProject, guessPort } from "../server/src/projects";

const dirs: string[] = [];
function fixture(files: Record<string, string>) {
  const dir = mkdtempSync(join(tmpdir(), "ds-proj-"));
  dirs.push(dir);
  for (const [name, content] of Object.entries(files)) {
    const p = join(dir, name);
    mkdirSync(join(p, ".."), { recursive: true });
    writeFileSync(p, content);
  }
  mkdirSync(join(dir, ".git"), { recursive: true });
  return dir;
}

afterAll(() => {
  for (const d of dirs) rmSync(d, { recursive: true, force: true });
});

describe("detectProject", () => {
  test("detects a bun/typescript project", () => {
    const dir = fixture({
      "package.json": JSON.stringify({
        name: "demo",
        packageManager: "bun@1.2.0",
        scripts: { dev: "bun run src/index.ts", build: "bun build src/index.ts" },
      }),
      "bun.lock": "",
      "src/index.ts": "console.log(1)",
    });
    const det = detectProject(dir);
    expect(det.stack).toBe("bun");
    expect(det.plan?.install).toBe("bun install");
    expect(det.plan?.build).toBe("bun run build");
    expect(det.plan?.start).toBe("bun run dev");
    expect(det.dockerfile).toContain("oven/bun");
  });

  test("detects node with npm fallback", () => {
    const dir = fixture({
      "package.json": JSON.stringify({ name: "n", scripts: { start: "node server.js" } }),
      "server.js": "",
    });
    const det = detectProject(dir);
    expect(det.stack).toBe("node");
    expect(det.plan?.install).toBe("npm install");
    expect(det.plan?.start).toBe("npm run start");
    expect(det.plan?.build).toBeUndefined();
  });

  test("detects rust via Cargo.toml", () => {
    const dir = fixture({
      "Cargo.toml": '[package]\nname = "myapi"\nversion = "0.1.0"\n',
      "src/main.rs": "fn main() {}",
    });
    const det = detectProject(dir);
    expect(det.stack).toBe("rust");
    expect(det.plan?.build).toBe("cargo build --release");
    expect(det.plan?.start).toContain("myapi");
    expect(det.dockerfile).toContain("rust:1-bookworm");
  });

  test("detects go via go.mod", () => {
    const dir = fixture({
      "go.mod": "module example.com/x\n\ngo 1.22\n",
      "main.go": "package main",
    });
    const det = detectProject(dir);
    expect(det.stack).toBe("go");
    expect(det.plan?.start).toBe(".\\app.exe");
  });

  test("detects python via requirements.txt", () => {
    const dir = fixture({ "requirements.txt": "flask\n", "app.py": "" });
    const det = detectProject(dir);
    expect(det.stack).toBe("python");
    expect(det.plan?.install).toBe("pip install -r requirements.txt");
  });

  test("returns null plan for unknown stack", () => {
    const dir = fixture({ "README.md": "hi" });
    const det = detectProject(dir);
    expect(det.plan).toBeNull();
    expect(det.dockerfile).toBeNull();
    expect(det.notes[0]).toMatch(/Could not detect/);
  });

  test("requires .git by default", () => {
    const dir = mkdtempSync(join(tmpdir(), "ds-nogit-"));
    dirs.push(dir);
    writeFileSync(join(dir, "package.json"), JSON.stringify({ scripts: { start: "node x.js" } }));
    const det = detectProject(dir);
    expect(det.isGit).toBe(false);
    expect(det.plan).toBeNull();
    expect(det.notes[0]).toMatch(/\.git/);
  });

  test("guessPort reads PORT from .env", () => {
    const dir = fixture({ ".env": "PORT=9999\n", "package.json": "{}" });
    expect(guessPort(dir, "node")).toBe(9999);
  });
});
