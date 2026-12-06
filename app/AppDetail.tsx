import { effect, resource, signal } from "nsh";
import { Clipboard, openUrl, Scroll, Text, View } from "nsh";
import { Input } from "nsh/base";
import { api, streamLogs, type AppDetail, type LogLine } from "./api";
import { appSlug, go } from "./nav";
import {
  Badge,
  Btn,
  Card,
  ErrorText,
  inputStyle,
  KindChip,
  StatusDot,
  timeAgo,
} from "./components";
import { loadPins, pins, togglePin } from "./pins";

const TABS = ["logs", "deployments", "env"] as const;
type Tab = (typeof TABS)[number];

export function AppDetailScreen() {
  const slug = appSlug;
  void loadPins();
  const detail = resource(() => api.app(slug()));
  const tab = signal<Tab>("logs");
  const busy = signal("");
  const err = signal("");
  const filter = signal("");
  const lines = signal<LogLine[]>([]);
  const live = signal(true);
  const copied = signal(false);

  // initial backlog + live SSE tail; re-subscribes when the slug changes
  effect(() => {
    const s = slug();
    if (!s) return;
    lines.set([]);
    live.set(true);
    const ctrl = new AbortController();
    const boot = async () => {
      try {
        const backlog = await api.appLogsOnce(s);
        lines.set(backlog);
      } catch {
        /* ignore */
      }
      try {
        for await (const ev of streamLogs(s, ctrl.signal)) {
          if (ev.type === "log") {
            lines.update((l) => [...l, { id: ev.id, ts: ev.ts, line: ev.line }].slice(-1000));
          }
        }
      } catch {
        if (!ctrl.signal.aborted) live.set(false);
      }
    };
    void boot();
    return () => ctrl.abort();
  });

  const act = async (key: string, fn: () => Promise<unknown>) => {
    busy.set(key);
    err.set("");
    try {
      await fn();
      detail.refetch();
    } catch (e: any) {
      err.set(e?.message ?? "Action failed");
    } finally {
      busy.set("");
    }
  };

  const app = () => detail() as AppDetail | null;
  const visibleLines = () => {
    const q = filter().trim().toLowerCase();
    const all = lines();
    return q ? all.filter((l) => l.line.toLowerCase().includes(q)) : all;
  };

  return (
    <Scroll class="flex-1 bg-zinc-950">
      <View class="p-5 gap-4" style={{ paddingTop: 24 }}>
        <View
          onPress={() => go({ name: "dashboard" })}
          role="button"
          class="self-start active:opacity-60"
        >
          <Text class="text-sm text-zinc-500">← Dashboard</Text>
        </View>

        <If when={app()} else={<Text class="text-zinc-500">Loading…</Text>}>
          {(a) => (
            <>
              <View class="flex-row items-start justify-between gap-3">
                <View class="flex-1 gap-1">
                  <View class="flex-row items-center gap-2">
                    <StatusDot status={a().status} size={10} />
                    <Text class="text-2xl font-bold text-zinc-50">{a().name}</Text>
                    <View
                      onPress={() => void togglePin(a().id)}
                      role="button"
                      class="active:opacity-60"
                    >
                      <Text class="text-lg">{pins().includes(a().id) ? "★" : "☆"}</Text>
                    </View>
                    <KindChip kind={a().kind} />
                  </View>
                  <View class="flex-row items-center gap-2">
                    <Text class="text-xs text-zinc-500 font-mono">
                      {a().catalogId} ·{" "}
                      {a().status === "running"
                        ? (a().prettyUrl ?? `localhost:${a().port}`)
                        : `localhost:${a().port}`}
                      {a().domain ? ` · ${a().domain}` : ""}
                    </Text>
                    <If when={a().status === "running"}>
                      <View
                        onPress={() => {
                          const url = a().prettyUrl ?? `http://localhost:${a().port}`;
                          void Clipboard.writeText(url).then(() => {
                            copied.set(true);
                            setTimeout(() => copied.set(false), 1500);
                          });
                        }}
                        role="button"
                        class="active:opacity-60"
                      >
                        <Text class="text-xs text-sky-400">
                          {copied() ? "copied!" : "copy url"}
                        </Text>
                      </View>
                    </If>
                  </View>
                  <If when={!!a().source}>
                    <Text class="text-xs text-zinc-500 font-mono">{a().source}</Text>
                  </If>
                  <Text class="text-xs text-zinc-600 font-mono">{a().dir}</Text>
                </View>
                <Badge status={a().status} />
              </View>

              <View class="flex-row flex-wrap gap-2">
                <Btn
                  label="Restart"
                  onPress={() => act("restart", () => api.restart(slug()))}
                  disabled={!!busy()}
                  small
                />
                <Btn
                  label="Upgrade"
                  onPress={() => act("upgrade", () => api.upgrade(slug()))}
                  disabled={!!busy()}
                  small
                />
                <Btn
                  label={busy() === "stop" ? "…" : "Stop"}
                  kind="danger"
                  onPress={() => act("stop", () => api.stop(slug()))}
                  disabled={!!busy() || a().status === "stopped"}
                  small
                />
                <If when={a().status === "running"}>
                  <Btn
                    label="Open ↗"
                    kind="primary"
                    small
                    onPress={() => {
                      void openUrl(a().prettyUrl ?? `http://localhost:${a().port}`);
                    }}
                  />
                </If>
                <Btn
                  label={busy() === "delete" ? "…" : "Delete"}
                  kind="danger"
                  small
                  onPress={async () => {
                    busy.set("delete");
                    err.set("");
                    try {
                      await api.remove(slug());
                      go({ name: "dashboard" });
                    } catch (e: any) {
                      err.set(e?.message ?? "Delete failed");
                      busy.set("");
                    }
                  }}
                />
              </View>
              <If when={err()}>{(m) => <ErrorText message={m()} />}</If>

              <View class="flex-row gap-2 mt-1">
                <Each of={TABS}>
                  {(t) => (
                    <View
                      onPress={() => tab.set(t())}
                      role="button"
                      class={`px-3 py-1.5 rounded-full ${tab() === t() ? "bg-sky-600" : "bg-zinc-900 border border-zinc-800"}`}
                    >
                      <Text
                        class={`text-xs capitalize ${tab() === t() ? "text-white" : "text-zinc-400"}`}
                      >
                        {t()}
                      </Text>
                    </View>
                  )}
                </Each>
              </View>

              <If when={tab() === "logs"}>
                <Card class="p-0 overflow-hidden">
                  <View class="flex-row items-center gap-2 px-3 py-2 border-b border-zinc-800">
                    <Text class={`text-xs ${live() ? "text-emerald-400" : "text-zinc-500"}`}>
                      {live() ? "● live" : "○ offline"}
                    </Text>
                    <View class="flex-1">
                      <Input
                        value={filter()}
                        onChange={({ value }) => filter.set(value)}
                        placeholder="filter logs…"
                        style={{
                          fontSize: 12,
                          padding: 4,
                          color: "#d4d4d8",
                          backgroundColor: "transparent",
                        }}
                      />
                    </View>
                  </View>
                  <Scroll class="p-3" style={{ maxHeight: 420 }}>
                    <View>
                      <Each of={visibleLines()}>
                        {(l) => (
                          <View class="flex-row gap-2">
                            <Text class="text-xs text-zinc-600" style={{ width: 64 }}>
                              {new Date(l().ts).toLocaleTimeString()}
                            </Text>
                            <Text class="flex-1 text-xs text-zinc-300 font-mono">{l().line}</Text>
                          </View>
                        )}
                      </Each>
                      <If when={visibleLines().length === 0}>
                        <Text class="text-xs text-zinc-600">No logs yet.</Text>
                      </If>
                    </View>
                  </Scroll>
                </Card>
              </If>

              <If when={tab() === "deployments"}>
                <Card>
                  <Each of={a().deployments ?? []}>
                    {(d) => (
                      <View class="flex-row items-center gap-2 py-1.5 border-b border-zinc-800/60">
                        <Text class="flex-1 text-sm font-mono text-zinc-300">{d().task}</Text>
                        <Badge status={d().status} />
                        <Text
                          class="text-xs text-zinc-600"
                          style={{ width: 56, textAlign: "right" }}
                        >
                          {d().exitCode ?? "—"}
                        </Text>
                        <Text
                          class="text-xs text-zinc-600"
                          style={{ width: 80, textAlign: "right" }}
                        >
                          {timeAgo(d().startedAt)}
                        </Text>
                      </View>
                    )}
                  </Each>
                </Card>
              </If>

              <If when={tab() === "env"}>
                <EnvPanel slug={slug()} />
              </If>
            </>
          )}
        </If>
      </View>
    </Scroll>
  );
}

