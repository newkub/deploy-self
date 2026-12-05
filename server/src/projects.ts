import { existsSync, readFileSync } from "node:fs";
import { basename, join } from "node:path";

/** A detected way to build+run a source project on the host or in a container. */
export type RunPlan = {
  /** detected stack id */
  stack: string;
  /** human label, e.g. "Bun / TypeScript" */
  label: string;
  /** host: install command (nullable) */
  install?: string;
  /** host: build command (nullable) */
  build?: string;
  /** host: long-running start command */
  start: string;
  /** env var name the app reads its port from, if any */
  portEnv?: string;
  /** suggested host port */
  port: number;
  /** env keys the project likely needs (PORT etc.) — informational */
  envHints: string[];
};

export type Detection = {
  dir: string;
  isGit: boolean;
  stack: string | null;
  label: string | null;
  plan: RunPlan | null;
  /** dockerfile body for the containerize fallback (null = unsupported) */
  dockerfile: string | null;
  notes: string[];
};

function readJson(path: string): any | null {
  try {
    return JSON.parse(readFileSync(path, "utf8"));
  } catch {
    return null;
  }
}

function has(dir: string, ...names: string[]) {
  return names.some((n) => existsSync(join(dir, n)));
}

/** Best-effort port guess: .env PORT=, package.json scripts mentioning --port, common defaults. */
export function guessPort(dir: string, stack: string): number {
  try {
    const envFile = join(dir, ".env");
    if (existsSync(envFile)) {
      const m = readFileSync(envFile, "utf8").match(/^\s*(?:PORT|port)\s*=\s*(\d+)/m);
      if (m) return Number(m[1]);
    }
  } catch {
    /* ignore */
  }
  const pkg = readJson(join(dir, "package.json"));
  const scripts = JSON.stringify(pkg?.scripts ?? {});
  const m = scripts.match(/--port[=\s]+(\d{2,5})/);
  if (m) return Number(m[1]);
  switch (stack) {
    case "rust":
      return 8080;
    case "go":
      return 8080;
    case "python":
      return 8000;
    default:
      return 3000;
  }
}

function nodePlan(dir: string, runtime: "bun" | "node"): RunPlan | null {
  const pkg = readJson(join(dir, "package.json"));
  if (!pkg) return null;
  const scripts = pkg.scripts ?? {};
  const isBun =
    runtime === "bun" ||
    (typeof pkg.packageManager === "string" && pkg.packageManager.startsWith("bun")) ||
    has(dir, "bun.lock", "bun.lockb");
  const pm = isBun ? "bun" : "npm";
  const install = isBun ? "bun install" : "npm install";
  const build = scripts.build ? `${pm} run build` : undefined;
  const start = scripts.start
    ? `${pm} run start`
    : scripts.dev
      ? `${pm} run dev`
      : isBun && has(dir, "src", "index.ts")
        ? "bun run src/index.ts"
        : null;
  if (!start) return null;
  return {
    stack: isBun ? "bun" : "node",
    label: isBun ? "Bun / TypeScript" : "Node.js",
    install,
    build,
    start,
    portEnv: "PORT",
    port: guessPort(dir, isBun ? "bun" : "node"),
    envHints: ["PORT"],
  };
}

function rustPlan(dir: string): RunPlan | null {
  const toml = readFileSync(join(dir, "Cargo.toml"), "utf8");
  const name =
    toml.match(/^name\s*=\s*"([^"]+)"/m)?.[1] ?? basename(dir).replace(/[^a-zA-Z0-9_-]/g, "-");
  return {
    stack: "rust",
    label: "Rust (cargo)",
    install: undefined,
    build: "cargo build --release",
    start: `.\\target\\release\\${name}.exe`,
    portEnv: "PORT",
    port: guessPort(dir, "rust"),
    envHints: ["PORT"],
  };
}

function goPlan(dir: string): RunPlan | null {
  return {
    stack: "go",
    label: "Go",
    install: undefined,
    build: "go build -o app.exe .",
    start: ".\\app.exe",
    portEnv: "PORT",
    port: guessPort(dir, "go"),
    envHints: ["PORT"],
  };
}

