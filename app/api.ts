// API client for the deploy-self backend (same origin).

export type User = { id: number; username: string };
export type AppStatus = "deploying" | "running" | "stopped" | "failed";

export type DeployedApp = {
  id: string;
  catalogId: string;
  name: string;
  dir: string;
  port: number;
  domain: string | null;
  status: AppStatus;
  createdAt: number;
  updatedAt: number;
};

export type Deployment = {
  id: string;
  appId: string;
  task: string;
  status: string;
  exitCode: number | null;
  startedAt: number;
  finishedAt: number | null;
};

export type AppDetail = DeployedApp & { deployments: Deployment[] };

export type EnvVar = {
  key: string;
  label?: string;
  secret?: boolean;
  required?: boolean;
  default?: string;
  placeholder?: string;
};

export type CatalogEntry = {
  id: string;
  name: string;
  description: string;
  category: string;
  image: string;
  port: number;
  containerPort: number;
  env: EnvVar[];
  deployed: DeployedApp | null;
};

export type ActivityItem = Deployment & { appName: string };

export type LogLine = { id: number; ts: number; line: string };

export type SystemStatus = {
  platform: string;
  arch: string;
  node: string;
  mise: string;
  docker: string;
  podman: string;
  runtime: "docker" | "podman";
  deployRoot: string;
  home: string;
  appDirExample: string;
};

async function req<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(path, {
    credentials: "same-origin",
    headers: init?.body ? { "content-type": "application/json" } : undefined,
    ...init,
  });
  const text = await res.text();
  let data: any = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = { error: text.slice(0, 200) };
  }
  if (!res.ok) throw new Error(data?.error ?? `HTTP ${res.status}`);
  return data as T;
}

export const api = {
  me: () => req<{ user: User | null }>("/api/me"),
  login: (username: string, password: string, mode: "login" | "register") =>
    req<{ user: User }>("/api/auth/login", {
      method: "POST",
      body: JSON.stringify({ username, password, mode }),
    }),
  logout: () => req<{ ok: boolean }>("/api/auth/logout", { method: "POST" }),
  apps: () => req<DeployedApp[]>("/api/apps"),
  catalog: () => req<CatalogEntry[]>("/api/catalog"),
  app: (slug: string) => req<AppDetail | null>(`/api/apps/${slug}`),
  deploy: (input: {
    catalogId: string;
    name?: string;
    port?: number;
    domain?: string;
    env?: Record<string, string>;
  }) => req<{ slug: string; runtime?: "docker" | "podman" }>("/api/deploy", { method: "POST", body: JSON.stringify(input) }),
  stop: (slug: string) => req(`/api/apps/${slug}/stop`, { method: "POST" }),
  restart: (slug: string) => req(`/api/apps/${slug}/restart`, { method: "POST" }),
  upgrade: (slug: string) => req(`/api/apps/${slug}/upgrade`, { method: "POST" }),
  remove: (slug: string) => req(`/api/apps/${slug}`, { method: "DELETE" }),
  appLogsOnce: (slug: string, q = "", limit = 500) =>
    req<LogLine[]>(`/api/apps/${slug}/logs?limit=${limit}&q=${encodeURIComponent(q)}`),
  appEnv: (slug: string) =>
    req<{ vars: { key: string; secret: boolean; value: string; hasValue: boolean }[]; catalogEnv: EnvVar[] }>(
      `/api/apps/${slug}/env`,
    ),
  updateEnv: (slug: string, env: Record<string, string>) =>
    req(`/api/apps/${slug}/env`, { method: "POST", body: JSON.stringify({ env }) }),
  activity: (limit = 50) => req<ActivityItem[]>(`/api/activity?limit=${limit}`),
  system: () => req<SystemStatus>("/api/system"),
};

/** Parse an SSE stream of `data: {...}` lines into log rows. */
export async function* streamLogs(slug: string, signal?: AbortSignal) {
  const res = await fetch(`/api/apps/${slug}/logs/stream`, {
    credentials: "same-origin",
    signal,
    headers: { accept: "text/event-stream" },
  });
  if (!res.ok || !res.body) throw new Error(`stream failed: HTTP ${res.status}`);
  const decoder = new TextDecoder();
  let rest = "";
  for await (const chunk of res.body) {
    rest += decoder.decode(chunk as Uint8Array, { stream: true });
    const parts = rest.split("\n\n");
    rest = parts.pop() ?? "";
    for (const part of parts) {
      for (const line of part.split("\n")) {
        if (!line.startsWith("data: ")) continue;
        try {
          yield JSON.parse(line.slice(6)) as { type: string } & LogLine;
        } catch {
          /* skip malformed */
        }
      }
    }
  }
}
