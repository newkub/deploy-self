import { effect, resource, signal, Scroll, Text, View } from "nsh";
import { api, type ActivityItem, type DeployedApp } from "./api";
import { go } from "./nav";
import { Badge, Btn, Card, Empty, KindChip, PageHeader, StatusDot, timeAgo } from "./components";
import { sectionVisible } from "./sections";
import { loadPins, pins } from "./pins";

function Stat(props: { label: string; value: number; color: string }) {
  return (
    <Card class="flex-1 min-w-[100px] items-center py-3">
      <Text class="text-2xl font-bold" style={{ color: props.color }}>
        {props.value}
      </Text>
      <Text class="text-xs text-zinc-500 mt-0.5">{props.label}</Text>
    </Card>
  );
}

function AppCard(props: { app: DeployedApp }) {
  const app = props.app;
  return (
    <Card onPress={() => go({ name: "app", slug: app.id })} class="flex-1 min-w-[240px]">
      <View class="flex-row items-center gap-2">
        <StatusDot status={app.status} />
        <Text class="text-base font-semibold text-zinc-100 flex-1">{app.name}</Text>
        <If when={pins().includes(app.id)}>
          <Text class="text-amber-400">★</Text>
        </If>
        <KindChip kind={app.kind} />
        <Badge status={app.status} />
      </View>
      <Text class="text-xs text-zinc-500 mt-2">
        {app.status === "running"
          ? (app.prettyUrl ?? app.domain ?? `localhost:${app.port}`)
          : `localhost:${app.port}`}
      </Text>
      <If when={!!app.source}>
        <Text class="text-xs text-zinc-600 font-mono mt-1">
          {app.source!.length > 64 ? `${app.source!.slice(0, 61)}…` : app.source}
        </Text>
      </If>
    </Card>
  );
}

