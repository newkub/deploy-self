import { mount, resource } from "nsh";
import { Scroll, Text, View } from "nsh";
import { api } from "./api";
import { appSlug, go, initRouter, screen, type Screen } from "./nav";
import { Dashboard } from "./Dashboard";
import { Catalog } from "./Catalog";
import { Deploy } from "./Deploy";
import { AppDetailScreen } from "./AppDetail";
import { Settings } from "./Settings";

const NAV: { icon: string; label: string; s: Screen }[] = [
  { icon: "◈", label: "Dashboard", s: { name: "dashboard" } },
  { icon: "▦", label: "Catalog", s: { name: "catalog" } },
  { icon: "＋", label: "Deploy", s: { name: "deploy" } },
  { icon: "⚙", label: "Settings", s: { name: "settings" } },
];

function Sidebar() {
  const apps = resource(() => api.apps());
  const running = () => (apps() ?? []).filter((a) => a.status === "running").length;
  const total = () => (apps() ?? []).length;

  return (
    <View class="w-60 bg-zinc-900 border-r border-zinc-800 flex-col">
      {/* brand */}
      <View onPress={() => go({ name: "dashboard" })} role="button" class="flex-row items-center px-5 pt-5 pb-4 active:opacity-70">
        <View class="w-9 h-9 rounded-xl bg-sky-600 items-center justify-center mr-3">
          <Text class="text-white text-lg font-black">d</Text>
        </View>
        <View>
          <Text class="text-base font-bold text-zinc-50 leading-4">deploy-self</Text>
          <Text class="text-xs text-zinc-500">self-hosted, minus the pain</Text>
        </View>
      </View>

      {/* primary nav */}
      <View class="px-3 gap-1">
        <Each of={NAV}>
          {(it) => {
            const active = () => screen().name === it().s.name;
            return (
              <View
                onPress={() => go(it().s)}
                role="button"
                class={`flex-row items-center px-3 py-2 rounded-lg ${active() ? "bg-sky-500/10" : "active:bg-zinc-800"}`}
              >
                <Text class={`text-base w-6 ${active() ? "text-sky-400" : "text-zinc-500"}`}>{it().icon}</Text>
                <Text class={`text-sm ${active() ? "text-sky-300 font-semibold" : "text-zinc-400"}`}>{it().label}</Text>
                <If when={active()}>
                  <View class="flex-1" />
                  <View class="w-1.5 h-1.5 rounded-full bg-sky-400" />
                </If>
              </View>
            );
          }}
        </Each>
      </View>

      {/* deployed apps quick list */}
      <If when={total() > 0}>
        <View class="flex-1 mt-6 px-3">
          <Text class="text-xs font-semibold text-zinc-600 uppercase tracking-wider px-3 mb-2">
            Apps · {running()}/{total()}
          </Text>
          <Scroll class="flex-1">
            <View class="gap-0.5">
              <Each of={apps() ?? []}>
                {(a) => {
                  const active = () => screen().name === "app" && appSlug() === a().id;
                  const dot =
                    a().status === "running" ? "#34d399" : a().status === "failed" ? "#f87171" : a().status === "deploying" ? "#fbbf24" : "#52525b";
                  return (
                    <View
                      onPress={() => go({ name: "app", slug: a().id })}
                      role="button"
                      class={`flex-row items-center px-3 py-1.5 rounded-lg ${active() ? "bg-zinc-800" : "active:bg-zinc-800/60"}`}
                    >
                      <View style={{ width: 7, height: 7, borderRadius: 4, backgroundColor: dot, marginRight: 8 }} />
                      <Text class={`flex-1 text-sm ${active() ? "text-zinc-100" : "text-zinc-400"}`}>
                        {a().name}
                      </Text>
                      <Text class="text-xs text-zinc-600">:{a().port}</Text>
                    </View>
                  );
                }}
              </Each>
            </View>
          </Scroll>
        </View>
      </If>

      {/* footer */}
      <View class="px-5 py-4 border-t border-zinc-800/60">
        <Text class="text-xs text-zinc-600">localhost:7400</Text>
      </View>
    </View>
  );
}

function Content() {
  return (
    <View class="flex-1">
      <If when={screen().name === "dashboard"}>
        <Dashboard />
      </If>
      <If when={screen().name === "catalog"}>
        <Catalog />
      </If>
      <If when={screen().name === "deploy"}>
        <Deploy />
      </If>
      <If when={screen().name === "settings"}>
        <Settings />
      </If>
      <If when={screen().name === "app"}>
        <AppDetailScreen slug={appSlug()} />
      </If>
    </View>
  );
}

function Shell() {
  return (
    <View class="flex-1 flex-row bg-zinc-950">
      <Sidebar />
      <Content />
    </View>
  );
}

initRouter();
mount(Shell);
