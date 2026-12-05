# deploy-self

Deploy self-hosted software on your local machine — dead simple.

A local-first web platform that turns a catalog of apps into running
[Docker Compose](https://docs.docker.com/compose/) stacks, driven by
[`mise`](https://mise.jdx.dev) tasks. Pick an app, fill in env vars, hit
deploy — logs stream into the UI while `mise run up` does the work.

## Why

Coolify/Dokploy are full PaaS (Postgres + Redis + Traefik). CasaOS/Umbrel are
appliance OSes. **deploy-self is a single Node process + SQLite** that uses the
task runner you already have to deploy the apps you actually run.

## Stack

- **SolidStart v2** (Solid + Nitro) — SSR web app
- **Drizzle ORM + libsql** — local SQLite, zero infra
- **TanStack Query** — data fetching/polling
- **mise** — every app lives in `~/.deploy-self/apps/<slug>/` with a generated
  `mise.toml` (`up` / `down` / `restart` / `logs` / `status` tasks wrapping
  `docker compose`)

## Quick start

```bash
git clone <repo> && cd deploy-self
bun install
bun run db:push     # create tables in ./drizzle/db.sqlite
bun run dev        # http://localhost:3000
```

First visit → register an account → **Catalog** → pick an app → **Deploy**.
Requires `mise` and `docker` (compose plugin) on PATH.

Production:

```bash
bun run build && bun run start   # serves .output on :3000
```

## How deploys work

1. Catalog manifest (`src/catalog/apps.ts`) defines image, port, env schema.
2. On deploy, `src/server/materialize.ts` writes `docker-compose.yml`, `.env`,
   `mise.toml` into `~/.deploy-self/apps/<slug>/`.
3. `src/server/mise.ts` spawns `mise run up` there and streams output into the
   `logs` table — the app page polls it live.
4. Status (`deploying`/`running`/`stopped`/`failed`) is tracked in SQLite.

You can also drive everything from the CLI — each app dir is a normal mise
project:

```bash
cd ~/.deploy-self/apps/vaultwarden
mise run up
mise run logs
```

## Adding a catalog app

Add an entry to `src/catalog/apps.ts` — image, host port, container port, env
schema, optional extra compose YAML (volumes etc.). Community PRs welcome.

## License

MIT
