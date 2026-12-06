import { effect, resource, signal, Scroll, Text, View } from "nsh";
import { api } from "./api";
import { Card, PageHeader } from "./components";
import { sectionVisible } from "./sections";

type Health = {
  slug: string;
  name: string;
  ok: boolean;
  status: number | null;
  ms: number;
  url: string;
};

function fmtMb(mb: number) {
  return mb >= 1024 ? `${(mb / 1024).toFixed(1)} GB` : `${mb} MB`;
}

function fmtUptime(sec: number | null) {
  if (sec == null) return "—";
  const d = Math.floor(sec / 86400);
  const h = Math.floor((sec % 86400) / 3600);
  const m = Math.floor((sec % 3600) / 60);
  return d > 0 ? `${d}d ${h}h` : h > 0 ? `${h}h ${m}m` : `${m}m`;
}

function Gauge(props: { pct: number | null; label: string; color: string }) {
  return (
    <Card>
      <View class="gap-2">
        <View class="flex-row items-center justify-between">
          <Text class="text-sm font-semibold text-zinc-300">{props.label}</Text>
          <Text class="text-lg font-bold" style={{ color: props.color }}>
            {props.pct == null ? "—" : `${props.pct}%`}
          </Text>
        </View>
        <View class="h-3 rounded-full bg-zinc-800 overflow-hidden">
          <View
            style={{
              width: `${Math.min(props.pct ?? 0, 100)}%`,
              height: "100%",
              backgroundColor: props.color,
            }}
          />
        </View>
      </View>
    </Card>
  );
}

