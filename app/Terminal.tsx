import { resource, signal, Storage } from "nsh";
import { Scroll, Text, View } from "nsh";
import { Input } from "nsh/base";
import { api } from "./api";
import { Btn, Card, PageHeader, inputStyle } from "./components";

const HIST_KEY = "mc.termHistory";

export function Terminal() {
  const cmd = signal("");
  const cwd = signal("");
  const busy = signal(false);
  const out = signal("");
  const history = signal<string[]>([]);
  const projects = resource(() => api.hubProjects());

  void Storage.getItem(HIST_KEY)
    .then((raw) => {
      if (raw) history.set(JSON.parse(raw) as string[]);
    })
    .catch(() => {});

  const run = async () => {
    const c = cmd().trim();
    if (!c || busy()) return;
    busy.set(true);
    out.set("");
    try {
      const r = await api.hubExec(c, cwd() || undefined);
      out.set(`$ ${c}\n\n${r.out}`);
      const h = [c, ...history().filter((x) => x !== c)].slice(0, 30);
      history.set(h);
      void Storage.setItem(HIST_KEY, JSON.stringify(h)).catch(() => {});
    } catch (e: any) {
      out.set(`$ ${c}\n\nerror: ${e?.message ?? "failed"}`);
    } finally {
      busy.set(false);
    }
  };

  return (
    <Scroll class="flex-1 bg-zinc-950">
      <View class="p-5 gap-4" style={{ paddingTop: 24 }}>
        <PageHeader
          title="Terminal"
          subtitle="Run a shell command on this machine — output shows here. Commands run for real."
        />
        <Card>
          <View class="gap-2">
            <View class="flex-row gap-2">
              <View class="flex-1">
                <Input
                  value={cmd()}
                  onChange={({ value }) => cmd.set(value)}
                  onSubmit={run}
                  placeholder="command…  e.g. git status, ipconfig, dir"
                  style={inputStyle}
                />
              </View>
              <Btn
                label={busy() ? "…" : "Run"}
                kind="primary"
                disabled={busy() || !cmd().trim()}
                onPress={run}
              />
            </View>
            <View class="flex-row gap-2 items-center">
              <Text class="text-xs text-zinc-500">cwd:</Text>
              <View class="flex-1">
                <Input
                  value={cwd()}
                  onChange={({ value }) => cwd.set(value)}
                  placeholder="optional working dir"
                  style={inputStyle}
                />
              </View>
              <Scroll horizontal class="flex-row gap-1.5" style={{ flexGrow: 0, maxWidth: 280 }}>
                <Each of={(projects() ?? []).slice(0, 6)}>
                  {(p) => (
                    <View
                      onPress={() => cwd.set(p().path)}
                      role="button"
                      class={`px-2 py-1 rounded bg-zinc-900 border border-zinc-800 ${cwd() === p().path ? "border-sky-600" : ""}`}
                    >
                      <Text class="text-xs text-zinc-400">{p().name}</Text>
                    </View>
                  )}
                </Each>
              </Scroll>
            </View>
          </View>
        </Card>
        <If when={out()}>
          <Card>
            <Scroll class="max-h-96">
              <Text class="text-xs font-mono text-zinc-300">{out()}</Text>
            </Scroll>
          </Card>
        </If>
        <If when={history().length > 0}>
          <Card>
            <Text class="text-xs font-semibold text-zinc-500 mb-2">HISTORY</Text>
            <View class="gap-1">
              <Each of={history()}>
                {(h) => (
                  <Text
                    class="text-xs font-mono text-zinc-400"
                    onPress={() => {
                      cmd.set(h());
                      void run();
                    }}
                  >
                    {h()}
                  </Text>
                )}
              </Each>
            </View>
          </Card>
        </If>
      </View>
    </Scroll>
  );
}
