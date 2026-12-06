export type EnvVar = {
  key: string;
  label?: string;
  secret?: boolean;
  required?: boolean;
  default?: string;
  placeholder?: string;
};

export type CatalogApp = {
  id: string;
  name: string;
  description: string;
  category: string;
  image: string;
  /** port exposed on the host */
  port: number;
  /** port the container listens on */
  containerPort: number;
  env: EnvVar[];
  /** project website — used for the marketplace logo */
  site?: string;
  /** extra compose YAML appended under services.app (volumes, etc.) */
  composeExtra?: string;
};

export const catalog: CatalogApp[] = [
  {
    id: "vaultwarden",
    site: "vaultwarden.bitwarden.com",
    name: "Vaultwarden",
    description: "Self-hosted Bitwarden-compatible password manager.",
    category: "productivity",
    image: "vaultwarden/server:latest",
    port: 8080,
    containerPort: 80,
    env: [
      { key: "DOMAIN", label: "https://vault.localhost", required: true },
      {
        key: "ADMIN_TOKEN",
        label: "Admin token",
        secret: true,
        required: true,
        placeholder: "generate with: openssl rand -base64 48",
      },
    ],
    composeExtra: `    volumes:\n      - vaultwarden-data:/data`,
  },
  {
    id: "uptime-kuma",
    site: "uptime.kuma.pet",
    name: "Uptime Kuma",
    description: "Fancy self-hosted monitoring dashboard.",
    category: "monitoring",
    image: "louislam/uptime-kuma:1",
    port: 3001,
    containerPort: 3001,
    env: [],
    composeExtra: `    volumes:\n      - uptime-kuma-data:/app/data`,
  },
  {
    id: "ntfy",
    site: "ntfy.sh",
    name: "ntfy",
    description: "Simple HTTP-based pub-sub notification service.",
    category: "messaging",
    image: "binwiederhier/ntfy:latest",
    port: 8090,
    containerPort: 80,
    env: [],
    composeExtra: `    command: serve\n    volumes:\n      - ntfy-cache:/var/cache/ntfy\n      - ntfy-lib:/var/lib/ntfy`,
  },
  {
    id: "homepage",
    site: "gethomepage.dev",
    name: "Homepage",
    description: "Modern, fully static, fast, secure fully proxied dashboard.",
    category: "dashboard",
    image: "ghcr.io/gethomepage/homepage:latest",
    port: 3100,
    containerPort: 3000,
    env: [{ key: "HOMEPAGE_ALLOWED_HOSTS", label: "localhost:3100", default: "localhost:3100" }],
    composeExtra: `    volumes:\n      - homepage-config:/app/config`,
  },
  {
    id: "n8n",
    site: "n8n.io",
    name: "n8n",
    description: "Fair-code workflow automation tool.",
    category: "automation",
    image: "docker.n8n.io/n8nio/n8n:latest",
    port: 5678,
    containerPort: 5678,
    env: [
      {
        key: "N8N_ENCRYPTION_KEY",
        secret: true,
        required: true,
        placeholder: "random 32+ char string",
      },
      { key: "N8N_HOST", default: "localhost" },
      { key: "N8N_PORT", default: "5678" },
      { key: "N8N_PROTOCOL", default: "http" },
      { key: "WEBHOOK_URL", default: "http://localhost:5678/" },
    ],
    composeExtra: `    volumes:\n      - n8n-data:/home/node/.n8n`,
  },
  {
    id: "paperless",
    site: "paperless-ngx.com",
    name: "Paperless-ngx",
    description: "Document management system — scan, index, archive PDFs.",
    category: "productivity",
    image: "ghcr.io/paperless-ngx/paperless-ngx:latest",
    port: 8010,
    containerPort: 8000,
    env: [
      {
        key: "PAPERLESS_SECRET_KEY",
        secret: true,
        required: true,
        placeholder: "random 50+ char string",
      },
    ],
    composeExtra: `    volumes:\n      - paperless-data:/usr/src/paperless/data\n      - paperless-media:/usr/src/paperless/media\n      - paperless-export:/usr/src/paperless/export\n      - paperless-consume:/usr/src/paperless/consume`,
  },
  {
    id: "grafana",
    site: "grafana.com",
    name: "Grafana",
    description: "Analytics & monitoring dashboards.",
    category: "monitoring",
    image: "grafana/grafana:latest",
    port: 3000,
    containerPort: 3000,
    env: [],
    composeExtra: `    volumes:\n      - grafana-data:/var/lib/grafana`,
  },
  {
    id: "authentik",
    site: "goauthentik.io",
    name: "Authentik",
    description: "Identity provider — SSO for all your self-hosted apps.",
    category: "security",
    image: "ghcr.io/goauthentik/server:latest",
    port: 9000,
    containerPort: 9000,
    env: [
      {
        key: "AUTHENTIK_SECRET_KEY",
        secret: true,
        required: true,
        placeholder: "random 60+ char string",
      },
      { key: "AUTHENTIK_POSTGRESQL__HOST", default: "db" },
      { key: "AUTHENTIK_POSTGRESQL__USER", default: "authentik" },
      { key: "AUTHENTIK_POSTGRESQL__NAME", default: "authentik" },
      { key: "AUTHENTIK_POSTGRESQL__PASSWORD", secret: true, required: true },
    ],
    composeExtra: `    volumes:\n      - authentik-media:/media\n      - authentik-templates:/templates`,
  },
  {
    id: "gitea",
    site: "about.gitea.com",
    name: "Gitea",
    description: "Painless self-hosted Git service.",
    category: "dev",
    image: "gitea/gitea:latest",
    port: 3030,
    containerPort: 3000,
    env: [
      { key: "USER_UID", default: "1000" },
      { key: "USER_GID", default: "1000" },
    ],
    composeExtra: `    volumes:\n      - gitea-data:/data\n      - /etc/timezone:/etc/timezone:ro\n      - /etc/localtime:/etc/localtime:ro`,
  },
  {
    id: "postgres",
    site: "postgresql.org",
    name: "PostgreSQL",
    description: "Battle-tested relational database.",
    category: "database",
    image: "postgres:17-alpine",
    port: 5432,
    containerPort: 5432,
    env: [
      { key: "POSTGRES_USER", default: "postgres", required: true },
      { key: "POSTGRES_PASSWORD", secret: true, required: true },
      { key: "POSTGRES_DB", default: "app" },
    ],
    composeExtra: `    volumes:\n      - postgres-data:/var/lib/postgresql/data`,
  },
];

export function catalogById(id: string) {
  return catalog.find((a) => a.id === id);
}

export function slugify(input: string) {
  return input
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 48);
}
