import { resource, signal } from "nsh";
import { Scroll, Text, View } from "nsh";
import { api } from "./api";
import { Badge, Card, Empty, PageHeader } from "./components";

function fmtSize(bytes: number) {
  if (bytes <= 0) return "—";
  const units = ["B", "KB", "MB", "GB", "TB"];
  let v = bytes;
  let i = 0;
  while (v >= 1024 && i < units.length - 1) {
    v /= 1024;
    i++;
  }
  return `${v.toFixed(i === 0 ? 0 : 1)} ${units[i]}`;
}

export function Datastores() {
  const data = resource(() => api.hubDatastores());
  const tab = signal<"services" | "files">("services");

  const services = () => data()?.services ?? [];
  const files = () => data()?.files ?? [];

  return (
    <Scroll class="flex-1 bg-zinc-950">
      <View class="p-5 gap-4" style={{ paddingTop: 24 }}>
        <PageHeader title="Data stores" subtitle="Databases and data directories found on this machine." />

        <View class="flex-row gap-2">
          <View
            onPress={() => tab.set("services")}
            role="button"
            class={`px-3 py-1.5 rounded-full ${tab() === "services" ? "bg-sky-600" : "bg-zinc-900 border border-zinc-800"}`}
          >
            <Text class={`text-xs ${tab() === "services" ? "text-white" : "text-zinc-400"}`}>
              Services · {services().length}
            </Text>
          </View>
          <View
            onPress={() => tab.set("files")}
            role="button"
            class={`px-3 py-1.5 rounded-full ${tab() === "files" ? "bg-sky-600" : "bg-zinc-900 border border-zinc-800"}`}
          >
            <Text class={`text-xs ${tab() === "files" ? "text-white" : "text-zinc-400"}`}>
              Data files · {files().length}
            </Text>
          </View>
        </View>

        <If when={tab() === "services"}>
          <If when={services().length === 0}>
            <Empty title="No data services detected" hint="postgres/mysql/mongo/redis listeners and containers will show up here." />
          </If>
          <View class="gap-2">
            <Each of={services()}>
              {(s) => (
                <Card>
                  <View class="flex-row items-center gap-3">
                    <View class="w-9 h-9 rounded-lg bg-zinc-800 items-center justify-center">
                      <Text class="text-zinc-400">⛁</Text>
                    </View>
                    <View class="flex-1">
                      <Text class="text-sm font-semibold text-zinc-100">{s().name}</Text>
                      <Text class="text-xs text-zinc-500">{s().kind} · :{s().port}</Text>
                    </View>
                    <Badge status={s().running ? "running" : "stopped"} />
                  </View>
                </Card>
              )}
            </Each>
          </View>
        </If>

        <If when={tab() === "files"}>
          <If when={files().length === 0}>
            <Empty title="No data files found" hint="sqlite/db files under common app-data locations." />
          </If>
          <View class="gap-2">
            <Each of={files()}>
              {(f) => (
                <Card>
                  <View class="flex-row items-center gap-3">
                    <View class="flex-1">
                      <Text class="text-sm text-zinc-200 font-mono">{f().path}</Text>
                    </View>
                    <Text class="text-xs text-zinc-500 font-mono">{fmtSize(f().size)}</Text>
                  </View>
                </Card>
              )}
            </Each>
          </View>
        </If>
      </View>
    </Scroll>
  );
}
