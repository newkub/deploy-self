import { resource, signal } from "nsh";
import { Scroll, Text, View } from "nsh";
import { api } from "./api";
import { Btn, Card, Empty, PageHeader } from "./components";

function Suggestions() {
  const list = resource(() => api.hubCleanupSuggest());
  const busy = signal("");
  const done = signal("");
  const run = async (id: string) => {
    busy.set(id);
    done.set("");
    try {
      const r = await api.hubCleanupRunTarget(id);
      done.set(r.ok ? `${id} cleaned` : `${id}: ${r.out.slice(0, 80)}`);
      list.refetch();
    } catch (e: any) {
      done.set(e?.message ?? "failed");
    } finally {
      busy.set("");
    }
  };
  return (
    <Card>
      <View class="gap-2">
        <Text class="text-sm font-semibold text-zinc-300">Cache suggestions</Text>
        <Each of={list() ?? []}>
          {(t) => (
            <View class="flex-row items-center gap-3 py-1 border-b border-zinc-800/40">
              <View class="flex-1">
                <Text class="text-sm text-zinc-200">{t().label}</Text>
                <Text class="text-xs text-zinc-600 font-mono">{t().path}</Text>
              </View>
              <Text class="text-xs font-mono text-zinc-400">
                {t().sizeMb != null ? `${t().sizeMb} MB` : "?"}
              </Text>
              <Btn
                label={busy() === t().id ? "…" : "Clean"}
                small
                disabled={busy() !== ""}
                onPress={() => void run(t().id)}
              />
            </View>
          )}
        </Each>
        <If when={(list() ?? []).length === 0}>
          <Text class="text-xs text-zinc-600">no caches found</Text>
        </If>
        <If when={done()}>
          <Text class="text-xs text-emerald-400">{done()}</Text>
        </If>
      </View>
    </Card>
  );
}

function fmtSize(bytes: number) {
  if (bytes <= 0) return "0 B";
  const units = ["B", "KB", "MB", "GB", "TB"];
  let v = bytes;
  let i = 0;
  while (v >= 1024 && i < units.length - 1) {
    v /= 1024;
    i++;
  }
  return `${v.toFixed(i === 0 ? 0 : 1)} ${units[i]}`;
}

export function Cleanup() {
  const disk = resource(() => api.hubDisk());
  const report = resource(() => api.hubCleanup());
  const selected = signal<Set<string>>(new Set());
  const busy = signal(false);
  const done = signal<{ freed: number; errors: string[] } | null>(null);

  const toggle = (id: string) => {
    const next = new Set(selected());
    if (next.has(id)) next.delete(id);
    else next.add(id);
    selected.set(next);
  };

  const totalSelected = () =>
    (report() ?? []).filter((r) => selected().has(r.id)).reduce((s, r) => s + r.size, 0);

  const run = async () => {
    if (busy() || selected().size === 0) return;
    busy.set(true);
    done.set(null);
    try {
      const results = await api.hubCleanupRun([...selected()]);
      const freed = results.reduce((s, r) => s + (r.freed ?? 0), 0);
      const errors = results.filter((r) => r.error).map((r) => `${r.id}: ${r.error}`);
      done.set({ freed, errors });
      selected.set(new Set());
      report.refetch();
      disk.refetch();
    } finally {
      busy.set(false);
    }
  };

  return (
    <Scroll class="flex-1 bg-zinc-950">
      <View class="p-5 gap-4" style={{ paddingTop: 24 }}>
        <PageHeader
          title="Disk cleanup"
          subtitle="Find and remove caches, temp files and other reclaimable space."
        >
          <Btn
            label={busy() ? "Cleaning…" : `Clean selected (${fmtSize(totalSelected())})`}
            kind="primary"
            small
            disabled={busy() || selected().size === 0}
            onPress={run}
          />
        </PageHeader>

        {/* drives */}
        <View class="flex-row gap-3">
          <Each of={disk() ?? []}>
            {(d) => {
              const pct = () => Math.round((d().used / Math.max(d().total, 1)) * 100);
              const color = () => (pct() > 90 ? "#f87171" : pct() > 75 ? "#fbbf24" : "#34d399");
              return (
                <Card>
                  <View class="flex-row items-center gap-3">
                    <Text class="text-lg font-bold text-zinc-300">{d().letter}</Text>
                    <View class="flex-1">
                      <View class="h-2 rounded-full bg-zinc-800 overflow-hidden">
                        <View
                          style={{ width: `${pct()}%`, height: "100%", backgroundColor: color() }}
                        />
                      </View>
                      <Text class="text-xs text-zinc-500 mt-1">
                        {fmtSize(d().free)} free of {fmtSize(d().total)} · {pct()}% used
                      </Text>
                    </View>
                  </View>
                </Card>
              );
            }}
          </Each>
        </View>

        <If when={done()}>
          {(r) => (
            <View class="rounded-xl border border-emerald-800 bg-emerald-950/40 px-4 py-3">
              <Text class="text-sm text-emerald-300">
                Freed {fmtSize(r().freed)}
                <If when={r().errors.length > 0}>
                  <Text class="text-amber-300"> · {r().errors.length} error(s)</Text>
                </If>
              </Text>
              <Each of={r().errors}>
                {(e) => <Text class="text-xs text-amber-400/80 mt-1">{e()}</Text>}
              </Each>
            </View>
          )}
        </If>

        <If when={report() && (report() ?? []).length === 0}>
          <Empty
            title="Nothing to clean"
            hint="No known cache/temp locations with reclaimable space."
          />
        </If>

        <View class="gap-2">
          <Each of={report() ?? []}>
            {(item) => {
              const on = () => selected().has(item().id);
              return (
                <Card onPress={() => toggle(item().id)}>
                  <View class="flex-row items-center gap-3">
                    <View
                      class={`w-5 h-5 rounded border items-center justify-center ${on() ? "bg-sky-600 border-sky-500" : "border-zinc-600"}`}
                    >
                      <If when={on()}>
                        <Text class="text-white text-xs">✓</Text>
                      </If>
                    </View>
                    <View class="flex-1">
                      <Text class="text-sm font-medium text-zinc-200">{item().label}</Text>
                      <Text class="text-xs text-zinc-600 font-mono">{item().path}</Text>
                    </View>
                    <Text class="text-sm font-mono text-zinc-400">{fmtSize(item().size)}</Text>
                  </View>
                </Card>
              );
            }}
          </Each>
        </View>

        <If when={(report() ?? []).length > 0}>
          <Btn
            label="Rescan"
            small
            onPress={() => {
              void api.hubCleanup(true).then(() => report.refetch());
            }}
          />
        </If>

        <Suggestions />
      </View>
    </Scroll>
  );
}
