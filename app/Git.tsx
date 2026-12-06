import { resource, signal } from "nsh";
import { Scroll, Text, View } from "nsh";
import { openUrl } from "nsh";
import { api } from "./api";
import { Btn, Card, Empty, PageHeader } from "./components";

type GitInfo = {
  path: string;
  branch: string | null;
  dirty: number;
  remote: string | null;
  lastCommit: string | null;
  isGitHub: boolean;
  log: string[];
};

function RepoCard(props: { path: string; name: string }) {
  const info = resource(() => api.hubGit(props.path));
  const busy = signal(false);
  const out = signal("");

  const pull = async () => {
    busy.set(true);
    out.set("");
    try {
      const r = await api.hubGitPull(props.path);
      out.set(r.out || (r.ok ? "up to date" : "failed"));
      info.refetch();
    } catch (e: any) {
      out.set(e?.message ?? "pull failed");
    } finally {
      busy.set(false);
    }
  };

  const g = () => info() as GitInfo | { error: string } | undefined;
  const gi = () => {
    const v = g();
    return v && !("error" in v) ? (v as GitInfo) : undefined;
  };

  return (
    <Card>
      <View class="gap-2">
        <View class="flex-row items-center gap-3">
          <View class="w-9 h-9 rounded-lg bg-zinc-800 items-center justify-center">
            <Text class="text-zinc-400">⑂</Text>
          </View>
          <View class="flex-1">
            <View class="flex-row items-center gap-2">
              <Text class="text-sm font-semibold text-zinc-100">{props.name}</Text>
              <If when={gi()}>
                {(v) => (
                  <View class="flex-row items-center gap-2">
                    <View class="px-2 py-0.5 rounded bg-violet-500/15">
                      <Text class="text-xs text-violet-300">{v().branch ?? "detached"}</Text>
                    </View>
                    <If when={v().dirty > 0}>
                      <View class="px-2 py-0.5 rounded bg-amber-500/15">
                        <Text class="text-xs text-amber-300">{v().dirty} dirty</Text>
                      </View>
                    </If>
                    <If when={v().isGitHub}>
                      <View class="px-2 py-0.5 rounded bg-zinc-700/40">
                        <Text class="text-xs text-zinc-300">github</Text>
                      </View>
                    </If>
                  </View>
                )}
              </If>
            </View>
            <Text class="text-xs text-zinc-500 mt-1">{gi()?.lastCommit ?? props.path}</Text>
          </View>
          <View class="flex-row gap-1.5">
            <If when={gi()?.remote}>
              {(r) => (
                <Btn
                  label="Remote ↗"
                  small
                  onPress={() =>
                    void openUrl(
                      String(r())
                        .replace(/^git@github\.com:/, "https://github.com/")
                        .replace(/\.git$/, ""),
                    )
                  }
                />
              )}
            </If>
            <Btn
              label={busy() ? "…" : "Pull"}
              small
              kind="primary"
              disabled={busy()}
              onPress={pull}
            />
          </View>
        </View>
        <If when={out()}>
          <View class="mt-2 rounded-lg bg-zinc-950 border border-zinc-800 p-2">
            <Each of={out().split("\n").slice(-8)} key="index">
              {(l) => <Text class="text-xs font-mono text-zinc-500">{l()}</Text>}
            </Each>
          </View>
        </If>
        <If when={(gi()?.log.length ?? 0) > 1}>
          <View class="mt-2 rounded-lg bg-zinc-950 border border-zinc-800/60 p-2 gap-0.5">
            <Text class="text-xs font-semibold text-zinc-500 mb-1">RECENT COMMITS</Text>
            <Each of={gi()!.log.slice(1, 9)} key="index">
              {(l) => <Text class="text-xs font-mono text-zinc-500">{l()}</Text>}
            </Each>
          </View>
        </If>
      </View>
    </Card>
  );
}

export function Git() {
  const projects = resource(() => api.hubProjects());
  const q = signal("");
  const repos = () =>
    (projects() ?? [])
      .filter((p) => p.isGit)
      .filter(
        (p) =>
          !q() ||
          p.name.toLowerCase().includes(q().toLowerCase()) ||
          p.path.toLowerCase().includes(q().toLowerCase()),
      );

  return (
    <Scroll class="flex-1 bg-zinc-950">
      <View class="p-5 gap-4" style={{ paddingTop: 24 }}>
        <PageHeader
          title="Git repos"
          subtitle="Local git repositories — branch, dirty state, remote, pull."
        />
        <If when={projects() && repos().length === 0}>
          <Empty title="No git repos" hint="Repos found by the project scan appear here." />
        </If>
        <View class="gap-2">
          <Each of={repos()}>{(p) => <RepoCard path={p().path} name={p().name} />}</Each>
        </View>
      </View>
    </Scroll>
  );
}
