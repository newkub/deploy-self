import { Clipboard, effect, mount, Notifications, Overlay, openUrl, resource, signal } from "nsh";
import { keymap } from "nsh";
import { Scroll, Text, View, WebView } from "nsh";
import { Input } from "nsh/base";
import { api } from "./api";
import {
  NAV_GROUPS,
  allNavItems,
  appSlug,
  customTabs,
  go,
  hiddenTabs,
  initRouter,
  isActiveItem,
  loadNavPrefs,
  screen,
  type CustomTab,
} from "./nav";
import { loadSectionPrefs } from "./sections";
import { Dashboard } from "./Dashboard";
import { Marketplace } from "./Marketplace";
import { Projects } from "./Projects";
import { Git } from "./Git";
import { NetOps, Expose, SysView } from "./Merged";
import { Env } from "./Env";
import { Processes } from "./Processes";
import { Containers } from "./Containers";
import { Monitor } from "./Monitor";
import { Autostart } from "./Autostart";
import { Programs } from "./Programs";
import { Datastores } from "./Datastores";
import { Files } from "./Files";
import { Logs } from "./Logs";
import { Github } from "./Github";
import { Vault } from "./Vault";
import { ClipboardTab } from "./Clipboard";
import { Terminal } from "./Terminal";
import { Playground } from "./Playground";
import { Cleanup } from "./Cleanup";
import { Chat } from "./Chat";
import { Settings } from "./Settings";
import { AppDetailScreen } from "./AppDetail";

const GLYPHS: Record<string, string> = {
  activity: "◈",
  package: "▦",
  "folder-git-2": "⌥",
  "git-branch": "⑂",
  bot: "✦",
  network: "⇄",
  cpu: "◉",
  box: "▣",
  clock: "◷",
  power: "⏻",
  "layout-grid": "⊞",
  folder: "▤",
  database: "⛁",
  terminal: "›_",
  github: "GH",
  share: "↗",
  key: "⚿",
  clipboard: "⧉",
  globe: "◎",
  link: "🔗",
  "file-text": "≡",
  "hard-drive": "▭",
  settings: "⚙",
  "external-link": "↗",
};

function glyph(name: string) {
  return GLYPHS[name] ?? "•";
}

function NavButton(props: { icon: string; label: string; active: boolean; onPress: () => void }) {
  return (
    <View
      onPress={props.onPress}
      role="button"
      class={`flex-row items-center px-3 py-2 rounded-lg ${props.active ? "bg-sky-500/10" : "active:bg-zinc-800"}`}
    >
      <Text class={`text-base w-6 ${props.active ? "text-sky-400" : "text-zinc-500"}`}>
        {glyph(props.icon)}
      </Text>
      <Text class={`text-sm ${props.active ? "text-sky-300 font-semibold" : "text-zinc-400"}`}>
        {props.label}
      </Text>
      <If when={props.active}>
        <View class="flex-1" />
        <View class="w-1.5 h-1.5 rounded-full bg-sky-400" />
      </If>
    </View>
  );
}

