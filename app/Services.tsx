import { resource, signal } from "nsh";
import { Scroll, Text, View } from "nsh";
import { api } from "./api";
import { Badge, Btn, Card, Empty, PageHeader } from "./components";
import { Input } from "nsh/base";
import { inputStyle } from "./components";

export function Services() {
  const q = signal("");
  const list = resource(() => api.hubServices());

  const filtered = () => {
    const n = q().toLowerCase();
    const all = list() ?? [];
    return n
      ? all.filter(
          (s) => s.name.toLowerCase().includes(n) || s.displayName.toLowerCase().includes(n),
        )
      : all;
  };

  const running = () => (list() ?? []).filter((s) => s.status === "Running").length;
  const stopped = () => (list() ?? []).filter((s) => s.status === "Stopped").length;

  return (
    <Scroll class="flex-1 bg-zinc-950">
      <View class="p-5 gap-4" style={{ paddingTop: 24 }}>
        <PageHeader
          title="Services"
          subtitle={`${list()?.length ?? 0} services · ${running()} running · ${stopped()} stopped`}
        />
        <Input
          value={q()}
          onChange={({ value }) => q.set(value)}
          placeholder="filter services…"
          style={inputStyle}
        />
        <If when={list() && filtered().length === 0}>
          <Empty title="No services match" />
        </If>
        <View class="rounded-xl border border-zinc-800 overflow-hidden">
          <View class="flex-row bg-zinc-900 px-4 py-2 border-b border-zinc-800">
            <Text class="flex-1 text-xs font-semibold text-zinc-500">NAME</Text>
            <Text class="flex-1 text-xs font-semibold text-zinc-500">DISPLAY NAME</Text>
            <Text class="w-28 text-xs font-semibold text-zinc-500">STATUS</Text>
            <Text class="w-24 text-xs font-semibold text-zinc-500">START</Text>
          </View>
          <Each of={filtered()}>
            {(s) => (
              <View class="flex-row px-4 py-1.5 border-b border-zinc-800/50 items-center">
                <Text class="flex-1 text-sm text-zinc-300 font-mono">{s().name}</Text>
                <Text class="flex-1 text-sm text-zinc-400">{s().displayName}</Text>
                <View class="w-28">
                  <Badge status={s().status === "Running" ? "running" : "stopped"} />
                </View>
                <Text class="w-24 text-xs text-zinc-500">{s().startType}</Text>
              </View>
            )}
          </Each>
        </View>
        <Text class="text-xs text-zinc-600">
          Service control (start/stop) requires elevation — view only from this app.
        </Text>
      </View>
    </Scroll>
  );
}
