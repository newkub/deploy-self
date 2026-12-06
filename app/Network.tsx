import { resource, signal } from "nsh";
import { Scroll, Text, View } from "nsh";
import { api } from "./api";
import { Btn, Card, Empty, PageHeader } from "./components";

export function Network() {
  const adapters = resource(() => api.hubNetwork());
  const machine = resource(() => api.hubMachine());
  const flushing = signal(false);
  const flushMsg = signal("");

  const flush = async () => {
    if (flushing()) return;
    flushing.set(true);
    flushMsg.set("");
    try {
      const r = await api.hubFlushDns();
      flushMsg.set(r.ok ? "DNS cache flushed" : r.out || "flush failed");
    } catch (e: any) {
      flushMsg.set(e?.message ?? "flush failed");
    }
    flushing.set(false);
  };

  return (
    <Scroll class="flex-1 bg-zinc-950">
      <View class="p-5 gap-4" style={{ paddingTop: 24 }}>
        <PageHeader title="Network" subtitle="Adapters, IP addresses, gateways and DNS.">
          <Btn label="Flush DNS" small disabled={flushing()} onPress={() => void flush()} />
          <Btn label="Refresh" small onPress={() => adapters.refetch()} />
        </PageHeader>
        <If when={flushMsg()}>
          <Text class="text-xs text-zinc-500">{flushMsg()}</Text>
        </If>

        <If when={machine()}>
          {(m) => (
            <Card>
              <View class="gap-1">
                <Text class="text-sm font-semibold text-zinc-200">This machine</Text>
                <Text class="text-xs text-zinc-400">{m().model}</Text>
                <Text class="text-xs text-zinc-500">
                  {m().cpu} · {m().cores}c/{m().threads}t · {m().ramGb}GB RAM ({m().ramModules}{" "}
                  modules)
                </Text>
                <Text class="text-xs text-zinc-500">
                  {m().os} build {m().osBuild}
                </Text>
                <If when={m().gpu.length > 0}>
                  <Text class="text-xs text-zinc-500">GPU: {m().gpu.join(", ")}</Text>
                </If>
              </View>
            </Card>
          )}
        </If>

        <If when={adapters() && (adapters() ?? []).length === 0}>
          <Empty title="No adapter data" hint="Get-NetAdapter returned nothing." />
        </If>

        <View class="gap-3">
          <Each of={adapters() ?? []}>
            {(a) => (
              <Card>
                <View class="gap-2">
                  <View class="flex-row items-center gap-2">
                    <View
                      class={`w-2 h-2 rounded-full ${a().status === "Up" ? "bg-emerald-400" : "bg-zinc-600"}`}
                    />
                    <Text class="text-sm font-semibold text-zinc-100">{a().name}</Text>
                    <Text class="text-xs text-zinc-500">
                      {a().status} · {a().linkSpeed}
                    </Text>
                  </View>
                  <Text class="text-xs text-zinc-500">{a().description}</Text>
                  <If when={a().ipv4.length > 0}>
                    <View class="gap-0.5">
                      <Each of={a().ipv4}>
                        {(ip) => <Text class="text-xs font-mono text-sky-300">IPv4 {ip()}</Text>}
                      </Each>
                    </View>
                  </If>
                  <If when={a().gateway.length > 0}>
                    <Text class="text-xs font-mono text-zinc-500">GW {a().gateway.join(", ")}</Text>
                  </If>
                  <If when={a().dns.length > 0}>
                    <Text class="text-xs font-mono text-zinc-600">DNS {a().dns.join(", ")}</Text>
                  </If>
                </View>
              </Card>
            )}
          </Each>
        </View>
      </View>
    </Scroll>
  );
}
