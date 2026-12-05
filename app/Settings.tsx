import { resource, Scroll, Text, View } from "nsh";
import { api } from "./api";
import { Card, PageHeader } from "./components";

function Row(props: { label: string; value: string; mono?: boolean }) {
  return (
    <View class="flex-row justify-between py-1.5 border-b border-zinc-800/60">
      <Text class="text-sm text-zinc-500">{props.label}</Text>
      <Text class={`text-sm text-zinc-200 ${props.mono ? "font-mono text-xs" : ""}`}>
        {props.value}
      </Text>
    </View>
  );
}

export function Settings() {
  const status = resource(() => api.system());

  return (
    <Scroll class="flex-1 bg-zinc-950">
      <View class="p-5 gap-4" style={{ paddingTop: 24 }}>
        <PageHeader
          title="Settings"
          subtitle="Host environment deploy-self uses to run mise tasks."
        />

        <Card class="gap-1">
          <Text class="text-base font-semibold text-zinc-200 mb-2">System</Text>
          <If when={status()} else={<Text class="text-sm text-zinc-500">Checking…</Text>}>
            {(s) => (
              <>
                <Row label="Platform" value={`${s().platform} ${s().arch}`} />
                <Row label="Node" value={s().node} mono />
                <Row label="mise" value={s().mise} mono />
                <Row label="Runtime" value={s().runtime} mono />
                <Row label="docker" value={s().docker} mono />
                <Row label="podman" value={s().podman} mono />
                <Row label="portless" value={s().portless} mono />
                <Row
                  label="Pretty URLs"
                  value={s().proxy ? "proxy running — https://<app>.localhost" : "proxy not running"}
                />
                <Row label="Deploy root" value={s().deployRoot} mono />
              </>
            )}
          </If>
        </Card>

        <Card class="gap-2">
          <Text class="text-base font-semibold text-zinc-200">Prerequisites</Text>
          <Text class="text-sm text-zinc-400 leading-5">
            deploy-self needs <Text class="font-mono text-zinc-300">mise</Text> and a container
            runtime — <Text class="font-mono text-zinc-300">docker</Text> or{" "}
            <Text class="font-mono text-zinc-300">podman</Text> (with a running machine) — on PATH.{" "}
            <If when={status()?.runtime === "podman"}>
              <Text class="text-amber-400">
                No docker CLI found — deploys will use podman compose (needs a running podman
                machine and a compose provider such as podman-compose).
              </Text>
            </If>
            <If when={status()?.docker === "not found" && status()?.podman === "not found"}>
              <Text class="text-amber-400">
                No container runtime found — deploys will fail until docker or podman is installed.
              </Text>
            </If>
          </Text>
          <If when={status()?.mise === "not found"}>
            <Text class="text-amber-400">mise was not found — install it first.</Text>
          </If>
          <If when={status()?.portless === "not found"}>
            <Text class="text-zinc-500">
              Optional: install <Text class="font-mono text-zinc-300">portless</Text> (npm i -g
              portless) to give every app a https://&lt;name&gt;.localhost URL.
            </Text>
          </If>
        </Card>

        <Card class="gap-2">
          <Text class="text-base font-semibold text-zinc-200">How it works</Text>
          <Text class="text-sm text-zinc-400 leading-5">
            Catalog and image apps get a generated{" "}
            <Text class="font-mono text-zinc-300">docker-compose.yml</Text> +{" "}
            <Text class="font-mono text-zinc-300">mise.toml</Text> under the deploy root —
            deploy-self runs{" "}
            <Text class="font-mono text-zinc-300">mise run up|down|restart|upgrade</Text> there.
            Local/git projects can run <Text class="text-zinc-300">on the host</Text> (auto-detected
            stack: bun, node, rust, go, python) or be{" "}
            <Text class="text-zinc-300">containerized</Text> with a generated Dockerfile. Raw images
            pull from any registry. All output streams into the app's log viewer. Container apps are
            plain compose projects — manage them from the CLI too:
          </Text>
          <View class="bg-zinc-950 rounded-lg p-3">
            <Text class="text-xs font-mono text-zinc-400">
              {`cd ~/.deploy-self/apps/<slug>\nmise run up      # start\nmise run down    # stop\nmise run logs   # follow logs`}
            </Text>
          </View>
        </Card>
      </View>
    </Scroll>
  );
}
