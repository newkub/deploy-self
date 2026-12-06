import { resource, signal } from "nsh";
import { Scroll, Text, View } from "nsh";
import { Input } from "nsh/base";
import { api } from "./api";
import { Btn, Card, Empty, inputStyle, PageHeader } from "./components";

function fmtMb(mb: number) {
  return mb >= 1024 ? `${(mb / 1024).toFixed(1)} GB` : `${mb} MB`;
}

export function Processes() {
  const q = signal("");
  const sortBy = signal<"mem" | "cpu" | "name">("mem");
  const procs = resource(() => api.hubProcesses());
  const killing = signal(0);
  const auto = signal(false);

  try {
    setInterval(() => {
      if (auto()) procs.refetch();
    }, 5000);
  } catch {
    /* non-web */
  }

  const filtered = () => {
    const list = [...(procs() ?? [])];
    const n = q().toLowerCase();
    const filteredList = n
      ? list.filter((p) => p.name.toLowerCase().includes(n) || String(p.pid).includes(n))
      : list;
    const s = sortBy();
    filteredList.sort((a, b) =>
      s === "name"
        ? a.name.localeCompare(b.name)
        : s === "cpu"
          ? (b.cpu ?? 0) - (a.cpu ?? 0)
          : b.memMb - a.memMb,
    );
    return filteredList;
  };

  const kill = async (pid: number, name: string) => {
    killing.set(pid);
    try {
      await api.hubKillProcess(pid);
      procs.refetch();
    } catch {
      /* ignore */
    } finally {
      killing.set(0);
    }
    void name;
  };

  const totalMem = () => (procs() ?? []).reduce((s, p) => s + p.memMb, 0);

  return (
    <Scroll class="flex-1 bg-zinc-950">
      <View class="p-5 gap-4" style={{ paddingTop: 24 }}>
        <PageHeader
          title="Processes"
          subtitle={`${filtered().length} processes · ${fmtMb(totalMem())} total working set`}
        >
          <Btn label="Refresh" small onPress={() => procs.refetch()} />
          <Btn
            label={auto() ? "Auto: on" : "Auto"}
            small
            kind={auto() ? "primary" : undefined}
            onPress={() => auto.set(!auto())}
          />
        </PageHeader>
        <View class="flex-row gap-2 items-center">
          <View class="flex-1">
            <Input
              value={q()}
              onChange={({ value }) => q.set(value)}
              placeholder="filter by name or pid…"
              style={inputStyle}
            />
          </View>
          <Scroll horizontal class="flex-row gap-1" style={{ flexGrow: 0 }}>
            <Each of={["mem", "cpu", "name"] as const}>
              {(s) => (
                <View
                  onPress={() => sortBy.set(s())}
                  role="button"
                  class={`px-2.5 py-1 rounded ${sortBy() === s() ? "bg-sky-600" : "bg-zinc-900 border border-zinc-800"}`}
                >
                  <Text class={`text-xs ${sortBy() === s() ? "text-white" : "text-zinc-400"}`}>
                    sort: {s()}
                  </Text>
                </View>
              )}
            </Each>
          </Scroll>
        </View>
        <If when={procs() && filtered().length === 0}>
          <Empty title="No processes" />
        </If>
        <View class="rounded-xl border border-zinc-800 overflow-hidden">
          <View class="flex-row bg-zinc-900 px-4 py-2 border-b border-zinc-800">
            <Text class="flex-1 text-xs font-semibold text-zinc-500">NAME</Text>
            <Text class="w-20 text-xs font-semibold text-zinc-500 text-right">CPU(s)</Text>
            <Text class="w-24 text-xs font-semibold text-zinc-500 text-right">MEM</Text>
            <Text class="w-20 text-xs font-semibold text-zinc-500 text-right">PID</Text>
            <Text class="w-16" />
          </View>
          <Each of={filtered()}>
            {(p) => (
              <View class="flex-row px-4 py-1.5 border-b border-zinc-800/50 items-center">
                <Text class="flex-1 text-sm text-zinc-200">{p().name}</Text>
                <Text class="w-20 text-sm text-zinc-400 font-mono text-right">
                  {p().cpu?.toFixed(0) ?? "—"}
                </Text>
                <Text class="w-24 text-sm text-zinc-400 font-mono text-right">
                  {fmtMb(p().memMb)}
                </Text>
                <Text class="w-20 text-sm text-zinc-500 font-mono text-right">{p().pid}</Text>
                <View class="w-16 items-end">
                  <Btn
                    label={killing() === p().pid ? "…" : "Kill"}
                    small
                    disabled={killing() === p().pid || p().pid === 0}
                    onPress={() => void kill(p().pid, p().name)}
                  />
                </View>
              </View>
            )}
          </Each>
        </View>
      </View>
    </Scroll>
  );
}
