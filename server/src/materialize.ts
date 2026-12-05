import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import type { CatalogApp } from "../../shared/catalog";
import type { ContainerRuntime } from "./mise";

export function deployRoot() {
  return process.env.DEPLOY_SELF_ROOT ?? join(homedir(), ".deploy-self");
}

export function appDir(slug: string) {
  return join(deployRoot(), "apps", slug);
}

export function composePath(dir: string) {
  return join(dir, "docker-compose.yml");
}

export function envPath(dir: string) {
  return join(dir, ".env");
}

function buildCompose(app: CatalogApp, port: number, hasEnv: boolean) {
  const lines = [
    "services:",
    "  app:",
    `    image: ${app.image}`,
    `    container_name: deploy-self-${app.id}`,
    "    restart: unless-stopped",
    "    ports:",
    `      - "${port}:${app.containerPort}"`,
  ];
  if (hasEnv) lines.push("    env_file: .env");
  if (app.composeExtra) {
    for (const l of app.composeExtra.split("\n")) lines.push(l);
  }
  lines.push("", "volumes:");
  const vols = new Set<string>();
  for (const m of (app.composeExtra ?? "").matchAll(/- ([a-z0-9-]+):\//g)) vols.add(m[1]);
  for (const v of vols) lines.push(`  ${v}:`);
  return lines.join("\n") + "\n";
}

function miseToml(runtime: ContainerRuntime) {
  const c = `${runtime} compose`;
  return `[tasks.up]
run = "${c} up -d"

[tasks.down]
run = "${c} down"

[tasks.restart]
run = "${c} up -d --force-recreate"

[tasks.upgrade]
run = "${c} pull && ${c} up -d"

[tasks.logs]
run = "${c} logs -f --tail=200"

[tasks.status]
run = "${c} ps"
`;
}

export type MaterializeInput = {
  slug: string;
  port: number;
  /** resolved env values (defaults + user input) */
  env: Record<string, string>;
  /** container CLI used in the generated mise tasks (default docker) */
  runtime?: ContainerRuntime;
};

/** (Re)write mise.toml for an app dir — used at deploy time and to keep tasks on the current runtime. */
export function writeTasksFile(dir: string, runtime: ContainerRuntime) {
  writeFileSync(join(dir, "mise.toml"), miseToml(runtime));
}

/** Writes compose.yml, .env and mise.toml for an app; returns the app dir. */
export function materializeApp(app: CatalogApp, input: MaterializeInput) {
  const dir = appDir(input.slug);
  mkdirSync(dir, { recursive: true });
  writeFileSync(composePath(dir), buildCompose(app, input.port, Object.keys(input.env).length > 0));
  writeEnvFile(dir, input.env);
  writeTasksFile(dir, input.runtime ?? "docker");
  return dir;
}

/** Write KEY=value lines to <dir>/.env (creates the file, overwrites it). */
export function writeEnvFile(dir: string, env: Record<string, string>) {
  mkdirSync(dir, { recursive: true });
  const body = Object.entries(env)
    .map(([k, v]) => `${k}=${v}`)
    .join("\n");
  writeFileSync(envPath(dir), body ? body + "\n" : "");
}

/** Parse a .env file into a key -> value map (ignores comments/blanks). */
export function readEnvFile(dir: string): Record<string, string> {
  const path = envPath(dir);
  if (!existsSync(path)) return {};
  const out: Record<string, string> = {};
  for (const raw of readFileSync(path, "utf8").split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith("#")) continue;
    const eq = line.indexOf("=");
    if (eq <= 0) continue;
    out[line.slice(0, eq).trim()] = line.slice(eq + 1).trim();
  }
  return out;
}

/** Remove an app's whole directory tree. */
export function removeAppDir(dir: string) {
  if (existsSync(dir)) rmSync(dir, { recursive: true, force: true });
}
