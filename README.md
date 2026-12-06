# my-computer

Visualize your computer in the web — a local dev hub.

**my-computer** is a single Bun process + SQLite + a static web build that
turns your machine into a browsable dashboard: scanned projects across every
drive, listening ports, installed programs, data stores, disk usage & cleanup,
an HTTP playground, deployable container marketplace, and a chat bar wired to
your AI coding agents (devin, claude, aider, gemini, codex…). It also still
deploys self-hosted software four ways:
catalog apps as [Docker Compose](https://docs.docker.com/compose/) stacks,
your own **local git repos** or **git URLs** (auto-detected stack —
bun/node/rust/go/python — run on the host or containerized with a generated
Dockerfile), and **any container image** from Docker Hub / GHCR / private
registries. Pick a source, hit deploy — logs stream live over SSE.

## Why

Coolify/Dokploy are full PaaS (Postgres + Redis + Traefik). CasaOS/Umbrel are
appliance OSes. **my-computer is a single Bun process + SQLite + a static web
build** that uses the task runner you already have to deploy the apps you
actually run.

## Stack

- **[Elysia](https://elysiajs.com) on Bun** — REST API + SSE log streaming
- **[NSH](https://nsh.dev)** — native-feeling TSX frontend, packaged to a
  static web build (WASM runtime)
- **Drizzle ORM + libsql** — local SQLite, zero infra
- **mise** — containerized apps live in `~/.my-computer/apps/<slug>/` with a
  generated `mise.toml` (`up` / `down` / `restart` / `upgrade` / `logs` /
  `status` tasks wrapping `docker|podman compose`)
- **Vite+ (`vp`)** — fmt + lint (`vp check`) and tests (`vp test`, Vitest)
- Real URL routes — `/`, `/marketplace`, `/projects`, `/ports`, `/programs`,
  `/data`, `/playground`, `/cleanup`, `/chat`, `/settings`, `/app/<slug>`

## Quick start

```bash
git clone <repo> && cd my-computer
bun install
bun run db:push     # create tables in ./drizzle/db.sqlite
bun run app:build   # package the NSH web app -> app/.nsh/out/app
bun run start       # http://localhost:7400
```

Or for development:

```bash
bun run dev         # watch-mode API server on :7400
bun run app:dev     # NSH dev loop for the frontend
```

First visit → **Catalog** for packaged apps, or **Deploy** for a local
project (path to a git repo), a git URL, or any image ref. No login — the
server binds to `127.0.0.1` only. Container deploys need `mise` + a runtime
(`docker` or `podman`); host-run deploys need the project's own toolchain
(bun, cargo, go, python…).

## How deploys work

1. Catalog manifest (`shared/catalog.ts`) defines image, port, env schema;
   source deploys are detected by `server/src/projects.ts` (stack, install /
   build / start commands, port guess, Dockerfile for the container fallback).
2. On deploy, `server/src/materialize.ts` writes `docker-compose.yml`, `.env`,
   `mise.toml` into `~/.my-computer/apps/<slug>/` (container kinds), or the
   run plan is stored on the app row (host-run kinds).
3. Container tasks spawn `mise run up` there; host-run apps spawn the start
   command via `server/src/runner.ts`. Every output line lands in the `logs`
   table and is pushed to SSE subscribers instantly.
4. A 20s reconciler (`refreshStatuses`) keeps `status` honest — container
   inspect when a daemon is up, runner liveness + TCP probe for host apps.

You can also drive everything from the CLI — each app dir is a normal mise
project:

```bash
cd ~/.my-computer/apps/vaultwarden
mise run up
mise run logs
```

## API

All under `/api`, no auth (localhost-only server):

- `GET /api/apps`, `GET /api/apps/:slug`, `GET /api/catalog`,
  `POST /api/deploy` (kind: `catalog` | `local` | `git` | `image`)
- `POST /api/projects/detect` — preview stack detection for a local path
- `POST /api/apps/:slug/{stop,restart,upgrade,env}`, `DELETE /api/apps/:slug`,
  `GET /api/apps/:slug/env`
- `GET /api/apps/:slug/logs` (history), `GET /api/apps/:slug/logs/stream` (SSE)
- `GET /api/activity`, `GET /api/system`, `POST /api/system/refresh`

## Adding a catalog app

Add an entry to `shared/catalog.ts` — image, host port, container port, env
schema, optional extra compose YAML (volumes etc.). Community PRs welcome.

## Development

```bash
bun run check      # vp check — fmt + lint
bun run test       # vp test — Vitest suite
bun run typecheck  # tsc --noEmit (server + shared + tests)
bun run build      # typecheck + package NSH web app
```

## License

MIT
