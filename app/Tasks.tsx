import { resource, signal } from "nsh";
import { Scroll, Text, View } from "nsh";
import { api } from "./api";
import { Card, Empty, PageHeader } from "./components";
import { Input } from "nsh/base";
import { inputStyle } from "./components";

export function Tasks() {
  const q = signal("");
  const list = resource(() => api.hubTasks());

  const filtered = () => {
    const n = q().toLowerCase();
    const all = list() ?? [];
    return n ? all.filter((t) => t.name.toLowerCase().includes(n)) : all;
  };

  return (
    <Scroll class="flex-1 bg-zinc-950">
      <View class="p-5 gap-4" style={{ paddingTop: 24 }}>
        <PageHeader
          title="Scheduled tasks"
          subtitle={`${list()?.length ?? 0} Windows scheduled tasks`}
        />
        <Input
          value={q()}
          onChange={({ value }) => q.set(value)}
          placeholder="filter tasks…"
          style={inputStyle}
        />
        <If when={list() && filtered().length === 0}>
          <Empty title="No tasks match" />
        </If>
        <View class="gap-2">
          <Each of={filtered()}>
            {(t) => (
              <Card>
                <View class="flex-row items-center gap-3">
                  <View class="w-2 h-2 rounded-full bg-sky-400" />
                  <View class="flex-1">
                    <Text class="text-sm font-medium text-zinc-200">{t().name}</Text>
                    <Text class="text-xs text-zinc-500 mt-0.5">
                      Next: {t().nextRun || "—"} · {t().status}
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
