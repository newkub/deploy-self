// API client for the my-computer backend (same origin).

export type AppStatus = "deploying" | "running" | "stopped" | "failed";
export type AppKind = "catalog" | "local" | "git" | "image";

export type DeployedApp = {
  id: string;
  catalogId: string;
  name: string;
  dir: string;
  port: number;
  domain: string | null;
  status: AppStatus;
  kind?: AppKind;
  source?: string | null;
  run?: string | null;
  pid?: number | null;
  prettyUrl?: string | null;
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
  site?: string;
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
  portless: string;
  proxy: boolean;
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
  apps: () => req<DeployedApp[]>("/api/apps"),
  catalog: () => req<CatalogEntry[]>("/api/catalog"),
  app: (slug: string) => req<AppDetail | null>(`/api/apps/${slug}`),
  deploy: (input: {
    kind?: AppKind;
    catalogId?: string;
    name?: string;
    port?: number;
    domain?: string;
    env?: Record<string, string>;
    source?: string;
    mode?: "host" | "container";
    containerPort?: number;
  }) =>
    req<{ slug: string; runtime?: "docker" | "podman"; mode?: string; stack?: string | null }>(
      "/api/deploy",
      { method: "POST", body: JSON.stringify(input) },
    ),
  detectProject: (path: string) =>
    req<{
      dir: string;
      isGit: boolean;
      stack: string | null;
      label: string | null;
      plan: {
        install: string | null;
        build: string | null;
        start: string;
        port: number;
        portEnv: string | null;
      } | null;
      dockerfile: boolean;
      notes: string[];
    }>("/api/projects/detect", { method: "POST", body: JSON.stringify({ path }) }),
  stop: (slug: string) => req(`/api/apps/${slug}/stop`, { method: "POST" }),
  restart: (slug: string) => req(`/api/apps/${slug}/restart`, { method: "POST" }),
  upgrade: (slug: string) => req(`/api/apps/${slug}/upgrade`, { method: "POST" }),
  remove: (slug: string) => req(`/api/apps/${slug}`, { method: "DELETE" }),
  appLogsOnce: (slug: string, q = "", limit = 500) =>
    req<LogLine[]>(`/api/apps/${slug}/logs?limit=${limit}&q=${encodeURIComponent(q)}`),
  appEnv: (slug: string) =>
    req<{
      vars: { key: string; secret: boolean; value: string; hasValue: boolean }[];
      catalogEnv: EnvVar[];
    }>(`/api/apps/${slug}/env`),
  updateEnv: (slug: string, env: Record<string, string>) =>
    req(`/api/apps/${slug}/env`, { method: "POST", body: JSON.stringify({ env }) }),
  activity: (limit = 50) => req<ActivityItem[]>(`/api/activity?limit=${limit}`),
  system: () => req<SystemStatus>("/api/system"),

  // ---- my-computer hub ----
  hubProjects: (force = false) =>
    req<
      {
        name: string;
        path: string;
        isGit: boolean;
        stack: string | null;
        label: string | null;
        port: number | null;
      }[]
    >(`/api/hub/projects${force ? "?force=1" : ""}`),
  hubPorts: () =>
    req<{ port: number; pid: number; process: string; address: string }[]>("/api/hub/ports"),
  hubPrograms: () =>
    req<
      {
        name: string;
        version: string;
        publisher: string;
        uninstall: string;
        location: string;
      }[]
    >("/api/hub/programs"),
  hubDatastores: () =>
    req<{
      services: { kind: string; name: string; port: number; running: boolean }[];
      files: { path: string; size: number }[];
    }>("/api/hub/datastores"),
  hubDisk: () =>
    req<{ letter: string; path: string; total: number; free: number; used: number }[]>(
      "/api/hub/disk",
    ),
  hubCleanup: (force = false) =>
    req<{ id: string; label: string; path: string; size: number }[]>(
      `/api/hub/cleanup${force ? "?force=1" : ""}`,
    ),
  hubCleanupRun: (ids: string[]) =>
    req<{ id: string; freed: number; error?: string }[]>("/api/hub/cleanup", {
      method: "POST",
      body: JSON.stringify({ ids }),
    }),
  hubPlayground: (input: {
    method?: string;
    url: string;
    headers?: Record<string, string>;
    body?: string;
    timeoutMs?: number;
  }) =>
    req<{
      ok: boolean;
      status?: number;
      statusText?: string;
      headers?: Record<string, string>;
      body?: string;
      truncated?: boolean;
      durationMs: number;
      error?: string;
    }>("/api/hub/playground", { method: "POST", body: JSON.stringify(input) }),
  hubAgents: () => req<{ name: string; command: string }[]>("/api/hub/agents"),
  hubProcesses: () =>
    req<{ pid: number; name: string; cpu: number | null; memMb: number }[]>("/api/hub/processes"),
  hubKillProcess: (pid: number) =>
    req<{ ok: boolean }>("/api/hub/processes/kill", {
      method: "POST",
      body: JSON.stringify({ pid }),
    }),
  hubContainers: () =>
    req<
      { id: string; name: string; image: string; status: string; ports: string; runtime: string }[]
    >("/api/hub/containers"),
  hubContainerAction: (name: string, action: "start" | "stop" | "restart") =>
    req<{ ok: boolean }>("/api/hub/containers/action", {
      method: "POST",
      body: JSON.stringify({ name, action }),
    }),
  hubContainerLogs: (name: string, tail = 200) =>
    req<string[]>(`/api/hub/containers/logs?name=${encodeURIComponent(name)}&tail=${tail}`),
  hubGit: (path: string) =>
    req<
      | {
          path: string;
          branch: string | null;
          dirty: number;
          remote: string | null;
          lastCommit: string | null;
          isGitHub: boolean;
          log: string[];
        }
      | { error: string }
    >(`/api/hub/git?path=${encodeURIComponent(path)}`),
  hubGitPull: (path: string) =>
    req<{ ok: boolean; out: string }>("/api/hub/git/pull", {
      method: "POST",
      body: JSON.stringify({ path }),
    }),
  hubGitCommit: (path: string, message: string) =>
    req<{ ok: boolean; out: string }>("/api/hub/git/commit", {
      method: "POST",
      body: JSON.stringify({ path, message }),
    }),
  hubGitPush: (path: string) =>
    req<{ ok: boolean; out: string }>("/api/hub/git/push", {
      method: "POST",
      body: JSON.stringify({ path }),
    }),
  hubStats: () =>
    req<{
      cpuPercent: number | null;
      memTotalMb: number;
      memUsedMb: number;
      memPercent: number;
      uptimeSec: number | null;
    }>("/api/hub/stats"),
  hubTasks: () => req<{ name: string; nextRun: string; status: string }[]>("/api/hub/tasks"),
  hubAutostart: () =>
    req<{ name: string; command: string; source: string }[]>("/api/hub/autostart"),
  hubAutostartRemove: (name: string, source: string) =>
    req<{ ok: boolean }>("/api/hub/autostart/remove", {
      method: "POST",
      body: JSON.stringify({ name, source }),
    }),
  hubServices: () =>
    req<{ name: string; displayName: string; status: string; startType: string }[]>(
      "/api/hub/services",
    ),
  hubFs: (path: string) =>
    req<
      | { path: string; entries: { name: string; path: string; kind: string; size: number }[] }
      | { error: string }
    >(`/api/hub/fs?path=${encodeURIComponent(path)}`),
  hubTunnels: () =>
    req<{ name: string; command: string; installed: boolean }[]>("/api/hub/tunnels"),
  hubGithub: () =>
    req<{
      status: { installed: boolean; authed: boolean; user?: string };
      repos: {
        name: string;
        nameWithOwner: string;
        url: string;
        description: string;
        updatedAt: string;
        isPrivate: boolean;
      }[];
    }>("/api/hub/github"),
  hubSecrets: () =>
    req<{ key: string; note: string; updatedAt: number; hasValue: boolean }[]>("/api/hub/secrets"),
  hubSecretSet: (key: string, value: string, note = "") =>
    req<{ ok: boolean }>("/api/hub/secrets", {
      method: "POST",
      body: JSON.stringify({ key, value, note }),
    }),
  hubSecretDelete: (key: string) =>
    req<{ ok: boolean }>(`/api/hub/secrets/${encodeURIComponent(key)}`, { method: "DELETE" }),
  hubSecretsExport: () =>
    req<{ entries: Record<string, { value: string; note: string; updatedAt: number }> }>(
      "/api/hub/secrets/export",
    ),
  hubSecretsImport: (
    entries: Record<string, { value: string; note?: string; updatedAt?: number }>,
  ) =>
    req<{ ok: boolean; count: number }>("/api/hub/secrets/import", {
      method: "POST",
      body: JSON.stringify({ entries }),
    }),
  hubFsRead: (path: string) =>
    req<{
      path: string;
      size: number;
      kind: "text" | "image" | "binary";
      content?: string;
      truncated?: boolean;
      error?: string;
    }>(`/api/hub/fs/read?path=${encodeURIComponent(path)}`),
  hubFsWrite: (path: string, content: string) =>
    req<{ ok: boolean; error?: string }>("/api/hub/fs/write", {
      method: "POST",
      body: JSON.stringify({ path, content }),
    }),
  hubFsMkdir: (path: string) =>
    req<{ ok: boolean; error?: string }>("/api/hub/fs/mkdir", {
      method: "POST",
      body: JSON.stringify({ path }),
    }),
  hubFsDelete: (path: string) =>
    req<{ ok: boolean; error?: string }>("/api/hub/fs/delete", {
      method: "POST",
      body: JSON.stringify({ path }),
    }),
  hubFsReveal: (path: string) =>
    req<{ ok: boolean; error?: string }>("/api/hub/fs/reveal", {
      method: "POST",
      body: JSON.stringify({ path }),
    }),
  hubFlushDns: () =>
    req<{ ok: boolean; out: string }>("/api/hub/network/flushdns", { method: "POST" }),
  hubRestartServer: () => req<{ ok: boolean }>("/api/hub/server/restart", { method: "POST" }),
  hubProgramUninstall: (uninstall: string) =>
    req<{ ok: boolean }>("/api/hub/programs/uninstall", {
      method: "POST",
      body: JSON.stringify({ uninstall }),
    }),
  hubAliases: () => req<{ name: string; port: number; url: string }[]>("/api/hub/aliases"),
  hubAliasAdd: (name: string, port: number) =>
    req<{ ok: boolean; error?: string }>("/api/hub/aliases", {
      method: "POST",
      body: JSON.stringify({ name, port }),
    }),
  hubAliasRemove: (name: string) =>
    req<{ ok: boolean }>(`/api/hub/aliases/${encodeURIComponent(name)}`, { method: "DELETE" }),
  hubContainerStats: () =>
    req<
      {
        name: string;
        cpu: string;
        memUsage: string;
        memPercent: string;
        netIo: string;
        blockIo: string;
      }[]
    >("/api/hub/containers/stats"),
  hubNetwork: () =>
    req<
      {
        name: string;
        description: string;
        status: string;
        linkSpeed: string;
        ipv4: string[];
        gateway: string[];
        dns: string[];
      }[]
    >("/api/hub/network"),
  hubMachine: () =>
    req<{
      cpu: string;
      cores: number;
      threads: number;
      gpu: string[];
      ramGb: number;
      ramModules: number;
      os: string;
      osBuild: string;
      model: string;
    } | null>("/api/hub/machine"),
  hubEnv: (path: string) =>
    req<
      | { file: string; path: string; keys: { key: string; value: string; line: number }[] }[]
      | { error: string }
    >(`/api/hub/env?path=${encodeURIComponent(path)}`),
  hubEnvSet: (path: string, file: string, key: string, value: string) =>
    req<{ ok: boolean; error?: string }>("/api/hub/env/set", {
      method: "POST",
      body: JSON.stringify({ path, file, key, value }),
    }),
  hubEnvDelete: (path: string, file: string, key: string) =>
    req<{ ok: boolean; error?: string }>("/api/hub/env/delete", {
      method: "POST",
      body: JSON.stringify({ path, file, key }),
    }),
  hubAutostartAdd: (name: string, command: string) =>
    req<{ ok: boolean; error?: string }>("/api/hub/autostart/add", {
      method: "POST",
      body: JSON.stringify({ name, command }),
    }),
  hubSecretValue: (key: string) =>
    req<{ value?: string; error?: string }>(`/api/hub/secrets/${encodeURIComponent(key)}/value`),
  hubTunnelsActive: () =>
    req<{ id: string; port: number; url: string | null; startedAt: number }[]>(
      "/api/hub/tunnels/active",
    ),
  hubTunnelExpose: (port: number) =>
    req<{ ok: boolean; id?: string; error?: string }>("/api/hub/tunnels/expose", {
      method: "POST",
      body: JSON.stringify({ port }),
    }),
  hubTunnelStop: (id: string) =>
    req<{ ok: boolean }>("/api/hub/tunnels/stop", { method: "POST", body: JSON.stringify({ id }) }),
  hubDbTables: (path: string) =>
    req<{ name: string; rows: number | null }[] | { error: string }>(
      `/api/hub/db/tables?path=${encodeURIComponent(path)}`,
    ),
  hubDbRows: (path: string, table: string) =>
    req<{ columns: string[]; rows: Record<string, unknown>[] } | { error: string }>(
      `/api/hub/db/rows?path=${encodeURIComponent(path)}&table=${encodeURIComponent(table)}`,
    ),
  hubExec: (command: string, cwd?: string) =>
    req<{ ok: boolean; code: number | null; out: string }>("/api/hub/exec", {
      method: "POST",
      body: JSON.stringify({ command, cwd }),
    }),
  hubSearch: (q: string, path?: string) =>
    req<{ path: string; line: number; text: string }[]>(
      `/api/hub/search?q=${encodeURIComponent(q)}${path ? `&path=${encodeURIComponent(path)}` : ""}`,
    ),
  hubConnections: () =>
    req<{ local: string; remote: string; pid: number | null; process: string }[]>(
      "/api/hub/connections",
    ),
  hubWsl: () =>
    req<{ name: string; state: string; version: number; isDefault: boolean }[]>("/api/hub/wsl"),
  hubImages: () =>
    req<{ repo: string; tag: string; id: string; size: string; created: string }[]>(
      "/api/hub/images",
    ),
  hubImageRemove: (ref: string) =>
    req<{ ok: boolean; out: string }>("/api/hub/images/remove", {
      method: "POST",
      body: JSON.stringify({ ref }),
    }),
  hubImagePrune: () =>
    req<{ ok: boolean; out: string }>("/api/hub/images/prune", { method: "POST", body: "{}" }),
  hubProcessDetail: (pid: number) => req<Record<string, unknown> | null>(`/api/hub/process/${pid}`),
  hubGitFiles: (path: string) =>
    req<{ status: string; file: string }[]>(`/api/hub/git/files?path=${encodeURIComponent(path)}`),
  hubCleanupSuggest: () =>
    req<{ id: string; label: string; path: string; sizeMb: number | null }[]>(
      "/api/hub/cleanup/suggest",
    ),
  hubCleanupRunTarget: (id: string) =>
    req<{ ok: boolean; out: string }>("/api/hub/cleanup/run", {
      method: "POST",
      body: JSON.stringify({ id }),
    }),
  hubHealthPing: (url: string) =>
    req<{ ok: boolean; ms: number | null }>("/api/hub/health/ping", {
      method: "POST",
      body: JSON.stringify({ url }),
    }),
  hubBackup: () => fetch("/api/hub/backup", { credentials: "same-origin" }),
  hubRestore: (data: string) =>
    req<{ ok?: boolean; error?: string }>("/api/hub/restore", {
      method: "POST",
      body: JSON.stringify({ data }),
    }),
  hubRestorePath: (path: string) =>
    req<{ ok?: boolean; error?: string }>("/api/hub/restore", {
      method: "POST",
      body: JSON.stringify({ path }),
    }),
  hubNotifications: () =>
    req<
      { id: number; kind: string; title: string; body: string | null; read: number; ts: number }[]
    >("/api/hub/notifications"),
  hubNotificationsRead: (ids?: number[]) =>
    req<{ ok: boolean }>("/api/hub/notifications/read", {
      method: "POST",
      body: JSON.stringify({ ids }),
    }),
  hubJobs: () =>
    req<
      {
        id: string;
        name: string;
        command: string;
        everyMin: number;
        enabled: number;
        lastRunAt: number | null;
        lastStatus: string | null;
      }[]
    >("/api/hub/jobs"),
  hubJobCreate: (name: string, command: string, everyMin: number) =>
    req<{ id: string }>("/api/hub/jobs", {
      method: "POST",
      body: JSON.stringify({ name, command, everyMin }),
    }),
  hubJobUpdate: (id: string, patch: Record<string, unknown>) =>
    req<{ ok?: boolean; error?: string }>(`/api/hub/jobs/${id}`, {
      method: "POST",
      body: JSON.stringify(patch),
    }),
  hubJobRun: (id: string) =>
    req<{ ok: boolean }>(`/api/hub/jobs/${id}/run`, { method: "POST", body: "{}" }),
  hubJobDelete: (id: string) => req<{ ok: boolean }>(`/api/hub/jobs/${id}`, { method: "DELETE" }),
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

export type ChatEvent =
  | { type: "ready" }
  | { type: "agent"; command: string }
  | { type: "line"; line: string }
  | { type: "error"; line: string }
  | { type: "done"; code: number | null };

/** Stream a chat-agent run (SSE) — yields ready/agent/line/done events. */
export async function* streamChat(
  prompt: string,
  command: string | undefined,
  signal?: AbortSignal,
) {
  const res = await fetch("/api/hub/chat", {
    method: "POST",
    credentials: "same-origin",
    signal,
    headers: { "content-type": "application/json", accept: "text/event-stream" },
    body: JSON.stringify({ prompt, command }),
  });
  if (!res.ok || !res.body) throw new Error(`chat failed: HTTP ${res.status}`);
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
          yield JSON.parse(line.slice(6)) as ChatEvent;
        } catch {
          /* skip malformed */
        }
      }
    }
  }
}
