import { Overlay, resource, signal } from "nsh";
import { Scroll, Text, View } from "nsh";
import { api } from "./api";
import { Btn, Card, Empty, PageHeader } from "./components";
import { Input } from "nsh/base";
import { inputStyle } from "./components";

type EnvFile = { file: string; path: string; keys: { key: string; value: string; line: number }[] };

export function Env() {
  const projects = resource(() => api.hubProjects());
  const selected = signal("");
  const env = resource(() =>
    selected() ? api.hubEnv(selected()) : Promise.resolve([] as EnvFile[] | { error: string }),
  );
  const q = signal("");
  const editing = signal<{ file: string; key: string; value: string } | null>(null);
  const newKey = signal("");
  const newVal = signal("");
  const newFile = signal(".env");
  const busy = signal(false);
  const msg = signal("");

  const files = () => (env() && Array.isArray(env()!) ? (env() as EnvFile[]) : []);
  const err = () => (env() && !Array.isArray(env()!) ? (env() as { error: string }).error : null);

  const pick = (path: string) => {
    selected.set(path);
    env.refetch();
  };

  const filteredProjects = () => {
    const n = q().toLowerCase();
    const all = projects() ?? [];
    return n
      ? all.filter((p) => p.name.toLowerCase().includes(n) || p.path.toLowerCase().includes(n))
      : all;
  };

  const save = async () => {
    const e = editing();
    if (!e || !selected()) return;
    busy.set(true);
    try {
      await api.hubEnvSet(selected(), e.file, e.key, e.value);
      editing.set(null);
      env.refetch();
    } finally {
      busy.set(false);
    }
  };

  const del = async (file: string, key: string) => {
    if (!selected()) return;
    busy.set(true);
    try {
      await api.hubEnvDelete(selected(), file, key);
      env.refetch();
    } finally {
      busy.set(false);
    }
  };

  const add = async () => {
    if (!selected() || !newKey().trim()) return;
    busy.set(true);
    try {
      await api.hubEnvSet(selected(), newFile(), newKey().trim(), newVal());
      newKey.set("");
      newVal.set("");
      env.refetch();
    } finally {
      busy.set(false);
    }
  };

  const toVault = async (key: string, value: string) => {
    if (!value || busy()) return;
    busy.set(true);
    msg.set("");
    try {
      const safe = key.toUpperCase().replace(/[^A-Z0-9_]/g, "_");
      await api.hubSecretSet(safe, value);
      msg.set(`${safe} saved to vault`);
    } catch (e: any) {
      msg.set(e?.message ?? "vault save failed");
    } finally {
      busy.set(false);
    }
  };

  return (
    <Scroll class="flex-1 bg-zinc-950">
      <View class="p-5 gap-4" style={{ paddingTop: 24 }}>
        <PageHeader
          title="Env files"
          subtitle="View and edit .env files inside your scanned projects."
        />

        <If when={!selected()}>
          <>
            <Input
              value={q()}
              onChange={({ value }) => q.set(value)}
              placeholder="filter projects…"
              style={inputStyle}
            />
            <View class="gap-2">
              <Each of={filteredProjects()}>
                {(p) => (
                  <Card onPress={() => pick(p().path)}>
                    <View class="flex-row items-center gap-3">
                      <View class="flex-1">
                        <Text class="text-sm font-semibold text-zinc-100">{p().name}</Text>
                        <Text class="text-xs text-zinc-500 font-mono mt-0.5">{p().path}</Text>
                      </View>
                      <Text class="text-xs text-zinc-500">{p().stack}</Text>
                    </View>
                  </Card>
                )}
              </Each>
            </View>
          </>
        </If>

        <If when={selected()}>
          <>
            <View class="flex-row items-center gap-2">
              <Btn
                label="← Projects"
                small
                onPress={() => {
                  selected.set("");
                }}
              />
              <Text class="text-sm text-zinc-400 flex-1">{selected()}</Text>
            </View>
            <If when={msg()}>
              <Text class="text-xs text-emerald-400">{msg()}</Text>
            </If>

            <If when={err()}>
              <Card>
                <Text class="text-sm text-amber-400">{err()}</Text>
              </Card>
            </If>

            <If when={files().length === 0 && !err()}>
              <Empty
                title="No .env files"
                hint="This project has no .env, .env.local, .env.development, .env.production or .env.test at its root."
              />
            </If>

            <Each of={files()}>
              {(f) => (
                <Card>
                  <View class="gap-2">
                    <Text class="text-xs font-mono font-semibold text-zinc-400">{f().file}</Text>
                    <Each of={f().keys}>
                      {(k) => (
                        <View class="flex-row items-center gap-2 py-1 border-b border-zinc-800/40">
                          <Text class="text-xs font-mono text-sky-300 w-40">{k().key}</Text>
                          <Text class="flex-1 text-xs font-mono text-zinc-400">
                            {k().value || "∅"}
                          </Text>
                          <Btn
                            label="Edit"
                            small
                            onPress={() =>
                              editing.set({ file: f().file, key: k().key, value: k().value })
                            }
                          />
                          <Btn
                            label="→Vault"
                            small
                            onPress={() => void toVault(k().key, k().value)}
                            disabled={busy() || !k().value}
                          />
                          <Btn
                            label="Del"
                            small
                            onPress={() => void del(f().file, k().key)}
                            disabled={busy()}
                          />
                        </View>
                      )}
                    </Each>
                    <If when={f().keys.length === 0}>
                      <Text class="text-xs text-zinc-600">no keys</Text>
                    </If>
                  </View>
                </Card>
              )}
            </Each>

            <Card>
              <View class="gap-2">
                <Text class="text-sm font-semibold text-zinc-200">Add key</Text>
                <View class="flex-row gap-2">
                  <Input
                    value={newFile()}
                    onChange={({ value }) => newFile.set(value)}
                    placeholder=".env"
                    style={[inputStyle, { width: 90 }]}
                  />
                  <Input
                    value={newKey()}
                    onChange={({ value }) => newKey.set(value)}
                    placeholder="KEY"
                    style={[inputStyle, { flex: 1 }]}
                  />
                  <Input
                    value={newVal()}
                    onChange={({ value }) => newVal.set(value)}
                    placeholder="value"
                    style={[inputStyle, { flex: 1 }]}
                  />
                  <Btn
                    label="Add"
                    small
                    kind="primary"
                    disabled={busy()}
                    onPress={() => void add()}
                  />
                </View>
              </View>
            </Card>
          </>
        </If>

        <If when={editing()}>
          {(e) => (
            <Overlay class="bg-black/60">
              <View class="flex-1 items-center justify-center p-6">
                <Card class="w-full max-w-md">
                  <View class="gap-3">
                    <Text class="text-sm font-semibold text-zinc-200">Edit {e().key}</Text>
                    <Text class="text-xs text-zinc-500 font-mono">{e().file}</Text>
                    <Input
                      value={e().value}
                      onChange={({ value }) => editing.set({ ...e(), value })}
                      multiline
                      style={[inputStyle, { minHeight: 60 }]}
                    />
                    <View class="flex-row gap-2 justify-end">
                      <Btn label="Cancel" small onPress={() => editing.set(null)} />
                      <Btn
                        label={busy() ? "…" : "Save"}
                        small
                        kind="primary"
                        disabled={busy()}
                        onPress={() => void save()}
                      />
                    </View>
                  </View>
                </Card>
              </View>
            </Overlay>
          )}
        </If>
      </View>
    </Scroll>
  );
}
