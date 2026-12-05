import { type RouteDefinition } from "@solidjs/router";
import { useQuery } from "@tanstack/solid-query";
import { For, Show } from "solid-js";
import { getSystemStatus, getUser } from "~/api";

export const route = {
  preload() {
    return getUser();
  }
} satisfies RouteDefinition;

export default function Settings() {
  const status = useQuery(() => ({
    queryKey: ["system"],
    queryFn: () => getSystemStatus(),
    staleTime: 30_000,
  }));

  return (
    <main>
      <h1>Settings</h1>
      <p class="sub">Host environment that deploy-self uses to run mise tasks.</p>

      <div class="panel">
        <h2 style={{ "margin-top": 0 }}>System</h2>
        <Show when={status.data} fallback={<p class="muted">Checking…</p>}>
          {(s) => (
            <dl class="kv">
              <dt>Platform</dt><dd>{s().platform} {s().arch}</dd>
              <dt>Node</dt><dd>{s().node}</dd>
              <dt>mise</dt><dd>{s().mise}</dd>
              <dt>docker</dt><dd>{s().docker}</dd>
              <dt>Deploy root</dt><dd>{s().deployRoot}</dd>
            </dl>
          )}
        </Show>
      </div>

      <div class="panel">
        <h2 style={{ "margin-top": 0 }}>How it works</h2>
        <p class="muted" style={{ "font-size": "0.88rem", "line-height": 1.6 }}>
          Each deployed app gets a directory under the deploy root containing a generated{" "}
          <span class="mono">docker-compose.yml</span>, <span class="mono">.env</span> and{" "}
          <span class="mono">mise.toml</span>. deploy-self runs <span class="mono">mise run up</span>{" "}
          (or <span class="mono">down</span>/<span class="mono">restart</span>) in that directory and streams
          output into the log viewer. Apps are plain compose projects — you can also manage them from the CLI:
        </p>
        <pre class="log" style={{ "white-space": "pre" }}>{`cd ~/.deploy-self/apps/<slug>
mise run up      # start
mise run down    # stop
mise run logs    # follow logs`}</pre>
      </div>
    </main>
  );
}
