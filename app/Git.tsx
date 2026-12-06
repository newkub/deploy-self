import { resource, signal } from "nsh";
import { Scroll, Text, View } from "nsh";
import { openUrl } from "nsh";
import { api } from "./api";
import { Btn, Card, Empty, PageHeader } from "./components";
import { Input } from "nsh/base";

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
  const msg = signal("");

  const act = async (fn: () => Promise<{ ok: boolean; out: string }>, label: string) => {
    busy.set(true);
    out.set("");
    try {
      const r = await fn();
      out.set(r.out || (r.ok ? `${label} done` : `${label} failed`));
      info.refetch();
    } catch (e: any) {
      out.set(e?.message ?? `${label} failed`);
    } finally {
      busy.set(false);
    }
  };

  const pull = () => act(() => api.hubGitPull(props.path), "pull");
  const commit = () => act(() => api.hubGitCommit(props.path, msg()), "commit");
  const push = () => act(() => api.hubGitPush(props.path), "push");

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
            <If when={(gi()?.dirty ?? 0) > 0}>
              <Input
                value={msg()}
                onChange={({ value }) => msg.set(value)}
                placeholder="commit message"
                class="w-44"
              />
              <Btn
                label={busy() ? "…" : "Commit"}
                small
                kind="primary"
                disabled={busy()}
                onPress={commit}
              />
            </If>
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
            <If when={gi()?.remote}>
              <Btn label="Push" small disabled={busy()} onPress={push} />
            </If>
          </View>
        </View>
        <If when={(gi()?.dirty ?? 0) > 0}>
          <Text class="text-xs text-amber-400/80">
            {gi()!.dirty} uncommitted change(s) — Commit does add -A
          </Text>
        </If>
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
        <ChangedFiles path={props.path} />
      </View>
    </Card>
  );
}

function ChangedFiles(props: { path: string }) {
  const files = resource(() => api.hubGitFiles(props.path));
  const list = () => files() ?? [];
  return (
    <If when={list().length > 0}>
      <View class="mt-2 rounded-lg bg-zinc-950 border border-zinc-800/60 p-2 gap-0.5">
        <Text class="text-xs font-semibold text-zinc-500 mb-1">CHANGED FILES</Text>
        <Each of={list().slice(0, 15)}>
          {(f) => (
            <View class="flex-row gap-2">
              <Text class="text-xs font-mono text-amber-400 w-6">{f().status}</Text>
              <Text class="flex-1 text-xs font-mono text-zinc-400">{f().file}</Text>
            </View>
          )}
        </Each>
        <If when={list().length > 15}>
          <Text class="text-xs text-zinc-600">+{list().length - 15} more</Text>
        </If>
      </View>
    </If>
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
