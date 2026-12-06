import { signal } from "nsh";
import { Scroll, Storage, Text, View } from "nsh";
import { Input } from "nsh/base";
import { api } from "./api";
import { Btn, Card, inputStyle, PageHeader } from "./components";

const METHODS = ["GET", "POST", "PUT", "PATCH", "DELETE", "HEAD", "OPTIONS"];
const HISTORY_KEY = "pg.history";
type HistItem = { method: string; url: string; headers: string; body: string; at: number };

export function Playground() {
  const method = signal("GET");
  const url = signal("");
  const headersRaw = signal("");
  const body = signal("");
  const history = signal<HistItem[]>([]);
  const busy = signal(false);
  const result = signal<{
    ok: boolean;
    status?: number;
    statusText?: string;
    headers?: Record<string, string>;
    body?: string;
    truncated?: boolean;
    durationMs: number;
    error?: string;
  } | null>(null);

  // load history once
  void Storage.getItem(HISTORY_KEY)
    .then((raw) => {
      if (raw) history.set(JSON.parse(raw) as HistItem[]);
    })
    .catch(() => {});

  const pushHistory = async () => {
    const item: HistItem = { method: method(), url: url(), headers: headersRaw(), body: body(), at: Date.now() };
    const next = [item, ...history().filter((h) => !(h.method === item.method && h.url === item.url))].slice(0, 20);
    history.set(next);
    await Storage.setItem(HISTORY_KEY, JSON.stringify(next)).catch(() => {});
  };

  const applyHistory = (h: HistItem) => {
    method.set(h.method);
    url.set(h.url);
    headersRaw.set(h.headers);
    body.set(h.body);
  };

  const clearHistory = async () => {
    history.set([]);
    await Storage.setItem(HISTORY_KEY, "[]").catch(() => {});
  };

  const send = async () => {
    if (!url() || busy()) return;
    busy.set(true);
    result.set(null);
    try {
      const headers: Record<string, string> = {};
      for (const line of headersRaw().split("\n")) {
        const idx = line.indexOf(":");
        if (idx > 0) headers[line.slice(0, idx).trim()] = line.slice(idx + 1).trim();
      }
      const res = await api.hubPlayground({
        method: method(),
        url: url(),
        headers: Object.keys(headers).length ? headers : undefined,
        body: body() || undefined,
      });
      result.set(res);
      void pushHistory();
    } catch (e: any) {
      result.set({ ok: false, durationMs: 0, error: e?.message ?? "request failed" });
    } finally {
      busy.set(false);
    }
  };

  const statusColor = () => {
    const s = result()?.status ?? 0;
    if (s >= 200 && s < 300) return "text-emerald-400";
    if (s >= 300 && s < 400) return "text-sky-400";
    if (s >= 400) return "text-red-400";
    return "text-zinc-400";
  };

  return (
    <Scroll class="flex-1 bg-zinc-950">
      <View class="p-5 gap-4" style={{ paddingTop: 24 }}>
        <PageHeader title="API playground" subtitle="Send HTTP requests to any URL — localhost apps, your APIs, the internet." />

        <Card>
          <View class="flex-row gap-2 items-center">
            <Scroll horizontal class="flex-row gap-1" style={{ flexGrow: 0 }}>
              <Each of={METHODS}>
                {(m) => (
                  <View
                    onPress={() => method.set(m())}
                    role="button"
                    class={`px-2.5 py-1 rounded ${method() === m() ? "bg-sky-600" : "bg-zinc-800"}`}
                  >
                    <Text class={`text-xs font-mono ${method() === m() ? "text-white" : "text-zinc-400"}`}>{m()}</Text>
                  </View>
                )}
              </Each>
            </Scroll>
            <View class="flex-1">
              <Input
                value={url()}
                onChange={({ value }) => url.set(value)}
                placeholder="https://api.example.com/users or http://localhost:3000"
                style={inputStyle}
              />
            </View>
            <Btn label={busy() ? "…" : "Send"} kind="primary" disabled={busy() || !url()} onPress={send} />
          </View>
          <View class="mt-3">
            <Text class="text-xs text-zinc-500 mb-1">Headers (one per line, Key: value)</Text>
            <Input
              value={headersRaw()}
              onChange={({ value }) => headersRaw.set(value)}
              placeholder={"Authorization: Bearer …\nContent-Type: application/json"}
              multiline
              style={{ ...inputStyle, height: 56 }}
            />
          </View>
          <If when={method() !== "GET" && method() !== "HEAD"}>
            <View class="mt-3">
              <Text class="text-xs text-zinc-500 mb-1">Body</Text>
              <Input
                value={body()}
                onChange={({ value }) => body.set(value)}
                placeholder='{"key": "value"}'
                multiline
                style={{ ...inputStyle, height: 80 }}
              />
            </View>
          </If>
        </Card>

        <If when={history().length > 0}>
          <View class="flex-row items-center justify-between">
            <Text class="text-xs font-semibold text-zinc-500">RECENT REQUESTS</Text>
            <Btn label="Clear" small onPress={() => void clearHistory()} />
          </View>
          <Scroll horizontal class="flex-row gap-1.5" style={{ flexGrow: 0 }}>
            <Each of={history()}>
              {(h) => (
                <View
                  onPress={() => applyHistory(h())}
                  role="button"
                  class="px-2.5 py-1.5 rounded-lg bg-zinc-900 border border-zinc-800 active:bg-zinc-800"
                >
                  <Text class="text-xs font-mono text-sky-300">{h().method}</Text>
                  <Text class="text-xs text-zinc-400">{h().url.replace(/^https?:\/\//, "")}</Text>
                </View>
              )}
            </Each>
          </Scroll>
        </If>

        <If when={result()}>
          {(r) => (
            <Card>
              <View class="flex-row items-center gap-3">
                <Text class={`text-lg font-bold font-mono ${statusColor()}`}>
                  {r().status ? `${r().status} ${r().statusText ?? ""}` : "Error"}
                </Text>
                <Text class="text-xs text-zinc-500">{r().durationMs}ms</Text>
                <If when={r().truncated}>
                  <Text class="text-xs text-amber-400">(truncated)</Text>
                </If>
              </View>
              <If when={r().error}>
                <Text class="text-sm text-red-400 mt-2">{r().error}</Text>
              </If>
              <If when={r().headers && Object.keys(r().headers!).length > 0}>
                <View class="mt-3 rounded-lg bg-zinc-900 p-3">
                  <Each of={Object.entries(r().headers ?? {})}>
                    {(h) => (
                      <Text class="text-xs font-mono text-zinc-400">
                        {h()[0]}: {h()[1]}
                      </Text>
                    )}
                  </Each>
                </View>
              </If>
              <If when={r().body}>
                <View class="mt-3 rounded-lg bg-zinc-900 p-3">
                  <Each of={(r().body ?? "").split("\n")} key="index">
                    {(line) => <Text class="text-xs font-mono text-zinc-300">{line() || " "}</Text>}
                  </Each>
                </View>
              </If>
            </Card>
          )}
        </If>
      </View>
    </Scroll>
  );
}
