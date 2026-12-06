import { resource, signal } from "nsh";
import { Scroll, Text, View } from "nsh";
import { openUrl } from "nsh";
import { api } from "./api";
import { Btn, Card, Empty, PageHeader } from "./components";
import { Input } from "nsh/base";
import { inputStyle } from "./components";

export function Aliases() {
  const list = resource(() => api.hubAliases());
  const name = signal("");
  const port = signal("");
  const busy = signal(false);
  const msg = signal("");

  const add = async () => {
    const p = Number(port());
    if (!name().trim() || !p) {
      msg.set("name and port required");
      return;
    }
    busy.set(true);
    msg.set("");
    try {
      const r = await api.hubAliasAdd(name().trim(), p);
      if (r.ok) {
        name.set("");
        port.set("");
        msg.set("added");
        list.refetch();
      } else {
        msg.set(r.error ?? "failed");
      }
    } catch (e: any) {
      msg.set(e?.message ?? "failed");
    } finally {
      busy.set(false);
    }
  };

  const remove = async (n: string) => {
    busy.set(true);
    try {
      await api.hubAliasRemove(n);
      list.refetch();
    } catch {
      /* ignore */
    } finally {
      busy.set(false);
    }
  };

  return (
    <Scroll class="flex-1 bg-zinc-950">
      <View class="p-5 gap-4" style={{ paddingTop: 24 }}>
        <PageHeader
          title="URL aliases"
          subtitle="portless routes — give any localhost port a stable https://name.localhost URL."
        >
          <Btn label="Refresh" small onPress={() => list.refetch()} />
        </PageHeader>

        <Card>
          <View class="gap-2">
            <Text class="text-sm font-semibold text-zinc-200">New alias</Text>
            <View class="flex-row gap-2 items-center">
              <Input
                value={name()}
                onChange={({ value }) => name.set(value)}
                placeholder="name (e.g. api)"
                style={[inputStyle, { flex: 1 }]}
              />
              <Input
                value={port()}
                onChange={({ value }) => port.set(value)}
                placeholder="port"
                style={[inputStyle, { width: 90 }]}
              />
              <Btn
                label={busy() ? "…" : "Add"}
                small
                kind="primary"
                disabled={busy()}
                onPress={() => void add()}
              />
            </View>
            <If when={msg()}>
              <Text class="text-xs text-zinc-500">{msg()}</Text>
            </If>
          </View>
        </Card>

        <If when={list() && (list() ?? []).length === 0}>
          <Empty
            title="No aliases"
            hint="Deployed apps get aliases automatically. Add one above for any port."
          />
        </If>

        <View class="gap-2">
          <Each of={list() ?? []}>
            {(a) => (
              <Card>
                <View class="flex-row items-center gap-3">
                  <View class="w-2.5 h-2.5 rounded-full bg-emerald-400" />
                  <View class="flex-1">
                    <Text class="text-sm font-semibold text-zinc-100">{a().name}.localhost</Text>
                    <Text class="text-xs text-zinc-500 font-mono mt-0.5">
                      → localhost:{a().port}
                    </Text>
                  </View>
                  <Btn label="Open ↗" small onPress={() => void openUrl(a().url)} />
                  <Btn
                    label="Remove"
                    small
                    disabled={busy()}
                    onPress={() => void remove(a().name)}
                  />
                </View>
              </Card>
            )}
          </Each>
        </View>
      </View>
    </Scroll>
  );
}
