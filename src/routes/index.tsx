import { type RouteDefinition } from "@solidjs/router";
import { useQuery } from "@tanstack/solid-query";
import { For, Show } from "solid-js";
import { A } from "@solidjs/router";
import { getUser, listApps, recentActivity } from "~/api";

export const route = {
  preload() {
    return getUser();
  }
} satisfies RouteDefinition;

function timeAgo(ts: number) {
  const s = Math.floor((Date.now() - ts) / 1000);
  if (s < 60) return `${s}s ago`;
  if (s < 3600) return `${Math.floor(s / 60)}m ago`;
  if (s < 86400) return `${Math.floor(s / 3600)}h ago`;
  return `${Math.floor(s / 86400)}d ago`;
}

export default function Dashboard() {
  const apps = useQuery(() => ({
    queryKey: ["apps"],
    queryFn: () => listApps(),
    refetchInterval: 3000,
  }));
  const activity = useQuery(() => ({
    queryKey: ["activity"],
    queryFn: () => recentActivity(),
    refetchInterval: 5000,
  }));

  return (
    <main>
      <div class="spread">
        <div>
          <h1>Dashboard</h1>
          <p class="sub">Your self-hosted apps, deployed via mise tasks.</p>
        </div>
        <A href="/catalog" class="btn primary">+ Deploy an app</A>
      </div>

      <Show
        when={(apps.data ?? []).length > 0}
        fallback={
          <div class="empty">
            <div class="big">📭</div>
            <p>No apps deployed yet.</p>
            <A href="/catalog" class="btn primary">Browse the catalog</A>
          </div>
        }
      >
        <div class="grid">
          <For each={apps.data ?? []}>
            {(app) => (
              <A href={`/apps/${app.id}`} class="card" style={{ display: "block", color: "inherit" }}>
                <h3>
                  <span class={`dot ${app.status}`}></span>
                  {app.name}
                </h3>
                <p>{app.catalogId} · port {app.port}</p>
                <div class="row">
                  <span class={`badge ${app.status}`}>{app.status}</span>
                  <span class="meta">{app.domain ?? `localhost:${app.port}`}</span>
                </div>
              </A>
            )}
          </For>
        </div>
      </Show>

      <h2>Recent activity</h2>
      <div class="panel">
        <Show
          when={(activity.data ?? []).length > 0}
          fallback={<p class="muted" style={{ margin: 0 }}>Nothing yet — deploy your first app.</p>}
        >
          <table class="table">
            <tbody>
              <For each={activity.data ?? []}>
                {(d) => (
                  <tr>
                    <td style={{ width: "70%" }}>
                      <A href={`/apps/${d.appId}`}>{d.appName}</A>
                      <span class="muted"> · {d.task}</span>
                    </td>
                    <td><span class={`badge ${d.status}`}>{d.status}</span></td>
                    <td class="muted" style={{ "text-align": "right" }}>{timeAgo(d.startedAt)}</td>
                  </tr>
                )}
              </For>
            </tbody>
          </table>
        </Show>
      </div>
    </main>
  );
}
