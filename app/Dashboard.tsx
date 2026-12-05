import { resource, Scroll, Text, View } from "nsh";
import { api, type ActivityItem, type DeployedApp } from "./api";
import { go } from "./nav";
import { Badge, Btn, Card, Empty, timeAgo } from "./components";

const KIND_LABEL: Record<string, string> = {
  catalog: "catalog",
  local: "local",
  git: "git",
  image: "image",
};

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
  const kind = props.app.kind ?? "catalog";
  return (
    <Card onPress={() => go({ name: "app", slug: props.app.id })} class="flex-1 min-w-[240px]">
      <View class="flex-row items-center justify-between">
        <Text class="text-base font-semibold text-zinc-100 flex-1">{props.app.name}</Text>
        <Badge status={props.app.status} />
      </View>
      <Text class="text-xs text-zinc-500 mt-1.5">
        {kind !== "catalog" ? `${KIND_LABEL[kind] ?? kind} · ` : ""}
        {props.app.domain ?? `localhost:${props.app.port}`}
      </Text>
      <If when={kind !== "catalog" && !!props.app.source}>
        <Text class="text-xs text-zinc-600 font-mono mt-1">{props.app.source}</Text>
      </If>
    </Card>
  );
}

export function Dashboard() {
  const apps = resource(() => api.apps());
  const activity = resource(() => api.activity(15));

  const counts = () => {
    const list = apps() ?? [];
    return {
      total: list.length,
      running: list.filter((a) => a.status === "running").length,
      stopped: list.filter((a) => a.status === "stopped").length,
      failed: list.filter((a) => a.status === "failed" || a.status === "deploying").length,
    };
  };

  return (
    <Scroll class="flex-1 bg-zinc-950">
      <View class="p-5 gap-5" style={{ paddingTop: 24 }}>
        <View class="flex-row items-center justify-between">
          <View>
            <Text class="text-2xl font-bold text-zinc-50">Dashboard</Text>
            <Text class="text-sm text-zinc-500">
              Your self-hosted apps — catalog, local projects, git repos, images.
            </Text>
          </View>
          <View class="flex-row gap-2">
            <Btn label="Catalog" small onPress={() => go({ name: "catalog" })} />
            <Btn label="+ Deploy" kind="primary" small onPress={() => go({ name: "deploy" })} />
          </View>
        </View>

        <If when={(apps() ?? []).length > 0}>
          <View class="flex-row gap-3 flex-wrap">
            <Stat label="total" value={counts().total} color="#e4e4e7" />
            <Stat label="running" value={counts().running} color="#34d399" />
            <Stat label="stopped" value={counts().stopped} color="#a1a1aa" />
            <Stat label="failed/deploying" value={counts().failed} color="#f87171" />
          </View>
        </If>

        <If
          when={(apps() ?? []).length > 0}
          else={
            <Empty
              title="No apps deployed yet."
              hint="Deploy from the catalog, a local project, a git repo, or any image."
            />
          }
        >
          <View class="flex-row flex-wrap gap-3">
            <Each of={apps() ?? []}>{(app) => <AppCard app={app()} />}</Each>
          </View>
        </If>

        <Text class="text-lg font-semibold text-zinc-200 mt-2">Recent activity</Text>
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
      </View>
    </Scroll>
  );
}
