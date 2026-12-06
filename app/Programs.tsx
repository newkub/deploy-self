import { resource, signal } from "nsh";
import { Scroll, Text, View } from "nsh";
import { Input } from "nsh/base";
import { api } from "./api";
import { Empty, inputStyle, PageHeader } from "./components";

export function Programs() {
  const q = signal("");
  const programs = resource(() => api.hubPrograms());

  const filtered = () => {
    const list = programs() ?? [];
    const needle = q().toLowerCase();
    if (!needle) return list;
    return list.filter(
      (p) =>
        p.name.toLowerCase().includes(needle) ||
        p.version.toLowerCase().includes(needle) ||
        p.publisher.toLowerCase().includes(needle),
    );
  };

  return (
    <Scroll class="flex-1 bg-zinc-950">
      <View class="p-5 gap-4" style={{ paddingTop: 24 }}>
        <PageHeader title="Programs" subtitle="Installed programs (Windows uninstall registry)." />
        <Input
          value={q()}
          onChange={({ value }) => q.set(value)}
          placeholder="search programs…"
          style={inputStyle}
        />
        <If when={programs() && filtered().length === 0}>
          <Empty title="No programs found" />
        </If>
        <View class="rounded-xl border border-zinc-800 overflow-hidden">
          <View class="flex-row bg-zinc-900 px-4 py-2 border-b border-zinc-800">
            <Text class="flex-2 text-xs font-semibold text-zinc-500">NAME</Text>
            <Text class="flex-1 text-xs font-semibold text-zinc-500">VERSION</Text>
            <Text class="flex-2 text-xs font-semibold text-zinc-500">PUBLISHER</Text>
          </View>
          <Each of={filtered()}>
            {(p) => (
              <View class="flex-row px-4 py-2 border-b border-zinc-800/50 items-center">
                <Text class="flex-2 text-sm text-zinc-200">{p().name}</Text>
                <Text class="flex-1 text-sm text-zinc-400 font-mono">{p().version}</Text>
                <Text class="flex-2 text-xs text-zinc-500">{p().publisher}</Text>
              </View>
            )}
          </Each>
        </View>
        <Text class="text-xs text-zinc-600">{filtered().length} programs</Text>
      </View>
    </Scroll>
  );
}
