import { resource, signal } from "nsh";
import { Scroll, Text, View } from "nsh";
import { api } from "./api";
import { Btn, Card, Empty, PageHeader } from "./components";
import { Input } from "nsh/base";
import { inputStyle } from "./components";

type Line = { app: string; line: string };

export function Logs() {
  const apps = resource(() => api.apps());
  const q = signal("");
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
    for (const slug of selected()) {
      try {
        const res = await fetch(`/api/apps/${slug}/logs`);
        const j = (await res.json()) as { line?: string }[];
        for (const r of j.slice(-30)) if (r.line) all.push({ app: slug, line: r.line });
      } catch {
        /* app may be stopped */
      }
    }
    all.sort((a, b) => a.app.localeCompare(b.app));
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
    return n ? all.filter((a) => a.id.toLowerCase().includes(n) || a.name.toLowerCase().includes(n)) : all;
  };

  return (
    <Scroll class="flex-1 bg-zinc-950">
      <View class="p-5 gap-4" style={{ paddingTop: 24 }}>
        <PageHeader title="Log aggregator" subtitle="Merged live logs from multiple apps — tick apps to stream." />
        <View class="flex-row gap-2 items-center">
          <Btn label={paused() ? "Resume" : "Pause"} small onPress={() => { paused.set(!paused()); if (!paused()) void refresh(); }} />
          <Text class="text-xs text-zinc-500">{selected().length} selected · {lines().length} lines</Text>
        </View>
        <Input value={q()} onChange={({ value }) => q.set(value)} placeholder="filter apps…" style={inputStyle} />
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
          <Empty title="Select apps to stream" hint="Pick one or more apps above to merge their logs here." />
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