export function Dashboard() {
  const apps = resource(() => api.apps());
  void loadPins();
  const activity = resource(() => api.activity(15));
  const stats = resource(() => api.hubStats());
  const procs = resource(() => api.hubProcesses());
  const containers = resource(() => api.hubContainers());
  const ports = resource(() => api.hubPorts());

  // keep statuses fresh while the dashboard is open
  effect(() => {
    const t = setInterval(() => {
      apps.refetch();
      activity.refetch();
      stats.refetch();
      procs.refetch();
      containers.refetch();
      ports.refetch();
    }, 15000);
    return () => clearInterval(t);
  });

  const sortedApps = () => {
    const list = apps() ?? [];
    const p = pins();
    return [...list.filter((a) => p.includes(a.id)), ...list.filter((a) => !p.includes(a.id))];
  };

  const counts = () => {
    const list = apps() ?? [];
    return {
      total: list.length,
      running: list.filter((a) => a.status === "running").length,
      stopped: list.filter((a) => a.status === "stopped").length,
      attention: list.filter((a) => a.status === "failed" || a.status === "deploying").length,
    };
  };

  const bulk = signal("");
  const bulkAction = async (action: "stop" | "start" | "restart") => {
    const list = apps() ?? [];
    const targets =
      action === "stop"
        ? list.filter((a) => a.status === "running")
        : action === "start"
          ? list.filter((a) => a.status !== "running" && a.status !== "deploying")
          : list.filter((a) => a.status === "running" || a.status === "failed");
    if (targets.length === 0) return;
    bulk.set(action);
    for (const a of targets) {
      try {
        if (action === "stop") await api.stop(a.id);
        else await api.restart(a.id);
      } catch {
        /* keep going */
      }
    }
    bulk.set("");
    apps.refetch();
  };

  return (
    <Scroll class="flex-1 bg-zinc-950">
      <View class="p-5 gap-5" style={{ paddingTop: 24 }}>
        <PageHeader
          title="Dashboard"
          subtitle="Your self-hosted apps — marketplace containers, local projects, git repos, images."
        >
          <Btn label="Marketplace" small onPress={() => go({ name: "marketplace" })} />
          <Btn label="Projects" kind="primary" small onPress={() => go({ name: "projects" })} />
        </PageHeader>

        <If when={sectionVisible("dashboard", "stats") && (apps() ?? []).length > 0}>
          <View class="flex-row gap-3 flex-wrap">
            <Stat label="total" value={counts().total} color="#e4e4e7" />
            <Stat label="running" value={counts().running} color="#34d399" />
            <Stat label="stopped" value={counts().stopped} color="#a1a1aa" />
            <Stat label="failed/deploying" value={counts().attention} color="#f87171" />
          </View>
        </If>

        {/* bulk actions */}
        <If when={sectionVisible("dashboard", "bulk") && (apps() ?? []).length > 1}>
          <View class="flex-row gap-2 items-center">
            <Text class="text-xs text-zinc-500">Bulk:</Text>
            <Btn
              label="Stop all"
              small
              disabled={bulk() !== ""}
              onPress={() => void bulkAction("stop")}
            />
            <Btn
              label="Start all"
              small
              kind="primary"
              disabled={bulk() !== ""}
              onPress={() => void bulkAction("start")}
            />
            <Btn
              label="Restart all"
              small
              disabled={bulk() !== ""}
              onPress={() => void bulkAction("restart")}
            />
            <If when={bulk()}>
              <Text class="text-xs text-zinc-500">{bulk()}…</Text>
            </If>
          </View>
        </If>

        {/* machine glance widgets */}
        <If when={sectionVisible("dashboard", "widgets")}>
          <View class="flex-row gap-3 flex-wrap">
            <Card class="flex-1 min-w-[130px]" onPress={() => go({ name: "monitor" })}>
              <View class="gap-1">
                <Text class="text-xs text-zinc-500">CPU / RAM</Text>
                <Text class="text-lg font-bold text-zinc-100 mt-1">
                  {stats()?.cpuPercent != null ? `${stats()!.cpuPercent}%` : "—"} ·{" "}
                  {stats()?.memPercent ?? "—"}%
                </Text>
                <View class="h-1.5 rounded-full bg-zinc-800 mt-2 overflow-hidden">
                  <View
                    style={{
                      width: `${Math.min(stats()?.memPercent ?? 0, 100)}%`,
                      height: "100%",
                      backgroundColor: "#a78bfa",
                    }}
                  />
                </View>
              </View>
            </Card>
            <Card class="flex-1 min-w-[110px]" onPress={() => go({ name: "processes" })}>
              <View class="gap-1">
                <Text class="text-xs text-zinc-500">Processes</Text>
                <Text class="text-lg font-bold text-zinc-100 mt-1">{procs()?.length ?? "—"}</Text>
              </View>
            </Card>
            <Card class="flex-1 min-w-[110px]" onPress={() => go({ name: "containers" })}>
              <View class="gap-1">
                <Text class="text-xs text-zinc-500">Containers</Text>
                <Text class="text-lg font-bold text-zinc-100 mt-1">
                  {(containers() ?? []).filter((c) => /up|running/i.test(c.status)).length}
                  <Text class="text-sm text-zinc-500"> / {(containers() ?? []).length}</Text>
                </Text>
              </View>
            </Card>
            <Card class="flex-1 min-w-[110px]" onPress={() => go({ name: "netops" })}>
              <View class="gap-1">
                <Text class="text-xs text-zinc-500">Listening ports</Text>
                <Text class="text-lg font-bold text-zinc-100 mt-1">{ports()?.length ?? "—"}</Text>
              </View>
            </Card>
          </View>
        </If>

        <If
          when={(apps() ?? []).length > 0}
          else={
            <Card>
              <Empty
                title="No apps deployed yet."
                hint="Deploy from the marketplace, a local project, a git repo, or any image."
              />
              <View class="items-center">
                <Btn
                  label="Browse marketplace"
                  kind="primary"
                  small
                  onPress={() => go({ name: "marketplace" })}
                />
              </View>
            </Card>
          }
        >
          <View class="flex-row flex-wrap gap-3">
            <Each of={sortedApps()}>{(app) => <AppCard app={app()} />}</Each>
          </View>
        </If>

        <If when={sectionVisible("dashboard", "activity")}>
          <View class="flex-row items-center justify-between mt-2">
            <Text class="text-lg font-semibold text-zinc-200">Recent activity</Text>
            <Btn
              label="Refresh"
              small
              onPress={() => {
                apps.refetch();
                activity.refetch();
              }}
            />
          </View>
          <Card>
            <If
              when={(activity() ?? []).length > 0}
              else={<Text class="text-sm text-zinc-500">Nothing yet — deploy your first app.</Text>}
            >
              <View class="gap-2">
                <Each of={activity() ?? []}>
                  {(d: () => ActivityItem) => (
                    <View
                      class="flex-row items-center gap-2 py-1"
                      onPress={() => go({ name: "app", slug: d().appId })}
                      role="button"
                    >
                      <Text class="flex-1 text-sm text-zinc-300">
                        {d().appName} <Text class="text-zinc-500">· {d().task}</Text>
                      </Text>
                      <Badge status={d().status} />
                      <Text class="text-xs text-zinc-600 w-16 text-right">
                        {timeAgo(d().startedAt)}
                      </Text>
                    </View>
                  )}
                </Each>
              </View>
            </If>
          </Card>
        </If>
      </View>
    </Scroll>
  );
}
