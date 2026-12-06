import { resource, signal } from "nsh";
import { Scroll, Text, View } from "nsh";
import { openUrl } from "nsh";
import { Input } from "nsh/base";
import { api } from "./api";
import { Badge, Btn, Card, Empty, inputStyle, PageHeader } from "./components";

function ImagesSection() {
  const images = resource(() => api.hubImages());
  const busy = signal("");
  const confirmPrune = signal(false);

  const prune = async () => {
    if (!confirmPrune()) {
      confirmPrune.set(true);
      setTimeout(() => confirmPrune.set(false), 3000);
      return;
    }
    busy.set("prune");
    await api.hubImagePrune().catch(() => null);
    busy.set("");
    images.refetch();
  };

  const remove = async (ref: string) => {
    busy.set(ref);
    await api.hubImageRemove(ref).catch(() => null);
    busy.set("");
    images.refetch();
  };

  return (
    <Card>
      <View class="gap-2">
        <View class="flex-row items-center justify-between">
          <Text class="text-sm font-semibold text-zinc-300">Images</Text>
          <Btn
            label={confirmPrune() ? "Sure?" : "Prune dangling"}
            small
            disabled={busy() !== ""}
            onPress={() => void prune()}
          />
        </View>
        <Each of={images() ?? []}>
          {(i) => (
            <View class="flex-row items-center gap-3 py-1 border-b border-zinc-800/40">
              <View class="flex-1">
                <Text class="text-xs font-mono text-zinc-300">
                  {i().repo}:{i().tag}
                </Text>
                <Text class="text-xs text-zinc-500">
                  {i().id} · {i().size} · {i().created}
                </Text>
              </View>
              <Btn
                label={busy() === `${i().repo}:${i().tag}` ? "…" : "Rm"}
                small
                disabled={busy() !== ""}
                onPress={() => void remove(`${i().repo}:${i().tag}`)}
              />
            </View>
          )}
        </Each>
        <If when={(images() ?? []).length === 0}>
          <Text class="text-xs text-zinc-600">no images (or no container runtime)</Text>
        </If>
      </View>
    </Card>
  );
}

export function Containers() {
  const list = resource(() => api.hubContainers());
  const stats = resource(() => api.hubContainerStats());
  const logsFor = signal<string | null>(null);
  const logs = signal<string[]>([]);
  const busy = signal("");
  const q = signal("");
  const auto = signal(false);

  const filtered = () => {
    const all = list() ?? [];
    const n = q().toLowerCase();
    return n
      ? all.filter((c) => c.name.toLowerCase().includes(n) || c.image.toLowerCase().includes(n))
      : all;
  };

  try {
    setInterval(() => {
      if (auto()) {
        list.refetch();
        stats.refetch();
      }
    }, 5000);
  } catch {
    /* non-web */
  }

  const statFor = (name: string) =>
    (stats() ?? []).find(
      (s) => s.name === name || name.startsWith(s.name) || s.name.startsWith(name),
    );

  const running = () => (list() ?? []).filter((c) => /up|running/i.test(c.status)).length;

  const act = async (name: string, action: "start" | "stop" | "restart") => {
    busy.set(`${name}:${action}`);
    try {
      await api.hubContainerAction(name, action);
      list.refetch();
    } catch {
      /* ignore */
    } finally {
      busy.set("");
    }
  };

  const showLogs = async (name: string) => {
    if (logsFor() === name) {
      logsFor.set(null);
      return;
    }
    logsFor.set(name);
    logs.set(await api.hubContainerLogs(name).catch(() => []));
  };

  return (
    <Scroll class="flex-1 bg-zinc-950">
      <View class="p-5 gap-4" style={{ paddingTop: 24 }}>
        <PageHeader
          title="Containers"
          subtitle={`${list()?.length ?? 0} containers · ${running()} running (${list()?.[0]?.runtime ?? "docker/podman"})`}
        >
          <Btn
            label="Refresh"
            small
            onPress={() => {
              list.refetch();
              stats.refetch();
            }}
          />
          <Btn
            label={auto() ? "Auto: on" : "Auto"}
            small
            kind={auto() ? "primary" : undefined}
            onPress={() => auto.set(!auto())}
          />
        </PageHeader>

        <Input
          value={q()}
          onChange={({ value }) => q.set(value)}
          placeholder="filter containers…"
          style={inputStyle}
        />

        <If when={list() && filtered().length === 0}>
          <Empty
            title="No containers"
            hint="podman/docker ps -a returned nothing — or no runtime is running."
          />
        </If>

        <View class="gap-2">
          <Each of={filtered()}>
            {(c) => {
              const isUp = () => /up|running/i.test(c().status);
              const portMatch = c().ports.match(/:(\d+)->/);
              return (
                <Card>
                  <View class="gap-2">
                    <View class="flex-row items-center gap-3">
                      <View
                        class={`w-2.5 h-2.5 rounded-full ${isUp() ? "bg-emerald-400" : "bg-zinc-600"}`}
                      />
                      <View class="flex-1">
                        <View class="flex-row items-center gap-2">
                          <Text class="text-sm font-semibold text-zinc-100">{c().name}</Text>
                          <Badge status={isUp() ? "running" : "stopped"} />
                        </View>
                        <Text class="text-xs text-zinc-500 mt-0.5">
                          {c().image} · {c().id}
                          <If when={c().ports}>
                            <Text class="text-zinc-600"> · {c().ports}</Text>
                          </If>
                          <If when={statFor(c().name)}>
                            <Text class="text-zinc-600">
                              {" "}
                              · CPU {statFor(c().name)!.cpu} · MEM {statFor(c().name)!.memUsage}
                            </Text>
                          </If>
                        </Text>
                      </View>
                      <View class="flex-row gap-1.5">
                        <If when={portMatch}>
                          <Btn
                            label="Open ↗"
                            small
                            onPress={() => void openUrl(`http://localhost:${portMatch![1]}`)}
                          />
                        </If>
                        <If when={isUp()}>
                          <Btn
                            label="Stop"
                            small
                            disabled={!!busy()}
                            onPress={() => void act(c().name, "stop")}
                          />
                        </If>
                        <If when={!isUp()}>
                          <Btn
                            label="Start"
                            small
                            kind="primary"
                            disabled={!!busy()}
                            onPress={() => void act(c().name, "start")}
                          />
                        </If>
                        <Btn
                          label="↻"
                          small
                          disabled={!!busy()}
                          onPress={() => void act(c().name, "restart")}
                        />
                        <Btn label="Logs" small onPress={() => void showLogs(c().name)} />
                      </View>
                    </View>
                    <If when={logsFor() === c().name}>
                      <View class="mt-3 rounded-lg bg-zinc-950 border border-zinc-800 p-3 max-h-64">
                        <Scroll style={{ maxHeight: 256 }}>
                          <Each of={logs()} key="index">
                            {(l) => <Text class="text-xs font-mono text-zinc-400">{l()}</Text>}
                          </Each>
                        </Scroll>
                      </View>
                    </If>
                  </View>
                </Card>
              );
            }}
          </Each>
        </View>
        <ImagesSection />
      </View>
    </Scroll>
  );
}