function Sidebar() {
  const apps = resource(() => api.apps());
  const running = () => (apps() ?? []).filter((a) => a.status === "running").length;
  const total = () => (apps() ?? []).length;
  const hidden = signal<Set<string>>(new Set());
  const custom = signal<CustomTab[]>([]);

  const applyPrefs = () => {
    hidden.set(hiddenTabs());
    custom.set(customTabs());
    void loadSectionPrefs();
  };
  void loadNavPrefs().then(applyPrefs);

  // settings page calls this after changing nav prefs
  try {
    (globalThis as unknown as { __mcRefreshNav?: () => void }).__mcRefreshNav = applyPrefs;
  } catch {
    /* non-web target */
  }

  const groups = () =>
    NAV_GROUPS.map((g) => ({
      ...g,
      items: g.items.filter((i) => !hidden().has(i.screen.name)),
    })).filter((g) => g.items.length > 0);

  const embedActive = () => {
    const s = screen();
    return s.name === "embed" ? s : null;
  };

  return (
    <View class="w-60 bg-zinc-900 border-r border-zinc-800 flex-col">
      {/* brand */}
      <View
        onPress={() => go({ name: "dashboard" })}
        role="button"
        class="flex-row items-center px-5 pt-5 pb-4 active:opacity-70"
      >
        <View class="w-9 h-9 rounded-xl bg-sky-600 items-center justify-center mr-3">
          <Text class="text-white text-lg font-black">m</Text>
        </View>
        <View>
          <Text class="text-base font-bold text-zinc-50 leading-4">my-computer</Text>
          <Text class="text-xs text-zinc-500">your machine, in the browser</Text>
        </View>
      </View>

      {/* primary nav */}
      <Scroll class="flex-1">
        <View class="px-3 gap-1">
          <Each of={groups()}>
            {(g) => (
              <View>
                <If when={g().title}>
                  <Text class="text-xs font-semibold text-zinc-600 uppercase tracking-wider px-3 mt-4 mb-1">
                    {g().title}
                  </Text>
                </If>
                <Each of={g().items}>
                  {(it) => (
                    <NavButton
                      icon={it().icon}
                      label={it().label}
                      active={isActiveItem(screen(), it())}
                      onPress={() => go(it().screen)}
                    />
                  )}
                </Each>
              </View>
            )}
          </Each>

          {/* custom tabs */}
          <If when={custom().length > 0}>
            <Text class="text-xs font-semibold text-zinc-600 uppercase tracking-wider px-3 mt-4 mb-1">
              Custom
            </Text>
            <Each of={custom()}>
              {(tab) => (
                <NavButton
                  icon={tab().icon ?? "external-link"}
                  label={tab().label}
                  active={embedActive()?.label === tab().label}
                  onPress={() => go({ name: "embed", url: tab().url, label: tab().label })}
                />
              )}
            </Each>
          </If>
        </View>

        {/* deployed apps quick list */}
        <If when={total() > 0}>
          <View class="px-3 mt-6">
            <Text class="text-xs font-semibold text-zinc-600 uppercase tracking-wider px-3 mb-2">
              Apps · {running()}/{total()}
            </Text>
            <View class="gap-0.5">
              <Each of={apps() ?? []}>
                {(a) => {
                  const active = () => screen().name === "app" && appSlug() === a().id;
                  const dot =
                    a().status === "running"
                      ? "#34d399"
                      : a().status === "failed"
                        ? "#f87171"
                        : a().status === "deploying"
                          ? "#fbbf24"
                          : "#52525b";
                  return (
                    <View
                      onPress={() => go({ name: "app", slug: a().id })}
                      role="button"
                      class={`flex-row items-center px-3 py-1.5 rounded-lg ${active() ? "bg-zinc-800" : "active:bg-zinc-800/60"}`}
                    >
                      <View
                        style={{
                          width: 7,
                          height: 7,
                          borderRadius: 4,
                          backgroundColor: dot,
                          marginRight: 8,
                        }}
                      />
                      <Text
                        class={`flex-1 text-sm ${active() ? "text-zinc-100" : "text-zinc-400"}`}
                      >
                        {a().name}
                      </Text>
                      <Text class="text-xs text-zinc-600">:{a().port}</Text>
                    </View>
                  );
                }}
              </Each>
            </View>
          </View>
        </If>
      </Scroll>

      {/* footer */}
      <View class="px-5 py-4 border-t border-zinc-800/60">
        <Text class="text-xs text-zinc-600">my-computer · localhost:7400 · computer.localhost</Text>
      </View>
    </View>
  );
}