export function Monitor() {
  const stats = resource(() => api.hubStats());
  const disk = resource(() => api.hubDisk());
  const apps = resource(() => api.apps());
  const health = signal<Health[]>([]);
  const healthBusy = signal(false);
  const wsl = resource(() => api.hubWsl());
  const hist = signal<{ cpu: number; mem: number }[]>([]);

  const spark = (key: "cpu" | "mem", color: string) => (
    <View class="flex-row items-end gap-px" style={{ height: 40 }}>
      <Each of={hist()}>
        {(h) => (
          <View
            style={{
              width: 4,
              height: Math.max(2, Math.round(((key === "cpu" ? h().cpu : h().mem) / 100) * 40)),
              backgroundColor: color,
              borderRadius: 1,
            }}
          />
        )}
      </Each>
    </View>
  );

  const checkHealth = async () => {
    const list = (apps() ?? []).filter((a) => a.status === "running");
    if (list.length === 0 || healthBusy()) return;
    healthBusy.set(true);
    const results: Health[] = [];
    for (const a of list.slice(0, 12)) {
      const url = a.prettyUrl ?? `http://localhost:${a.port}`;
      try {
        const r = await api.hubPlayground({ method: "GET", url });
        results.push({
          slug: a.id,
          name: a.name,
          ok: r.ok !== false && (r.status ?? 0) < 500,
          status: r.status ?? null,
          ms: r.durationMs,
          url,
        });
      } catch {
        results.push({ slug: a.id, name: a.name, ok: false, status: null, ms: 0, url });
      }
    }
    health.set(results);
    healthBusy.set(false);
  };

  effect(() => {
    const t = setInterval(() => {
      stats.refetch();
      disk.refetch();
      const s = stats();
      if (s) {
        const cpu = s.cpuPercent ?? 0;
        const mem = s.memPercent ?? 0;
        hist.set([...hist().slice(-59), { cpu, mem }]);
      }
    }, 3000);
    const h = setInterval(() => void checkHealth(), 30000);
    void checkHealth();
    return () => {
      clearInterval(t);
      clearInterval(h);
    };
  });

  return (
    <Scroll class="flex-1 bg-zinc-950">
      <View class="p-5 gap-4" style={{ paddingTop: 24 }}>
        <PageHeader
          title="System monitor"
          subtitle="Live CPU, memory, disk and uptime — refreshes every 3s."
        />
        <If when={sectionVisible("monitor", "gauges")}>
          <View class="gap-3">
            <Gauge pct={stats()?.cpuPercent ?? null} label="CPU" color="#38bdf8" />
            <Gauge
              pct={stats()?.memPercent ?? null}
              label={`Memory · ${fmtMb(stats()?.memUsedMb ?? 0)} / ${fmtMb(stats()?.memTotalMb ?? 0)}`}
              color="#a78bfa"
            />
          </View>
          <View class="flex-row gap-3 flex-wrap">
            <Card class="flex-1 min-w-[120px]">
              <View class="gap-1">
                <Text class="text-xs text-zinc-500">Uptime</Text>
                <Text class="text-lg font-bold text-zinc-200">
                  {fmtUptime(stats()?.uptimeSec ?? null)}
                </Text>
              </View>
            </Card>
            <Each of={disk() ?? []}>
              {(d) => {
                const pct = () => Math.round((d().used / Math.max(d().total, 1)) * 100);
                return (
                  <Card class="flex-1 min-w-[120px]">
                    <View class="gap-1">
                      <Text class="text-xs text-zinc-500">Drive {d().letter}</Text>
                      <Text class="text-lg font-bold text-zinc-200">{pct()}%</Text>
                      <Text class="text-xs text-zinc-600">
                        {fmtMb(Math.round(d().free / 1048576))} free
                      </Text>
                    </View>
                  </Card>
                );
              }}
            </Each>
          </View>
        </If>

        {/* history sparklines — last ~3 min at 3s intervals */}
        <If when={sectionVisible("monitor", "history") && hist().length > 1}>
          <Card>
            <View class="gap-3">
              <View class="flex-row items-center gap-3">
                <Text class="w-16 text-xs text-zinc-500">CPU</Text>
                {spark("cpu", "#38bdf8")}
                <Text class="text-xs font-mono text-zinc-500">
                  {stats()?.cpuPercent?.toFixed(0) ?? "—"}%
                </Text>
              </View>
              <View class="flex-row items-center gap-3">
                <Text class="w-16 text-xs text-zinc-500">RAM</Text>
                {spark("mem", "#a78bfa")}
                <Text class="text-xs font-mono text-zinc-500">
                  {stats()?.memPercent?.toFixed(0) ?? "—"}%
                </Text>
              </View>
            </View>
          </Card>
        </If>

        {/* app health */}
        <If when={sectionVisible("monitor", "health") && health().length > 0}>
          <Card>
            <View class="gap-2">
              <View class="flex-row items-center justify-between">
                <Text class="text-sm font-semibold text-zinc-300">App health</Text>
                <Text class="text-xs text-zinc-500">pings every 30s</Text>
              </View>
              <Each of={health()}>
                {(h) => (
                  <View class="flex-row items-center gap-2 py-1">
                    <View
                      class={`w-2 h-2 rounded-full ${h().ok ? "bg-emerald-400" : "bg-red-400"}`}
                    />
                    <Text class="flex-1 text-sm text-zinc-300">{h().name}</Text>
                    <Text class="text-xs font-mono text-zinc-500">
                      {h().status ?? "ERR"} · {h().ms}ms
                    </Text>
                  </View>
                )}
              </Each>
            </View>
          </Card>
        </If>

        {/* WSL distros */}
        <If when={sectionVisible("monitor", "wsl") && (wsl() ?? []).length > 0}>
          <Card>
            <View class="gap-2">
              <Text class="text-sm font-semibold text-zinc-300">WSL distros</Text>
              <Each of={wsl() ?? []}>
                {(d) => (
                  <View class="flex-row items-center gap-2 py-1">
                    <Text class="flex-1 text-sm font-mono text-zinc-300">{d().name}</Text>
                    <Text class="text-xs text-zinc-500">
                      {d().state}
                      {d().isDefault ? " · default" : ""}
                      {d().version ? ` · WSL${d().version}` : ""}
                    </Text>
                  </View>
                )}
              </Each>
            </View>
          </Card>
        </If>
      </View>
    </Scroll>
  );
}