function EnvPanel(props: { slug: string }) {
  const env = resource(() => api.appEnv(props.slug));
  const values = signal<Record<string, string>>({});
  const newKey = signal("");
  const newVal = signal("");
  const saved = signal("");
  const err = signal("");
  const busy = signal(false);

  // seed inputs once data arrives
  effect(() => {
    const data = env();
    if (data && Object.keys(values()).length === 0) {
      const init: Record<string, string> = {};
      for (const v of data.vars) init[v.key] = v.value;
      values.set(init);
    }
  });

  const save = async () => {
    busy.set(true);
    err.set("");
    try {
      await api.updateEnv(props.slug, values());
      saved.set("saved — restart to apply");
      env.refetch();
    } catch (e: any) {
      err.set(e?.message ?? "Failed");
    } finally {
      busy.set(false);
    }
  };

  return (
    <Card class="gap-3">
      <Text class="text-sm font-semibold text-zinc-200">Environment (.env)</Text>
      <If when={err()}>{(m) => <ErrorText message={m()} />}</If>
      <If when={saved()}>{(m) => <Text class="text-xs text-emerald-400">{m()}</Text>}</If>
      <Each of={env()?.vars ?? []}>
        {(v) => (
          <View class="gap-1">
            <View class="flex-row items-center gap-2">
              <Text class="text-xs font-mono text-zinc-300">{v().key}</Text>
              <If when={v().secret}>
                <Text class="text-xs text-amber-500">secret</Text>
              </If>
              <If when={v().secret && v().hasValue}>
                <Text class="text-xs text-zinc-600">(set — enter to change)</Text>
              </If>
            </View>
            <Input
              value={values()[v().key] ?? ""}
              onChange={({ value }) => values.set({ ...values(), [v().key]: value })}
              masked={v().secret}
              style={inputStyle}
            />
          </View>
        )}
      </Each>
      {/* custom apps (image/local/git) accept arbitrary keys — catalog apps are schema-bound */}
      <If when={(env()?.catalogEnv ?? []).length === 0}>
        <View class="gap-2 pt-2 border-t border-zinc-800">
          <Text class="text-xs font-semibold text-zinc-400">Add variable</Text>
          <View class="flex-row gap-2">
            <View class="flex-1">
              <Input
                value={newKey()}
                onChange={({ value }) => newKey.set(value.replace(/[^A-Za-z0-9_]/g, ""))}
                placeholder="KEY"
                style={inputStyle}
              />
            </View>
            <View class="flex-[2]">
              <Input
                value={newVal()}
                onChange={({ value }) => newVal.set(value)}
                placeholder="value"
                style={inputStyle}
              />
            </View>
            <Btn
              label="Add"
              small
              onPress={() => {
                const k = newKey().trim();
                if (!k) return;
                values.set({ ...values(), [k]: newVal() });
                newKey.set("");
                newVal.set("");
              }}
            />
          </View>
        </View>
      </If>
      <Btn
        label={busy() ? "Saving…" : "Save env"}
        kind="primary"
        small
        onPress={save}
        disabled={busy()}
      />
    </Card>
  );
}
