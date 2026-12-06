import { resource, signal } from "nsh";
import { Scroll, Text, View } from "nsh";
import { api } from "./api";
import { Card, Empty, PageHeader } from "./components";

export function Tunnels() {
  const list = resource(() => api.hubTunnels());

  return (
    <Scroll class="flex-1 bg-zinc-950">
      <View class="p-5 gap-4" style={{ paddingTop: 24 }}>
        <PageHeader
          title="Tunnels"
          subtitle="Tunnel CLIs detected on this machine — expose local ports to the internet."
        />
        <View class="gap-3">
          <Each of={list() ?? []}>
            {(t) => (
              <Card>
                <View class="flex-row items-center gap-3">
                  <View class={`w-2.5 h-2.5 rounded-full ${t().installed ? "bg-emerald-400" : "bg-zinc-600"}`} />
                  <View class="flex-1">
                    <Text class="text-sm font-semibold text-zinc-100">{t().name}</Text>
                    <Text class="text-xs font-mono text-zinc-500 mt-0.5">{t().command}</Text>
                  </View>
                  <Text class={`text-xs font-medium ${t().installed ? "text-emerald-400" : "text-zinc-600"}`}>
                    {t().installed ? "installed" : "not found"}
                  </Text>
                </View>
              </Card>
            )}
          </Each>
        </View>
        <Card>
          <View class="gap-1">
          <Text class="text-sm font-semibold text-zinc-200">Usage</Text>
          <Text class="text-xs text-zinc-400 font-mono">
            {"cloudflared tunnel --url http://localhost:PORT\nngrok http PORT"}
          </Text>
          <Text class="text-xs text-zinc-600">
            For HTTPS on your own machine, portless already gives https://&lt;app&gt;.localhost to every deployed app — tunnels are for sharing outside your network.
          </Text>
          </View>
        </Card>
      </View>
    </Scroll>
  );
}
