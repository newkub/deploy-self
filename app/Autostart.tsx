import { resource, signal } from "nsh";
import { Scroll, Text, View } from "nsh";
import { api } from "./api";
import { Btn, Card, Empty, PageHeader, inputStyle } from "./components";
import { Input } from "nsh/base";

export function Autostart() {
  const q = signal("");
  const list = resource(() => api.hubAutostart());
  const services = resource(() => api.hubServices());
  const busy = signal("");
  const name = signal("");
  const command = signal("");
  const msg = signal("");

  const filtered = () => {
    const n = q().toLowerCase();
    const all = list() ?? [];
    return n
      ? all.filter((a) => a.name.toLowerCase().includes(n) || a.command.toLowerCase().includes(n))
      : all;
  };

  const autoServices = () =>
    (services() ?? []).filter(
      (s) => s.startType === "Automatic" || s.startType === "Automatic (Delayed Start)",
    ).length;
  const bootScore = () => (list() ?? []).length + autoServices();

  const remove = async (n: string, source: string) => {
    busy.set(n);
    try {
      await api.hubAutostartRemove(n, source);
      list.refetch();
    } catch {
      /* ignore */
    } finally {
      busy.set("");
    }
  };

  const add = async () => {
    if (!name().trim() || !command().trim()) {
      msg.set("name and command required");
      return;
    }
    busy.set("__add__");
    msg.set("");
    try {
      const r = await api.hubAutostartAdd(name().trim(), command().trim());
      if (r.ok) {
        name.set("");
        command.set("");
        msg.set("added to HKCU Run key");
        list.refetch();
      } else {
        msg.set(r.error ?? "failed");
      }
    } catch (e: any) {
      msg.set(e?.message ?? "failed");
    } finally {
      busy.set("");
    }
  };

  return (
    <Scroll class="flex-1 bg-zinc-950">
      <View class="p-5 gap-4" style={{ paddingTop: 24 }}>
        <PageHeader
          title="Autostart"
          subtitle={`${list()?.length ?? 0} startup entries · ${autoServices()} automatic services`}
        >
          <Btn
            label="Refresh"
            small
            onPress={() => {
              list.refetch();
              services.refetch();
            }}
          />
        </PageHeader>

        <Card>
          <View class="flex-row items-center gap-4">
            <View class="items-center">
              <Text class="text-3xl font-bold text-amber-300">{bootScore()}</Text>
              <Text class="text-xs text-zinc-500">boot items</Text>
            </View>
            <Text class="flex-1 text-xs text-zinc-500">
              Score = startup entries + automatic services. Lower is faster boot. Entries from the
              startup folder and HKLM need manual removal; HKCU registry entries can be disabled
              here.
            </Text>
          </View>
        </Card>

        <Card>
          <View class="gap-2">
            <Text class="text-sm font-semibold text-zinc-200">Add startup entry</Text>
            <Text class="text-xs text-zinc-500">
              Writes to HKCU\...\Run — runs at next login for your user.
            </Text>
            <View class="flex-row gap-2">
              <Input
                value={name()}
                onChange={({ value }) => name.set(value)}
                placeholder="name"
                style={[inputStyle, { width: 160 }]}
              />
              <Input
                value={command()}
                onChange={({ value }) => command.set(value)}
                placeholder="command or exe path"
                style={[inputStyle, { flex: 1 }]}
              />
              <Btn
                label={busy() === "__add__" ? "…" : "Add"}
                small
                kind="primary"
                disabled={busy() === "__add__"}
                onPress={() => void add()}
              />
            </View>
            <If when={msg()}>
              <Text class="text-xs text-zinc-500">{msg()}</Text>
            </If>
          </View>
        </Card>

        <Input
          value={q()}
          onChange={({ value }) => q.set(value)}
          placeholder="filter…"
          style={inputStyle}
        />
        <If when={list() && filtered().length === 0}>
          <Empty title="Nothing in autostart" />
        </If>
        <View class="gap-2">
          <Each of={filtered()}>
            {(a) => (
              <Card>
                <View class="flex-row items-center gap-3">
                  <View class="w-2 h-2 rounded-full bg-amber-400" />
                  <View class="flex-1">
                    <Text class="text-sm font-medium text-zinc-200">{a().name}</Text>
                    <Text class="text-xs text-zinc-500 mt-0.5">{a().command}</Text>
                    <Text class="text-xs text-zinc-600 mt-0.5">{a().source}</Text>
                  </View>
                  <If when={a().source.startsWith("registry:")}>
                    <Btn
                      label={busy() === a().name ? "…" : "Disable"}
                      small
                      disabled={busy() === a().name}
                      onPress={() => void remove(a().name, a().source)}
                    />
                  </If>
                </View>
              </Card>
            )}
          </Each>
        </View>
        <Text class="text-xs text-zinc-600">
          Only HKCU registry entries can be removed here. HKLM / startup folder need admin or manual
          removal.
        </Text>
      </View>
    </Scroll>
  );
}
