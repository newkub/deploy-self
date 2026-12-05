import { mkdirSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import type { CatalogApp } from "../catalog/apps";

export function deployRoot() {
  return join(homedir(), ".deploy-self");
}

export function appDir(slug: string) {
  return join(deployRoot(), "apps", slug);
}

function buildCompose(app: CatalogApp, port: number, envKeys: string[]) {
  const lines = [
    "services:",
    "  app:",
    `    image: ${app.image}`,
    `    container_name: deploy-self-${app.id}`,
    "    restart: unless-stopped",
    "    ports:",
    `      - "${port}:${app.containerPort}"`,
  ];
  if (envKeys.length) lines.push("    env_file: .env");
  if (app.composeExtra) {
    for (const l of app.composeExtra.split("\n")) lines.push(l);
  }
  lines.push("", "volumes:");
  // collect volume names from composeExtra (- name:/path lines)
  const vols = new Set<string>();
  for (const m of (app.composeExtra ?? "").matchAll(/- ([a-z0-9-]+):\//g)) vols.add(m[1]);
  for (const v of vols) lines.push(`  ${v}:`);
  return lines.join("\n") + "\n";
}

const MISE_TOML = `[tasks.up]
run = "docker compose up -d"

[tasks.down]
run = "docker compose down"

[tasks.restart]
run = "docker compose up -d --force-recreate"

[tasks.logs]
run = "docker compose logs -f --tail=200"

[tasks.status]
run = "docker compose ps"
`;

export type MaterializeInput = {
  slug: string;
  port: number;
  /** resolved env values (defaults + user input) */
  env: Record<string, string>;
};

/** Writes compose.yml, .env and mise.toml for an app; returns the app dir. */
export function materializeApp(app: CatalogApp, input: MaterializeInput) {
  const dir = appDir(input.slug);
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, "docker-compose.yml"), buildCompose(app, input.port, Object.keys(input.env)));
  writeFileSync(join(dir, ".env"), Object.entries(input.env).map(([k, v]) => `${k}=${v}`).join("\n") + "\n");
  writeFileSync(join(dir, "mise.toml"), MISE_TOML);
  return dir;
}
