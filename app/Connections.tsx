import { resource, signal } from "nsh";
import { Scroll, Text, View } from "nsh";
import { api } from "./api";
import { Card, Empty, PageHeader } from "./components";
import { Input } from "nsh/base";
import { inputStyle } from "./components";

export function Connections() {
  const conns = resource(() => api.hubConnections());
  const q = signal("");
  const rows = () => {
    const list = conns() ?? [];
    const n = q().toLowerCase();
    return n
      ? list.filter(
          (c) =>
            c.local.toLowerCase().includes(n) ||
            c.remote.toLowerCase().includes(n) ||
            (c.process ?? "").toLowerCase().includes(n),
        )
      : list;
  };

  return (
    <Scroll class="flex-1">
      <View class="p-5 gap-3" style={{ paddingTop: 8 }}>
        <View class="flex-row gap-2 items-center">
          <View class="flex-1">
            <Input
              value={q()}
              onChange={({ value }) => q.set(value)}
              placeholder="filter local/remote/process…"
              style={inputStyle}
            />
          </View>
          <Text class="text-xs text-zinc-500">{rows().length} established</Text>
        </View>
        <If when={conns() && rows().length === 0}>
          <Empty title="No connections" hint="Established TCP connections appear here." />
        </If>
        <View class="gap-1">
          <Each of={rows().slice(0, 200)}>
            {(c) => (
              <Card>
                <View class="flex-row items-center gap-3">
                  <View class="flex-1">
                    <Text class="text-xs font-mono text-zinc-300">
                      {c().local} → {c().remote}
                    </Text>
                    <Text class="text-xs text-zinc-500 mt-0.5">
                      {c().process || "?"}
                      {c().pid ? ` · pid ${c().pid}` : ""}
                    </Text>
                  </View>
                </View>
              </Card>
            )}
          </Each>
        </View>
      </View>
    </Scroll>
  );
}
