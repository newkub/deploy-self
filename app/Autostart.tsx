import { resource, signal } from "nsh";
import { Scroll, Text, View } from "nsh";
import { api } from "./api";
import { Btn, Card, Empty, PageHeader } from "./components";
import { Input } from "nsh/base";
import { inputStyle } from "./components";

export function Autostart() {
  const q = signal("");
  const list = resource(() => api.hubAutostart());
  const busy = signal("");

  const filtered = () => {
    const n = q().toLowerCase();
    const all = list() ?? [];
    return n ? all.filter((a) => a.name.toLowerCase().includes(n) || a.command.toLowerCase().includes(n)) : all;
  };

  const remove = async (name: string, source: string) => {
    busy.set(name);
    try {
      await api.hubAutostartRemove(name, source);
      list.refetch();
    } catch {
      /* ignore */
    } finally {
      busy.set("");
    }
  };

  return (
    <Scroll class="flex-1 bg-zinc-950">
      <View class="p-5 gap-4" style={{ paddingTop: 24 }}>
        <PageHeader
          title="Autostart"
          subtitle={`${list()?.length ?? 0} startup entries (registry Run keys + startup folder)`}
        >
          <Btn label="Refresh" small onPress={() => list.refetch()} />
        </PageHeader>
        <Input value={q()} onChange={({ value }) => q.set(value)} placeholder="filter…" style={inputStyle} />
        <If when={list() && filtered().length === 0}>
          <Empty title="Nothing in autostart" />
        </If>
        <View class="gap-2">
          <Each of={filtered()}>
            {(a) => (
              <Card>
                <View class="flex-row items-center gap-3">
                  <View class="w-2 h-2 rounded-full bg-amber-400" />
                  <View class="flex-1">
                    <Text class="text-sm font-medium text-zinc-200">{a().name}</Text>
                    <Text class="text-xs text-zinc-500 mt-0.5">{a().command}</Text>
                    <Text class="text-xs text-zinc-600 mt-0.5">{a().source}</Text>
                  </View>
                  <If when={a().source.startsWith("registry:")}>
                    <Btn
                      label={busy() === a().name ? "…" : "Disable"}
                      small
                      disabled={busy() === a().name}
                      onPress={() => void remove(a().name, a().source)}
                    />
                  </If>
                </View>
              </Card>
            )}
          </Each>
        </View>
        <Text class="text-xs text-zinc-600">Only HKCU registry entries can be removed here. HKLM / startup folder need admin or manual removal.</Text>
      </View>
    </Scroll>
  );
}
