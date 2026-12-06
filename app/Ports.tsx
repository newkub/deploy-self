import { resource, signal } from "nsh";
import { Scroll, Text, View } from "nsh";
import { Input } from "nsh/base";
import { api } from "./api";
import { Empty, inputStyle, PageHeader } from "./components";

export function Ports() {
  const q = signal("");
  const ports = resource(() => api.hubPorts());

  const filtered = () => {
    const list = ports() ?? [];
    const needle = q().toLowerCase();
    if (!needle) return list;
    return list.filter(
      (p) =>
        String(p.port).includes(needle) ||
        p.process.toLowerCase().includes(needle) ||
        p.address.includes(needle),
    );
  };

  return (
    <Scroll class="flex-1 bg-zinc-950">
      <View class="p-5 gap-4" style={{ paddingTop: 24 }}>
        <PageHeader title="Ports" subtitle="Listening TCP ports on this machine (netstat)." />
        <Input
          value={q()}
          onChange={({ value }) => q.set(value)}
          placeholder="filter by port, process, address…"
          style={inputStyle}
        />
        <If when={ports() && filtered().length === 0}>
          <Empty title="No listening ports" />
        </If>
        <View class="rounded-xl border border-zinc-800 overflow-hidden">
          <View class="flex-row bg-zinc-900 px-4 py-2 border-b border-zinc-800">
            <Text class="flex-1 text-xs font-semibold text-zinc-500">PORT</Text>
            <Text class="flex-1 text-xs font-semibold text-zinc-500">PROCESS</Text>
            <Text class="flex-1 text-xs font-semibold text-zinc-500">PID</Text>
            <Text class="flex-2 text-xs font-semibold text-zinc-500">ADDRESS</Text>
          </View>
          <Each of={filtered()}>
            {(p) => (
              <View class="flex-row px-4 py-2 border-b border-zinc-800/50 items-center">
                <Text class="flex-1 text-sm text-sky-300 font-mono">{p().port}</Text>
                <Text class="flex-1 text-sm text-zinc-200">{p().process}</Text>
                <Text class="flex-1 text-sm text-zinc-500 font-mono">{p().pid}</Text>
                <Text class="flex-2 text-xs text-zinc-500 font-mono">{p().address}</Text>
              </View>
            )}
          </Each>
        </View>
        <Text class="text-xs text-zinc-600">{filtered().length} listening ports</Text>
      </View>
    </Scroll>
  );
}