function pythonPlan(dir: string): RunPlan | null {
  const hasVenv = has(dir, "pyproject.toml", "requirements.txt", "Pipfile");
  if (!hasVenv) return null;
  const start = has(dir, "manage.py")
    ? "python manage.py runserver 0.0.0.0:8000"
    : has(dir, "app.py")
      ? "python app.py"
      : has(dir, "main.py")
        ? "python main.py"
        : null;
  if (!start) return null;
  const install = has(dir, "pyproject.toml")
    ? "pip install -e ."
    : has(dir, "requirements.txt")
      ? "pip install -r requirements.txt"
      : undefined;
  return {
    stack: "python",
    label: "Python",
    install,
    build: undefined,
    start,
    portEnv: "PORT",
    port: guessPort(dir, "python"),
    envHints: ["PORT"],
  };
}

// ---------- Dockerfiles for the containerize fallback ----------

function dockerfileFor(stack: string): string | null {
  switch (stack) {
    case "bun":
      return `FROM oven/bun:1 AS deps
WORKDIR /app
COPY package.json bun.lock* ./
RUN bun install --frozen-lockfile || bun install

FROM oven/bun:1
WORKDIR /app
COPY --from=deps /app/node_modules ./node_modules
COPY . .
ENV PORT=3000
EXPOSE 3000
CMD ["bun", "run", "start"]
`;
    case "node":
      return `FROM node:22-alpine AS deps
WORKDIR /app
COPY package*.json ./
RUN npm ci || npm install

FROM node:22-alpine
WORKDIR /app
COPY --from=deps /app/node_modules ./node_modules
COPY . .
ENV PORT=3000
EXPOSE 3000
CMD ["npm", "start"]
`;
    case "rust":
      return `FROM rust:1-bookworm AS build
WORKDIR /app
COPY Cargo.toml Cargo.lock* ./
RUN mkdir src && echo 'fn main(){}' > src/main.rs && cargo build --release && rm -rf src
COPY src ./src
RUN touch src/main.rs && cargo build --release

FROM debian:bookworm-slim
WORKDIR /app
COPY --from=build /app/target/release/app /app/app
ENV PORT=8080
EXPOSE 8080
CMD ["./app"]
`;
    case "go":
      return `FROM golang:1.23-alpine AS build
WORKDIR /app
COPY go.mod go.sum* ./
RUN go mod download || true
COPY . .
RUN CGO_ENABLED=0 go build -o app .

FROM alpine:3.20
WORKDIR /app
COPY --from=build /app/app /app/app
ENV PORT=8080
EXPOSE 8080
CMD ["./app"]
`;
    case "python":
      return `FROM python:3.12-slim
WORKDIR /app
COPY requirements.txt* pyproject.toml* ./
RUN pip install --no-cache-dir -r requirements.txt 2>/dev/null || pip install --no-cache-dir . 2>/dev/null || true
COPY . .
ENV PORT=8000
EXPOSE 8000
CMD ["python", "app.py"]
`;
    default:
      return null;
  }
}

/** Detect how to run the project in `dir`. Requires a .git dir unless `requireGit` is false. */
export function detectProject(dir: string, opts?: { requireGit?: boolean }): Detection {
  const notes: string[] = [];
  const isGit = has(dir, ".git");
  if (opts?.requireGit !== false && !isGit) {
    return {
      dir,
      isGit,
      stack: null,
      label: null,
      plan: null,
      dockerfile: null,
      notes: ["No .git directory found — pick a git repository root."],
    };
  }

  let plan: RunPlan | null = null;
  if (has(dir, "Cargo.toml")) plan = rustPlan(dir);
  else if (has(dir, "go.mod")) plan = goPlan(dir);
  else if (has(dir, "package.json")) {
    const pkg = readJson(join(dir, "package.json"));
    const pm = typeof pkg?.packageManager === "string" ? pkg.packageManager : "";
    plan = nodePlan(dir, pm.startsWith("bun") ? "bun" : "node");
    if (!plan && has(dir, "bun.lock", "bun.lockb")) plan = nodePlan(dir, "bun");
  } else if (has(dir, "pyproject.toml", "requirements.txt", "manage.py")) {
    plan = pythonPlan(dir);
  }

  if (!plan) {
    notes.push(
      "Could not detect a supported stack (looked for package.json, Cargo.toml, go.mod, pyproject.toml/requirements.txt).",
    );
  } else {
    notes.push(`Detected ${plan.label}.`);
    if (!plan.install) notes.push("No install step — assumes toolchain deps are already present.");
  }

  return {
    dir,
    isGit,
    stack: plan?.stack ?? null,
    label: plan?.label ?? null,
    plan,
    dockerfile: plan ? dockerfileFor(plan.stack) : null,
    notes,
  };
}
