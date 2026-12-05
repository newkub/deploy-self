import { A, useParams, type RouteDefinition } from "@solidjs/router";
import { useQuery, useQueryClient } from "@tanstack/solid-query";
import { createEffect, createSignal, For, onCleanup, Show } from "solid-js";
import { appLogs, getApp, getUser, restartApp, stopApp } from "~/api";

export const route = {
  preload() {
    return getUser();
  }
} satisfies RouteDefinition;

type LogLine = { id: number; ts: number; line: string };

export default function AppDetail() {
  const params = useParams<{ slug: string }>();
  const slug = () => params.slug;
  const qc = useQueryClient();

  const detail = useQuery(() => ({
    queryKey: ["app", slug()],
    queryFn: () => getApp(slug()),
    refetchInterval: 2000,
  }));

  const [lines, setLines] = createSignal<LogLine[]>([]);
  const [tab, setTab] = createSignal<"logs" | "deployments">("logs");
  const [busy, setBusy] = createSignal("");
  const [err, setErr] = createSignal("");
  let lastId = 0;
  let logEl: HTMLPreElement | undefined;

  // initial load + incremental polling of logs
  createEffect(() => {
    const id = slug();
    if (!id) return;
    lastId = 0;
    setLines([]);
    const tick = async () => {
      try {
        const rows = await appLogs(id, lastId);
        if (rows.length) {
          lastId = rows[rows.length - 1].id;
          setLines((prev) => [...prev, ...rows].slice(-500));
          queueMicrotask(() => {
            if (logEl) logEl.scrollTop = logEl.scrollHeight;
          });
        }
      } catch {
        /* transient */
      }
    };
    tick();
    const t = setInterval(tick, 1500);
    onCleanup(() => clearInterval(t));
  });

  const act = async (fn: () => Promise<unknown>, key: string) => {
    setBusy(key);
    setErr("");
    try {
      await fn();
      await qc.invalidateQueries();
    } catch (e: any) {
      setErr(e?.message ?? "Action failed");
    } finally {
      setBusy("");
    }
  };

  const app = () => detail.data;

  return (
    <main>
      <Show when={app()} fallback={<p class="muted">Loading…</p>}>
        {(a) => (
          <>
            <div class="spread">
              <div>
                <div class="row" style={{ "margin-bottom": "0.3rem" }}>
                  <A href="/" class="muted">← Dashboard</A>
                </div>
                <h1>
                  <span class={`dot ${a().status}`}></span> {a().name}
                </h1>
                <p class="sub mono">
                  {a().catalogId} · localhost:{a().port}
                  <Show when={a().domain}> · {a().domain}</Show>
                </p>
              </div>
              <div class="row">
                <span class={`badge ${a().status}`}>{a().status}</span>
                <button
                  class="btn"
                  disabled={!!busy()}
                  onClick={() => act(() => restartApp(slug()), "restart")}
                >
                  {busy() === "restart" ? "…" : "Restart"}
                </button>
                <button
                  class="btn danger"
                  disabled={!!busy() || a().status === "stopped"}
                  onClick={() => act(() => stopApp(slug()), "stop")}
                >
                  {busy() === "stop" ? "…" : "Stop"}
                </button>
                <Show when={a().status === "running"}>
                  <a class="btn primary" href={`http://localhost:${a().port}`} target="_blank" rel="noreferrer">
                    Open ↗
                  </a>
                </Show>
              </div>
            </div>
            <Show when={err()}><p class="error-text">{err()}</p></Show>

            <div class="tabs">
              <button class={tab() === "logs" ? "active" : ""} onClick={() => setTab("logs")}>Logs</button>
              <button class={tab() === "deployments" ? "active" : ""} onClick={() => setTab("deployments")}>Deployments</button>
            </div>

            <Show when={tab() === "logs"}>
              <pre class="log" ref={logEl}>
                <For each={lines()}>
                  {(l) => (
                    <div>
                      <span class="ts">{new Date(l.ts).toLocaleTimeString()}</span>{" "}
                      <span class="ln">{l.line}</span>
                    </div>
                  )}
                </For>
                <Show when={lines().length === 0}>
                  <span class="muted">No logs yet.</span>
                </Show>
              </pre>
            </Show>

            <Show when={tab() === "deployments"}>
              <div class="panel">
                <table class="table">
                  <thead>
                    <tr><th>Task</th><th>Status</th><th>Exit</th><th>Started</th><th>Finished</th></tr>
                  </thead>
                  <tbody>
                    <For each={a().deployments}>
                      {(d) => (
                        <tr>
                          <td class="mono">{d.task}</td>
                          <td><span class={`badge ${d.status === "running" ? "deploying" : d.status}`}>{d.status}</span></td>
                          <td class="mono">{d.exitCode ?? "—"}</td>
                          <td class="muted">{new Date(d.startedAt).toLocaleString()}</td>
                          <td class="muted">{d.finishedAt ? new Date(d.finishedAt).toLocaleString() : "—"}</td>
                        </tr>
                      )}
                    </For>
                  </tbody>
                </table>
              </div>
            </Show>
          </>
        )}
      </Show>
    </main>
  );
}