function EmbedScreen(props: { url: string; label: string }) {
  const goBack = () => go({ name: "dashboard" });
  return (
    <View class="flex-1">
      <View class="flex-row items-center gap-3 px-5 py-3 border-b border-zinc-800/60">
        <View onPress={goBack} role="button" class="px-2 py-1 rounded-md active:bg-zinc-800">
          <Text class="text-zinc-400 text-sm">← back</Text>
        </View>
        <Text class="text-sm font-semibold text-zinc-200">{props.label}</Text>
        <Text class="text-xs text-zinc-600 flex-1">{props.url}</Text>
      </View>
      <WebView src={props.url} class="flex-1" style={{ flex: 1 }} />
    </View>
  );
}

function Content() {
  return (
    <View class="flex-1">
      <If when={screen().name === "dashboard"}>
        <Dashboard />
      </If>
      <If when={screen().name === "marketplace"}>
        <Marketplace />
      </If>
      <If when={screen().name === "projects"}>
        <Projects />
      </If>
      <If when={screen().name === "git"}>
        <Git />
      </If>
      <If when={screen().name === "netops"}>
        <NetOps />
      </If>
      <If when={screen().name === "expose"}>
        <Expose />
      </If>
      <If when={screen().name === "sysview"}>
        <SysView />
      </If>
      <If when={screen().name === "env"}>
        <Env />
      </If>
      <If when={screen().name === "processes"}>
        <Processes />
      </If>
      <If when={screen().name === "containers"}>
        <Containers />
      </If>
      <If when={screen().name === "monitor"}>
        <Monitor />
      </If>
      <If when={screen().name === "autostart"}>
        <Autostart />
      </If>
      <If when={screen().name === "programs"}>
        <Programs />
      </If>
      <If when={screen().name === "datastores"}>
        <Datastores />
      </If>
      <If when={screen().name === "files"}>
        <Files />
      </If>
      <If when={screen().name === "logs"}>
        <Logs />
      </If>
      <If when={screen().name === "github"}>
        <Github />
      </If>
      <If when={screen().name === "vault"}>
        <Vault />
      </If>
      <If when={screen().name === "clipboard"}>
        <ClipboardTab />
      </If>
      <If when={screen().name === "terminal"}>
        <Terminal />
      </If>
      <If when={screen().name === "playground"}>
        <Playground />
      </If>
      <If when={screen().name === "cleanup"}>
        <Cleanup />
      </If>
      <If when={screen().name === "chat"}>
        <Chat />
      </If>
      <If when={screen().name === "settings"}>
        <Settings />
      </If>
      <If when={screen().name === "embed"}>
        <EmbedScreen
          url={(screen() as { url: string }).url}
          label={(screen() as { label: string }).label}
        />
      </If>
      <If when={screen().name === "app"}>
        <AppDetailScreen slug={appSlug()} />
      </If>
    </View>
  );
}

type PaletteItem = { label: string; hint: string; run: () => void };

