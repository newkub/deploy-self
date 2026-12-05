import { resource, Scroll, Text, View } from "nsh";
import { api, type ActivityItem, type DeployedApp } from "./api";
import { go } from "./nav";
import { Badge, Btn, Card, Empty, timeAgo } from "./components";

function AppCard(props: { app: DeployedApp }) {
  return (
    <Card onPress={() => go({ name: "app", slug: props.app.id })} class="flex-1 min-w-[220px]">
      <View class="flex-row items-center justify-between">
        <Text class="text-base font-semibold text-zinc-100">{props.app.name}</Text>
        <Badge status={props.app.status} />
      </View>
      <Text class="text-xs text-zinc-500 mt-1">
        {props.app.catalogId} · {props.app.domain ?? `localhost:${props.app.port}`}
      </Text>
    </Card>
  );
}

export function Dashboard() {
  const apps = resource(() => api.apps());
  const activity = resource(() => api.activity(15));

  return (
    <Scroll class="flex-1 bg-zinc-950">
      <View class="p-5 gap-5" style={{ paddingTop: 24 }}>
        <View class="flex-row items-center justify-between">
          <View>
            <Text class="text-2xl font-bold text-zinc-50">Dashboard</Text>
            <Text class="text-sm text-zinc-500">Your self-hosted apps, deployed via mise tasks.</Text>
          </View>
          <Btn label="+ Deploy" kind="primary" small onPress={() => go({ name: "catalog" })} />
        </View>

        <If when={(apps() ?? []).length > 0} else={<Empty title="No apps deployed yet." hint="Browse the catalog to deploy your first app." />}>
          <View class="flex-row flex-wrap gap-3">
            <Each of={apps() ?? []}>{(app) => <AppCard app={app()} />}</Each>
          </View>
        </If>

        <Text class="text-lg font-semibold text-zinc-200 mt-2">Recent activity</Text>
        <Card>
          <If when={(activity() ?? []).length > 0} else={<Text class="text-sm text-zinc-500">Nothing yet — deploy your first app.</Text>}>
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
                    <Text class="text-xs text-zinc-600 w-16 text-right">{timeAgo(d().startedAt)}</Text>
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
