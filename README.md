# deploy-self

Deploy self-hosted software on your local machine — dead simple.

A local-first web platform that turns a catalog of apps into running
[Docker Compose](https://docs.docker.com/compose/) stacks, driven by
[`mise`](https://mise.jdx.dev) tasks. Pick an app, fill in env vars, hit
deploy — logs stream live over SSE while `mise run up` does the work.

## Why

Coolify/Dokploy are full PaaS (Postgres + Redis + Traefik). CasaOS/Umbrel are
appliance OSes. **deploy-self is a single Bun process + SQLite + a static web
build** that uses the task runner you already have to deploy the apps you
actually run.

## Stack

- **[Elysia](https://elysiajs.com) on Bun** — REST API + SSE log streaming
- **[NSH](https://nsh.dev)** — native-feeling TSX frontend, packaged to a
  static web build (WASM runtime)
- **Drizzle ORM + libsql** — local SQLite, zero infra
- **mise** — every app lives in `~/.deploy-self/apps/<slug>/` with a generated
  `mise.toml` (`up` / `down` / `restart` / `upgrade` / `logs` / `status` tasks
  wrapping `docker compose`)

## Quick start

```bash
git clone <repo> && cd deploy-self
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

First visit → register an account → **Catalog** → pick an app → **Deploy**.
Requires `mise` and `docker` (compose plugin) on PATH.

## How deploys work

1. Catalog manifest (`shared/catalog.ts`) defines image, port, env schema.
2. On deploy, `server/src/materialize.ts` writes `docker-compose.yml`, `.env`,
   `mise.toml` into `~/.deploy-self/apps/<slug>/`.
3. `server/src/mise.ts` spawns `mise run up` there; every output line lands in
   the `logs` table and is pushed to SSE subscribers instantly.
4. A 20s reconciler (`refreshStatuses`) keeps `status` honest — via
   `docker inspect` when docker is available, else a TCP probe on the app port.

You can also drive everything from the CLI — each app dir is a normal mise
project:

```bash
cd ~/.deploy-self/apps/vaultwarden
mise run up
mise run logs
```

## API

All under `/api`, session-cookie auth (`ds_session`):

- `POST /api/auth/login` (mode `login`|`register`), `POST /api/auth/logout`,
  `GET /api/me`
- `GET /api/apps`, `GET /api/apps/:slug`, `GET /api/catalog`,
  `POST /api/deploy`
- `POST /api/apps/:slug/{stop,restart,upgrade,env}`, `DELETE /api/apps/:slug`,
  `GET /api/apps/:slug/env`
- `GET /api/apps/:slug/logs` (history), `GET /api/apps/:slug/logs/stream` (SSE)
- `GET /api/activity`, `GET /api/system`, `POST /api/system/refresh`

## Adding a catalog app

Add an entry to `shared/catalog.ts` — image, host port, container port, env
schema, optional extra compose YAML (volumes etc.). Community PRs welcome.

## Development

```bash
bun run typecheck   # tsc --noEmit (server + shared + tests)
bun run test        # vitest
bun run build       # typecheck + package NSH web app
```

## License

MIT
