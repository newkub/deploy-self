import { resource, signal } from "nsh";
import { Scroll, Text, View } from "nsh";
import { openUrl } from "nsh";
import { api } from "./api";
import { Badge, Btn, Card, Empty, PageHeader } from "./components";

export function Github() {
  const data = resource(() => api.hubGithub());
  const busy = signal(false);

  const status = () => data()?.status;
  const repos = () => data()?.repos ?? [];

  return (
    <Scroll class="flex-1 bg-zinc-950">
      <View class="p-5 gap-4" style={{ paddingTop: 24 }}>
        <PageHeader
          title="GitHub"
          subtitle={
            status()?.authed
              ? `Signed in as ${status()?.user}`
              : "gh CLI status and your repositories"
          }
        >
          <If when={status() && !status()!.authed}>
            <Btn
              label="gh auth login ↗"
              small
              kind="primary"
              onPress={() => void openUrl("https://github.com/login/device")}
            />
          </If>
        </PageHeader>

        <Card>
          <View class="flex-row items-center gap-3">
            <View
              class={`w-2.5 h-2.5 rounded-full ${status()?.installed ? (status()?.authed ? "bg-emerald-400" : "bg-amber-400") : "bg-red-400"}`}
            />
            <View class="flex-1">
              <Text class="text-sm font-semibold text-zinc-100">
                {status()?.installed
                  ? status()?.authed
                    ? `Authenticated — ${status()?.user}`
                    : "Installed, not authenticated"
                  : "gh CLI not installed"}
              </Text>
              <Text class="text-xs text-zinc-500 mt-0.5">
                {status()?.installed
                  ? "Run `gh auth login` in a terminal to enable repo listing."
                  : "Install GitHub CLI to list your repos here."}
              </Text>
            </View>
            <Btn label="Refresh" small onPress={() => data.refetch()} disabled={busy()} />
          </View>
        </Card>

        <If when={repos().length === 0 && status()?.authed}>
          <Empty title="No repos found" hint="gh repo list returned nothing — check auth scopes." />
        </If>

        <View class="gap-2">
          <Each of={repos()}>
            {(r) => (
              <Card>
                <View class="flex-row items-center gap-3">
                  <View class="w-9 h-9 rounded-lg bg-zinc-800 items-center justify-center">
                    <Text class="text-zinc-300">GH</Text>
                  </View>
                  <View class="flex-1">
                    <View class="flex-row items-center gap-2">
                      <Text class="text-sm font-semibold text-zinc-100">{r().nameWithOwner}</Text>
                      <If when={r().isPrivate}>
                        <Badge status="stopped" />
                      </If>
                    </View>
                    <Text class="text-xs text-zinc-500 mt-0.5">{r().description || r().url}</Text>
                    <Text class="text-xs text-zinc-600 mt-0.5">
                      updated {r().updatedAt?.slice(0, 10)}
                    </Text>
                  </View>
                  <Btn label="Open ↗" small onPress={() => void openUrl(r().url)} />
                </View>
              </Card>
            )}
          </Each>
        </View>
      </View>
    </Scroll>
  );
}