function Palette() {
  const open = signal(false);
  const q = signal("");
  const searchHits = signal<{ path: string; line: number; text: string }[]>([]);
  const apps = resource(() => api.apps());
  const ports = resource(() => api.hubPorts());
  const programs = resource(() => api.hubPrograms());
  const projects = resource(() => api.hubProjects());

  // debounced file-content search once the user types 3+ chars
  let searchTimer: ReturnType<typeof setTimeout> | undefined;
  effect(() => {
    const needle = q().trim();
    if (searchTimer) clearTimeout(searchTimer);
    if (needle.length < 3) {
      searchHits.set([]);
      return;
    }
    searchTimer = setTimeout(() => {
      void api
        .hubSearch(needle)
        .then((r) => searchHits.set(Array.isArray(r) ? r : []))
        .catch(() => searchHits.set([]));
    }, 350);
  });

  keymap.bind("mod+k", () => {
    open.set(!open());
    q.set("");
  });
  keymap.bind("escape", () => {
    if (open()) open.set(false);
  });

  const items = (): PaletteItem[] => {
    const needle = q().toLowerCase();
    const hidden = hiddenTabs();
    const nav: PaletteItem[] = allNavItems()
      .filter((i) => !hidden.has(i.screen.name))
      .map((i) => ({
        label: i.label,
        hint: "tab",
        run: () => go(i.screen),
      }));
    const custom: PaletteItem[] = customTabs().map((t) => ({
      label: t.label,
      hint: t.url,
      run: () => go({ name: "embed", url: t.url, label: t.label }),
    }));
    const appItems: PaletteItem[] = (apps() ?? []).map((a) => ({
      label: a.name,
      hint: `app :${a.port} · ${a.status}`,
      run: () => go({ name: "app", slug: a.id }),
    }));
    // heavy lists only appear once the user types — keeps the default palette fast
    const portItems: PaletteItem[] = needle
      ? (ports() ?? [])
          .filter(
            (p) => String(p.port).includes(needle) || p.process.toLowerCase().includes(needle),
          )
          .slice(0, 8)
          .map((p) => ({
            label: `localhost:${p.port} — ${p.process}`,
            hint: `port · pid ${p.pid}`,
            run: () => void openUrl(`http://localhost:${p.port}`),
          }))
      : [];
    const programItems: PaletteItem[] = needle
      ? (programs() ?? [])
          .filter(
            (p) =>
              p.name.toLowerCase().includes(needle) || p.publisher.toLowerCase().includes(needle),
          )
          .slice(0, 8)
          .map((p) => ({
            label: p.name,
            hint: `program · ${p.publisher}`,
            run: () => go({ name: "programs" }),
          }))
      : [];
    const projectItems: PaletteItem[] = needle
      ? (projects() ?? [])
          .filter(
            (p) => p.name.toLowerCase().includes(needle) || p.path.toLowerCase().includes(needle),
          )
          .slice(0, 8)
          .map((p) => ({
            label: p.name,
            hint: `project · ${p.path}`,
            run: () => go({ name: "projects" }),
          }))
      : [];
    const actionItems: PaletteItem[] = [
      {
        label: "Flush DNS cache",
        hint: "action",
        run: () => void api.hubFlushDns().catch(() => {}),
      },
      {
        label: "Restart my-computer server",
        hint: "action",
        run: () => void api.hubRestartServer().catch(() => {}),
      },
    ];
    const fileItems: PaletteItem[] =
      needle.length >= 3
        ? (searchHits() ?? []).slice(0, 8).map((h) => ({
            label: `${h.path}:${h.line}`,
            hint: h.text.slice(0, 60),
            run: () => void Clipboard.writeText(`${h.path}:${h.line}`).catch(() => {}),
          }))
        : [];
    const all = [
      ...nav,
      ...custom,
      ...appItems,
      ...actionItems,
      ...portItems,
      ...programItems,
      ...projectItems,
      ...fileItems,
    ];
    return needle
      ? all.filter(
          (i) => i.label.toLowerCase().includes(needle) || i.hint.toLowerCase().includes(needle),
        )
      : all;
  };

  const pick = (i: PaletteItem) => {
    open.set(false);
    q.set("");
    i.run();
  };

  return (
    <If when={open()}>
      <Overlay class="bg-black/60">
        <View class="flex-1 items-center pt-24 px-8">
          <View class="w-full max-w-lg rounded-xl bg-zinc-900 border border-zinc-700 overflow-hidden">
            <View class="px-4 py-3 border-b border-zinc-800">
              <Input
                value={q()}
                onChange={({ value }) => q.set(value)}
                onSubmit={() => {
                  const first = items()[0];
                  if (first) pick(first);
                }}
                placeholder="Jump to tab, app, or custom page… (↵ selects first)"
                style={{ backgroundColor: "transparent", color: "#f4f4f5", fontSize: 14 }}
              />
            </View>
            <Scroll class="max-h-96">
              <Each of={items().slice(0, 14)}>
                {(i) => (
                  <View
                    onPress={() => pick(i())}
                    role="button"
                    class="flex-row items-center px-4 py-2.5 active:bg-zinc-800"
                  >
                    <Text class="flex-1 text-sm text-zinc-200">{i().label}</Text>
                    <Text class="text-xs text-zinc-500 font-mono">{i().hint}</Text>
                  </View>
                )}
              </Each>
              <If when={items().length === 0}>
                <Text class="px-4 py-6 text-sm text-zinc-500 text-center">no matches</Text>
              </If>
            </Scroll>
          </View>
          <Text class="mt-2 text-xs text-zinc-500">
            esc to close · {keymap.label("mod+k")} to toggle
          </Text>
        </View>
      </Overlay>
    </If>
  );
}

