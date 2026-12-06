import { resource, signal } from "nsh";
import { Scroll, Text, View } from "nsh";
import { openUrl } from "nsh";
import { Input } from "nsh/base";
import { api } from "./api";
import { Btn, Card, Empty, inputStyle, PageHeader } from "./components";

export function Tunnels() {
  const list = resource(() => api.hubTunnels());
  const active = resource(() => api.hubTunnelsActive());
  const port = signal("");
  const busy = signal(false);
  const msg = signal("");

  const expose = async () => {
    const p = Number(port());
    if (!p || busy()) return;
    busy.set(true);
    msg.set("");
    try {
      const r = await api.hubTunnelExpose(p);
      if (r.ok) {
        msg.set("tunnel starting — URL appears below in a few seconds");
        port.set("");
      } else {
        msg.set(r.error ?? "failed");
      }
      active.refetch();
    } catch (e: any) {
      msg.set(e?.message ?? "failed");
    } finally {
      busy.set(false);
    }
  };

  const stop = async (id: string) => {
    await api.hubTunnelStop(id).catch(() => {});
    active.refetch();
  };

  return (
    <Scroll class="flex-1 bg-zinc-950">
      <View class="p-5 gap-4" style={{ paddingTop: 24 }}>
        <PageHeader
          title="Tunnels"
          subtitle="Expose a local port to the internet with a quick cloudflared tunnel."
        />

        <Card>
          <View class="gap-2">
            <Text class="text-sm font-semibold text-zinc-200">Expose port</Text>
            <Text class="text-xs text-zinc-500">
              Starts `cloudflared tunnel --url http://localhost:PORT` and shows the public
              trycloudflare.com URL.
            </Text>
            <View class="flex-row gap-2 items-center">
              <View class="flex-1">
                <Input
                  value={port()}
                  onChange={({ value }) => port.set(value.replace(/[^0-9]/g, ""))}
                  placeholder="localhost port, e.g. 3100"
                  keyboardType="number-pad"
                  style={inputStyle}
                />
              </View>
              <Btn
                label={busy() ? "…" : "Expose"}
                kind="primary"
                small
                disabled={busy() || !port()}
                onPress={() => void expose()}
              />
            </View>
            <If when={msg()}>
              <Text class="text-xs text-zinc-500">{msg()}</Text>
            </If>
          </View>
        </Card>

        <If when={(active() ?? []).length > 0}>
          <Text class="text-xs font-semibold text-zinc-500">ACTIVE TUNNELS</Text>
          <View class="gap-2">
            <Each of={active() ?? []}>
              {(t) => (
                <Card>
                  <View class="flex-row items-center gap-3">
                    <View class="w-2 h-2 rounded-full bg-emerald-400" />
                    <View class="flex-1">
                      <Text class="text-sm font-medium text-zinc-200">localhost:{t().port}</Text>
                      <Text class="text-xs font-mono text-zinc-500 mt-0.5">
                        {t().url ?? "starting… (URL appears once cloudflared connects)"}
                      </Text>
                    </View>
                    <If when={t().url}>
                      {(u) => (
                        <Btn label="Open ↗" small onPress={() => void openUrl(String(u()))} />
                      )}
                    </If>
                    <Btn label="Stop" small onPress={() => void stop(t().id)} />
                  </View>
                </Card>
              )}
            </Each>
          </View>
        </If>

        <Text class="text-xs font-semibold text-zinc-500">TUNNEL TOOLS</Text>
        <View class="gap-3">
          <Each of={list() ?? []}>
            {(t) => (
              <Card>
                <View class="flex-row items-center gap-3">
                  <View
                    class={`w-2.5 h-2.5 rounded-full ${t().installed ? "bg-emerald-400" : "bg-zinc-600"}`}
                  />
                  <View class="flex-1">
                    <Text class="text-sm font-semibold text-zinc-100">{t().name}</Text>
                    <Text class="text-xs font-mono text-zinc-500 mt-0.5">{t().command}</Text>
                  </View>
                  <Text
                    class={`text-xs font-medium ${t().installed ? "text-emerald-400" : "text-zinc-600"}`}
                  >
                    {t().installed ? "installed" : "not found"}
                  </Text>
                </View>
              </Card>
            )}
          </Each>
        </View>
        <If when={(list() ?? []).length === 0}>
          <Empty title="No tunnel tools" />
        </If>
        <Card>
          <View class="gap-1">
            <Text class="text-sm font-semibold text-zinc-200">Usage</Text>
            <Text class="text-xs text-zinc-400 font-mono">
              {"cloudflared tunnel --url http://localhost:PORT\nngrok http PORT"}
            </Text>
            <Text class="text-xs text-zinc-600">
              For HTTPS on your own machine, portless already gives https://&lt;app&gt;.localhost to
              every deployed app — tunnels are for sharing outside your network.
            </Text>
          </View>
        </Card>
      </View>
    </Scroll>
  );
}
