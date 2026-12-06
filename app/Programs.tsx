import { resource, signal } from "nsh";
import { Scroll, Text, View } from "nsh";
import { Input } from "nsh/base";
import { api } from "./api";
import { Btn, Empty, inputStyle, PageHeader } from "./components";

export function Programs() {
  const q = signal("");
  const pub = signal("");
  const sortBy = signal<"name" | "publisher">("name");
  const programs = resource(() => api.hubPrograms());
  const armed = signal("");
  const busy = signal("");
  const msg = signal("");

  const publishers = () => {
    const set = new Set((programs() ?? []).map((p) => p.publisher).filter(Boolean));
    return [...set].sort();
  };

  const filtered = () => {
    const list = [...(programs() ?? [])];
    const needle = q().toLowerCase();
    const filteredList = list.filter(
      (p) =>
        (!needle ||
          p.name.toLowerCase().includes(needle) ||
          p.version.toLowerCase().includes(needle) ||
          p.publisher.toLowerCase().includes(needle)) &&
        (!pub() || p.publisher === pub()),
    );
    filteredList.sort((a, b) =>
      sortBy() === "publisher"
        ? a.publisher.localeCompare(b.publisher) || a.name.localeCompare(b.name)
        : a.name.localeCompare(b.name),
    );
    return filteredList;
  };

  const uninstallable = (p: { uninstall: string }) => !!p.uninstall;

  const uninstall = async (name: string, uninstall: string) => {
    if (armed() !== name) {
      armed.set(name);
      return;
    }
    armed.set("");
    busy.set(name);
    msg.set("");
    try {
      await api.hubProgramUninstall(uninstall);
      msg.set(`${name}: uninstall command ran`);
      programs.refetch();
    } catch (e: any) {
      msg.set(`${name}: ${e?.message ?? "failed"}`);
    } finally {
      busy.set("");
    }
  };

  return (
    <Scroll class="flex-1 bg-zinc-950">
      <View class="p-5 gap-4" style={{ paddingTop: 24 }}>
        <PageHeader
          title="Programs"
          subtitle="Installed programs — uninstall straight from here."
        />
        <View class="flex-row gap-2 items-center">
          <View class="flex-1">
            <Input
              value={q()}
              onChange={({ value }) => q.set(value)}
              placeholder="search programs…"
              style={inputStyle}
            />
          </View>
          <Scroll horizontal class="flex-row gap-1" style={{ flexGrow: 0 }}>
            <Each of={publishers()}>
              {(p) => (
                <View
                  onPress={() => pub.set(pub() === p() ? "" : p())}
                  role="button"
                  class={`px-2.5 py-1 rounded ${pub() === p() ? "bg-sky-600" : "bg-zinc-900 border border-zinc-800"}`}
                >
                  <Text class={`text-xs ${pub() === p() ? "text-white" : "text-zinc-400"}`}>
                    {p()}
                  </Text>
                </View>
              )}
            </Each>
          </Scroll>
        </View>
        <If when={msg()}>
          <Text class="text-xs text-zinc-500">{msg()}</Text>
        </If>
        <If when={programs() && filtered().length === 0}>
          <Empty title="No programs found" />
        </If>
        <View class="rounded-xl border border-zinc-800 overflow-hidden">
          <View class="flex-row bg-zinc-900 px-4 py-2 border-b border-zinc-800">
            <Text class="flex-2 text-xs font-semibold text-zinc-500">NAME</Text>
            <Text class="flex-1 text-xs font-semibold text-zinc-500">VERSION</Text>
            <Text class="flex-2 text-xs font-semibold text-zinc-500">PUBLISHER</Text>
            <Text class="w-20" />
          </View>
          <Each of={filtered()}>
            {(p) => (
              <View class="flex-row px-4 py-2 border-b border-zinc-800/50 items-center">
                <Text class="flex-2 text-sm text-zinc-200">{p().name}</Text>
                <Text class="flex-1 text-sm text-zinc-400 font-mono">{p().version}</Text>
                <Text class="flex-2 text-xs text-zinc-500">{p().publisher}</Text>
                <View class="w-20 items-end">
                  <View class="flex-row gap-1 items-center">
                    <If when={!!p().location}>
                      <Btn
                        label="Dir"
                        small
                        kind="ghost"
                        onPress={() => void api.hubFsReveal(p().location).catch(() => {})}
                      />
                    </If>
                    <If when={uninstallable(p())}>
                      <Btn
                        label={
                          armed() === p().name ? "Sure?" : busy() === p().name ? "…" : "Uninstall"
                        }
                        small
                        kind={armed() === p().name ? "danger" : "ghost"}
                        disabled={busy() === p().name}
                        onPress={() => void uninstall(p().name, p().uninstall)}
                      />
                    </If>
                  </View>
                </View>
              </View>
            )}
          </Each>
        </View>
        <Text class="text-xs text-zinc-600">
          {filtered().length} programs · click Uninstall twice to confirm
        </Text>
      </View>
    </Scroll>
  );
}
