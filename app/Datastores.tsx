import { Clipboard, resource, signal } from "nsh";
import { Scroll, Text, View } from "nsh";
import { api } from "./api";
import { Badge, Btn, Card, Empty, PageHeader } from "./components";

function fmtSize(bytes: number) {
  if (bytes <= 0) return "—";
  const units = ["B", "KB", "MB", "GB", "TB"];
  let v = bytes;
  let i = 0;
  while (v >= 1024 && i < units.length - 1) {
    v /= 1024;
    i++;
  }
  return `${v.toFixed(i === 0 ? 0 : 1)} ${units[i]}`;
}

export function Datastores() {
  const data = resource(() => api.hubDatastores());
  const tab = signal<"services" | "files" | "browser">("services");
  const dbPath = signal("");
  const tables = signal<{ name: string; rows: number | null }[]>([]);
  const table = signal("");
  const rows = signal<{ columns: string[]; rows: Record<string, unknown>[] } | null>(null);
  const dbErr = signal("");
  const dbBusy = signal(false);

  const services = () => data()?.services ?? [];
  const files = () => (data()?.files ?? []).filter((f) => /\.(db|sqlite|sqlite3)$/i.test(f.path));

  const pickDb = async (path: string) => {
    if (!path) return;
    dbPath.set(path);
    table.set("");
    rows.set(null);
    dbErr.set("");
    dbBusy.set(true);
    try {
      const r = await api.hubDbTables(path);
      if ("error" in r) {
        dbErr.set(r.error);
        tables.set([]);
      } else {
        tables.set(r);
      }
    } catch (e: any) {
      dbErr.set(e?.message ?? "failed");
    } finally {
      dbBusy.set(false);
    }
  };

  const pickTable = async (name: string) => {
    table.set(name);
    rows.set(null);
    try {
      const r = await api.hubDbRows(dbPath(), name);
      rows.set("error" in r ? null : r);
      if ("error" in r) dbErr.set(r.error);
    } catch {
      rows.set(null);
    }
  };

  const exportCsv = async () => {
    const r = rows();
    if (!r) return;
    const esc = (v: unknown) => {
      const s = v == null ? "" : String(v);
      return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
    };
    const csv = [
      r.columns.join(","),
      ...r.rows.map((row) => r.columns.map((c) => esc(row[c])).join(",")),
    ].join("\n");
    void Clipboard.writeText(csv).catch(() => {});
  };

  return (
    <Scroll class="flex-1 bg-zinc-950">
      <View class="p-5 gap-4" style={{ paddingTop: 24 }}>
        <PageHeader
          title="Data stores"
          subtitle="Databases and data directories found on this machine."
        />

        <View class="flex-row gap-2">
          <View
            onPress={() => tab.set("services")}
            role="button"
            class={`px-3 py-1.5 rounded-full ${tab() === "services" ? "bg-sky-600" : "bg-zinc-900 border border-zinc-800"}`}
          >
            <Text class={`text-xs ${tab() === "services" ? "text-white" : "text-zinc-400"}`}>
              Services · {services().length}
            </Text>
          </View>
          <View
            onPress={() => tab.set("files")}
            role="button"
            class={`px-3 py-1.5 rounded-full ${tab() === "files" ? "bg-sky-600" : "bg-zinc-900 border border-zinc-800"}`}
          >
            <Text class={`text-xs ${tab() === "files" ? "text-white" : "text-zinc-400"}`}>
              Data files · {files().length}
            </Text>
          </View>
          <View
            onPress={() => {
              tab.set("browser");
              if (!dbPath()) pickDb(files()[0]?.path ?? "");
            }}
            role="button"
            class={`px-3 py-1.5 rounded-full ${tab() === "browser" ? "bg-sky-600" : "bg-zinc-900 border border-zinc-800"}`}
          >
            <Text class={`text-xs ${tab() === "browser" ? "text-white" : "text-zinc-400"}`}>
              Browser
            </Text>
          </View>
        </View>

        <If when={tab() === "browser"}>
          <Card>
            <View class="gap-2">
              <Text class="text-sm font-semibold text-zinc-200">SQLite browser (read-only)</Text>
              <Scroll horizontal class="flex-row gap-1.5" style={{ flexGrow: 0 }}>
                <Each of={files()}>
                  {(f) => (
                    <View
                      onPress={() => pickDb(f().path)}
                      role="button"
                      class={`px-2.5 py-1.5 rounded-lg ${dbPath() === f().path ? "bg-sky-600" : "bg-zinc-900 border border-zinc-800"}`}
                    >
                      <Text
                        class={`text-xs font-mono ${dbPath() === f().path ? "text-white" : "text-zinc-400"}`}
                      >
                        {f().path.split(/[\\/]/).pop()}
                      </Text>
                    </View>
                  )}
                </Each>
              </Scroll>
              <If when={dbBusy()}>
                <Text class="text-xs text-zinc-500">loading…</Text>
              </If>
              <If when={dbErr()}>
                <Text class="text-xs text-red-400">{dbErr()}</Text>
              </If>
              <If when={tables().length > 0}>
                <Scroll horizontal class="flex-row gap-1.5" style={{ flexGrow: 0 }}>
                  <Each of={tables()}>
                    {(t) => (
                      <View
                        onPress={() => pickTable(t().name)}
                        role="button"
                        class={`px-2.5 py-1.5 rounded-lg ${table() === t().name ? "bg-emerald-700" : "bg-zinc-900 border border-zinc-800"}`}
                      >
                        <Text
                          class={`text-xs font-mono ${table() === t().name ? "text-white" : "text-zinc-300"}`}
                        >
                          {t().name}
                          {t().rows != null ? ` (${t().rows})` : ""}
                        </Text>
                      </View>
                    )}
                  </Each>
                </Scroll>
              </If>
            </View>
          </Card>
          <If when={rows()}>
            {(r) => (
              <Card>
                <View class="gap-1">
                  <View class="flex-row items-center gap-2">
                    <Text class="flex-1 text-xs font-semibold text-zinc-400">
                      {table()} — {r().rows.length} rows (max 100)
                    </Text>
                    <Btn label="CSV" small onPress={() => void exportCsv()} />
                  </View>
                  <Scroll horizontal>
                    <View>
                      <View class="flex-row">
                        <Each of={r().columns}>
                          {(c) => (
                            <Text
                              class="text-xs font-mono font-semibold text-sky-300 px-2 py-1 border-b border-zinc-700"
                              style={{ minWidth: 110 }}
                            >
                              {c()}
                            </Text>
                          )}
                        </Each>
                      </View>
                      <Each of={r().rows.slice(0, 50)}>
                        {(row) => (
                          <View class="flex-row">
                            <Each of={r().columns}>
                              {(c) => (
                                <Text
                                  class="text-xs font-mono text-zinc-400 px-2 py-0.5 border-b border-zinc-800/60"
                                  style={{ minWidth: 110 }}
                                >
                                  {String(row()[c()] ?? "")}
                                </Text>
                              )}
                            </Each>
                          </View>
                        )}
                      </Each>
                    </View>
                  </Scroll>
                </View>
              </Card>
            )}
          </If>
        </If>

        <If when={tab() === "services"}>
          <If when={services().length === 0}>
            <Empty
              title="No data services detected"
              hint="postgres/mysql/mongo/redis listeners and containers will show up here."
            />
          </If>
          <View class="gap-2">
            <Each of={services()}>
              {(s) => (
                <Card>
                  <View class="flex-row items-center gap-3">
                    <View class="w-9 h-9 rounded-lg bg-zinc-800 items-center justify-center">
                      <Text class="text-zinc-400">⛁</Text>
                    </View>
                    <View class="flex-1">
                      <Text class="text-sm font-semibold text-zinc-100">{s().name}</Text>
                      <Text class="text-xs text-zinc-500">
                        {s().kind} · :{s().port}
                      </Text>
                    </View>
                    <Badge status={s().running ? "running" : "stopped"} />
                  </View>
                </Card>
              )}
            </Each>
          </View>
        </If>

        <If when={tab() === "files"}>
          <If when={files().length === 0}>
            <Empty
              title="No data files found"
              hint="sqlite/db files under common app-data locations."
            />
          </If>
          <View class="gap-2">
            <Each of={files()}>
              {(f) => (
                <Card>
                  <View class="flex-row items-center gap-3">
                    <View class="flex-1">
                      <Text class="text-sm text-zinc-200 font-mono">{f().path}</Text>
                    </View>
                    <Text class="text-xs text-zinc-500 font-mono">{fmtSize(f().size)}</Text>
                  </View>
                </Card>
              )}
            </Each>
          </View>
        </If>
      </View>
    </Scroll>
  );
}
