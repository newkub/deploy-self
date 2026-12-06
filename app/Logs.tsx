import { resource, signal } from "nsh";
import { Clipboard, openUrl, Scroll, Text, View } from "nsh";
import { api } from "./api";
import { Btn, Card, Empty, PageHeader, inputStyle } from "./components";
import { Input } from "nsh/base";

type Line = { app: string; line: string };

export function Logs() {
  const apps = resource(() => api.apps());
  const q = signal("");
  const search = signal("");
  const selected = signal<string[]>([]);
  const lines = signal<Line[]>([]);
  const paused = signal(false);

  const toggle = (slug: string) => {
    const cur = selected();
    selected.set(cur.includes(slug) ? cur.filter((s) => s !== slug) : [...cur, slug]);
    lines.set([]);
  };

  // polling merged logs — simple approach: refetch each app's recent lines
  const refresh = async () => {
    if (paused()) return;
    const all: Line[] = [];
    for (const id of selected()) {
      try {
        const rows = await api.appLogsOnce(id, search(), 60);
        for (const r of rows.slice(-30)) if (r.line) all.push({ app: id, line: r.line });
      } catch {
        /* app may be stopped */
      }
    }
    lines.set(all.slice(-500));
  };

  try {
    setInterval(() => void refresh(), 2000);
  } catch {
    /* non-web */
  }

  const filteredApps = () => {
    const n = q().toLowerCase();
    const all = apps() ?? [];
    return n
      ? all.filter((a) => a.id.toLowerCase().includes(n) || a.name.toLowerCase().includes(n))
      : all;
  };

  return (
    <Scroll class="flex-1 bg-zinc-950">
      <View class="p-5 gap-4" style={{ paddingTop: 24 }}>
        <PageHeader
          title="Log aggregator"
          subtitle="Merged live logs from multiple apps — tick apps to stream."
        />
        <View class="flex-row gap-2 items-center">
          <Btn
            label={paused() ? "Resume" : "Pause"}
            small
            onPress={() => {
              paused.set(!paused());
              if (!paused()) void refresh();
            }}
          />
          <Btn
            label="Copy"
            small
            disabled={lines().length === 0}
            onPress={() =>
              void Clipboard.writeText(
                lines()
                  .map((l) => `[${l.app}] ${l.line}`)
                  .join("\n"),
              ).catch(() => {})
            }
          />
          <Btn
            label="Download"
            small
            disabled={lines().length === 0}
            onPress={() =>
              void openUrl(
                `/api/hub/logs/export?apps=${encodeURIComponent(selected().join(","))}&q=${encodeURIComponent(search())}`,
              )
            }
          />
          <Text class="text-xs text-zinc-500">
            {selected().length} selected · {lines().length} lines
          </Text>
        </View>
        <View class="flex-row gap-2">
          <View class="flex-1">
            <Input
              value={search()}
              onChange={({ value }) => search.set(value)}
              placeholder="search log lines… (server-side)"
              style={inputStyle}
            />
          </View>
          <Btn label="Apply" small kind="primary" onPress={() => void refresh()} />
        </View>
        <Input
          value={q()}
          onChange={({ value }) => q.set(value)}
          placeholder="filter apps…"
          style={inputStyle}
        />
        <Scroll horizontal>
          <View class="flex-row gap-1.5">
            <Each of={filteredApps()}>
              {(a) => {
                const on = () => selected().includes(a().id);
                return (
                  <Btn
                    label={`${on() ? "●" : "○"} ${a().id}`}
                    small
                    kind={on() ? "primary" : undefined}
                    onPress={() => toggle(a().id)}
                  />
                );
              }}
            </Each>
          </View>
        </Scroll>

        <If when={selected().length === 0}>
          <Empty
            title="Select apps to stream"
            hint="Pick one or more apps above to merge their logs here."
          />
        </If>

        <Card>
          <Scroll style={{ maxHeight: 480 }}>
            <View class="p-3 gap-0.5">
              <Each of={lines()} key="index">
                {(l) => (
                  <View class="flex-row gap-2">
                    <Text class="text-xs font-mono text-zinc-600 w-24">{l().app}</Text>
                    <Text class="flex-1 text-xs font-mono text-zinc-300">{l().line}</Text>
                  </View>
                )}
              </Each>
              <If when={lines().length === 0 && selected().length > 0}>
                <Text class="text-xs text-zinc-600 p-2">waiting for logs…</Text>
              </If>
            </View>
          </Scroll>
        </Card>
      </View>
    </Scroll>
  );
}