function ChatDock() {
  const open = signal(false);
  let anchor: any = null;
  return (
    <View>
      <View
        ref={(r) => {
          anchor = r;
        }}
        onPress={() => open.set(!open())}
        role="button"
        class="w-12 h-12 rounded-full bg-sky-600 items-center justify-center"
        style={{ position: "fixed", right: 20, bottom: 20 }}
        tooltip="AI chat"
      >
        <Text class="text-white text-lg">✦</Text>
      </View>
      <If when={open()}>
        <Overlay
          anchor={anchor}
          placement="top"
          align="end"
          offset={8}
          margin={12}
          onPressOutside={() => open.set(false)}
          onCancel={() => open.set(false)}
        >
          <View
            class="rounded-2xl bg-zinc-900 border border-zinc-700 overflow-hidden"
            style={{ width: 440, height: 560 }}
          >
            <Chat floating />
          </View>
        </Overlay>
      </If>
    </View>
  );
}

function Shell() {
  // crash notifications — poll app statuses, notify on running -> failed
  const apps = resource(() => api.apps());
  const prevStatus = new Map<string, string>();
  effect(() => {
    const t = setInterval(() => {
      const list = apps() ?? [];
      for (const a of list) {
        const prev = prevStatus.get(a.id);
        if (prev === "running" && a.status === "failed") {
          void Notifications.show({
            id: `app-fail-${a.id}`,
            title: `${a.name} crashed`,
            body: `status: failed`,
          }).catch(() => {});
        }
        prevStatus.set(a.id, a.status);
      }
    }, 30000);
    return () => clearInterval(t);
  });

  // alt+1..9 jumps to the first nav items
  const flat = NAV_GROUPS.flatMap((g) => g.items).slice(0, 9);
  flat.forEach((item, i) => {
    keymap.bind(`alt+${i + 1}`, () => go(item.screen));
  });

  // "?" opens the shortcut cheatsheet
  const help = signal(false);
  keymap.bind("?", () => help.set(!help()));
  keymap.bind("escape", () => {
    if (help()) help.set(false);
  });
  const SHORTCUTS: [string, string][] = [
    [keymap.label("mod+k"), "command palette"],
    ["?", "this cheatsheet"],
    ["esc", "close dialog"],
    ...flat.slice(0, 9).map((item, i): [string, string] => [`alt+${i + 1}`, item.label]),
  ];

  return (
    <View class="flex-1 flex-row bg-zinc-950">
      <Sidebar />
      <Content />
      <If when={screen().name !== "chat"}>
        <ChatDock />
      </If>
      <Palette />
      <If when={help()}>
        <Overlay class="bg-black/60">
          <View class="flex-1 items-center justify-center px-8">
            <View class="w-full max-w-sm rounded-xl bg-zinc-900 border border-zinc-700 p-4 gap-2">
              <Text class="text-sm font-semibold text-zinc-100 mb-1">Shortcuts</Text>
              <Each of={SHORTCUTS}>
                {(s) => (
                  <View class="flex-row items-center justify-between">
                    <Text class="text-xs text-zinc-400">{s()[1]}</Text>
                    <Text class="text-xs font-mono text-sky-400">{s()[0]}</Text>
                  </View>
                )}
              </Each>
              <Text class="text-xs text-zinc-600 mt-1">press ? or esc to close</Text>
            </View>
          </View>
        </Overlay>
      </If>
    </View>
  );
}

initRouter();
mount(Shell);
