import { resource, signal } from "nsh";
import { Scroll, Text, View } from "nsh";
import { openUrl } from "nsh";
import { Input } from "nsh/base";
import { api, type DeployedApp } from "./api";
import { go } from "./nav";
import { Badge, Btn, Card, Empty, ErrorText, inputStyle, PageHeader } from "./components";

type ScannedProject = {
  name: string;
  path: string;
  isGit: boolean;
  stack: string | null;
  label: string | null;
  port: number | null;
};

function StackChip(props: { stack: string | null }) {
  const colors: Record<string, string> = {
    bun: "bg-amber-500/15 text-amber-300",
    node: "bg-emerald-500/15 text-emerald-300",
    rust: "bg-orange-500/15 text-orange-300",
    go: "bg-cyan-500/15 text-cyan-300",
    python: "bg-blue-500/15 text-blue-300",
  };
  return (
    <View class={`px-2 py-0.5 rounded ${colors[props.stack ?? ""] ?? "bg-zinc-800 text-zinc-400"}`}>
      <Text class="text-xs font-medium">{props.stack ?? "unknown"}</Text>
    </View>
  );
}

function ProjectCard(props: { p: ScannedProject; apps: DeployedApp[] }) {
  const match = () =>
    props.apps.find(
      (a) => a.source === props.p.path || a.name.toLowerCase() === props.p.name.toLowerCase(),
    );

  return (
    <Card>
      <View class="flex-row items-start gap-3">
        <View class="w-10 h-10 rounded-xl bg-zinc-800 items-center justify-center">
          <Text class="text-zinc-400 text-base">{props.p.isGit ? "⌥" : "▤"}</Text>
        </View>
        <View class="flex-1">
          <View class="flex-row items-center gap-2">
            <Text class="text-sm font-semibold text-zinc-100 flex-1">{props.p.name}</Text>
            <StackChip stack={props.p.stack} />
            <If when={props.p.isGit}>
              <View class="px-2 py-0.5 rounded bg-violet-500/15">
                <Text class="text-xs text-violet-300">git</Text>
              </View>
            </If>
          </View>
          <Text class="text-xs text-zinc-500 mt-1">{props.p.path}</Text>
          <If when={props.p.label}>
            <Text class="text-xs text-zinc-600 mt-0.5">{props.p.label}</Text>
          </If>
        </View>
      </View>
      <View class="flex-row gap-2 mt-3 items-center">
        <If when={match()}>
          {(m) => (
            <>
              <Badge status={m().status} />
              <Btn label="Manage" small onPress={() => go({ name: "app", slug: m().id })} />
              <If when={m().status === "running"}>
                <Btn
                  label="Open ↗"
                  small
                  onPress={() => void openUrl(m().prettyUrl ?? `http://localhost:${m().port}`)}
                />
              </If>
            </>
          )}
        </If>
        <View class="flex-1" />
        <If when={!match()}>
          <Btn label="Deploy" kind="primary" small onPress={() => go({ name: "marketplace" })} />
        </If>
      </View>
    </Card>
  );
}

function GitDeploy() {
  const url = signal("");
  const busy = signal(false);
  const error = signal("");

  const submit = async () => {
    if (!url() || busy()) return;
    busy.set(true);
    error.set("");
    try {
      const res = await api.deploy({ kind: "git", source: url(), mode: "host" });
      go({ name: "app", slug: res.slug });
    } catch (e: any) {
      error.set(e?.message ?? "Deploy failed");
      busy.set(false);
    }
  };

  return (
    <Card>
      <Text class="text-sm font-semibold text-zinc-100">Deploy from Git URL</Text>
      <Text class="text-xs text-zinc-500 mt-1">
        Clone a remote repo (GitHub/GitLab/any git URL) and run it on this machine.
      </Text>
      <View class="flex-row gap-2 mt-3 items-center">
        <View class="flex-1">
          <Input
            value={url()}
            onChange={({ value }) => url.set(value)}
            placeholder="https://github.com/user/repo.git"
            style={inputStyle}
          />
        </View>
        <Btn
          label={busy() ? "…" : "Clone & Deploy"}
          kind="primary"
          small
          disabled={busy() || !url()}
          onPress={submit}
        />
      </View>
      <If when={error()}>
        <ErrorText message={error()} />
      </If>
    </Card>
  );
}

export function Projects() {
  const q = signal("");
  const projects = resource(() => api.hubProjects());
  const apps = resource(() => api.apps());
  const scanning = signal(false);

  const rescan = async () => {
    scanning.set(true);
    try {
      await api.hubProjects(true);
      projects.refetch();
    } finally {
      scanning.set(false);
    }
  };

  const filtered = () => {
    const list = projects() ?? [];
    const needle = q().toLowerCase();
    if (!needle) return list;
    return list.filter(
      (p) =>
        p.name.toLowerCase().includes(needle) ||
        p.path.toLowerCase().includes(needle) ||
        (p.stack ?? "").includes(needle),
    );
  };

  const gitCount = () => (projects() ?? []).filter((p) => p.isGit).length;

  return (
    <Scroll class="flex-1 bg-zinc-950">
      <View class="p-5 gap-4" style={{ paddingTop: 24 }}>
        <PageHeader
          title="Projects"
          subtitle={`Code projects found on this computer — ${projects() ? `${filtered().length} shown` : "scanning…"}.`}
        >
          <Btn
            label={scanning() ? "Scanning…" : "Rescan drives"}
            small
            onPress={rescan}
            disabled={scanning()}
          />
        </PageHeader>

        <GitDeploy />

        <View class="flex-row gap-2 items-center">
          <View class="flex-1">
            <Input
              value={q()}
              onChange={({ value }) => q.set(value)}
              placeholder="filter projects…"
              style={inputStyle}
            />
          </View>
          <Text class="text-xs text-zinc-600">{gitCount()} git repos</Text>
        </View>

        <If when={projects() && filtered().length === 0}>
          <Empty
            title="No projects found"
            hint="Projects are detected by package.json, Cargo.toml, go.mod, .git, etc. across all drives."
          />
        </If>

        <View class="gap-3">
          <Each of={filtered()}>{(p) => <ProjectCard p={p()} apps={apps() ?? []} />}</Each>
        </View>
      </View>
    </Scroll>
  );
}
