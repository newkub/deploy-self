import { useNavigate } from "@solidjs/router";
import { useQuery, useQueryClient } from "@tanstack/solid-query";
import { createSignal, For, Show } from "solid-js";
import { deployApp, listCatalog } from "~/api";
import type { CatalogApp } from "~/catalog/apps";

const categories = ["all", "productivity", "monitoring", "messaging", "dashboard", "automation", "security", "dev", "database"];

function DeployForm(props: { app: CatalogApp & { deployed: any }; open: boolean; onToggle: () => void }) {
  const navigate = useNavigate();
  const qc = useQueryClient();
  const [busy, setBusy] = createSignal(false);
  const [error, setError] = createSignal("");
  const [env, setEnv] = createSignal<Record<string, string>>({});

  const submit = async (e: Event) => {
    e.preventDefault();
    const fd = new FormData(e.currentTarget as HTMLFormElement);
    setBusy(true);
    setError("");
    try {
      const res = await deployApp({
        catalogId: props.app.id,
        name: String(fd.get("name") || ""),
        port: Number(fd.get("port")) || undefined,
        domain: String(fd.get("domain") || ""),
        env: env(),
      });
      await qc.invalidateQueries();
      navigate(`/apps/${res.slug}`);
    } catch (err: any) {
      setError(err?.message ?? "Deploy failed");
      setBusy(false);
    }
  };

  return (
    <div class="card">
      <div class="spread">
        <h3>{props.app.name}</h3>
        <Show
          when={props.app.deployed}
          fallback={
            <button class="btn primary" onClick={props.onToggle}>
              {props.open ? "Cancel" : "Deploy"}
            </button>
          }
        >
          <span class={`badge ${props.app.deployed.status}`}>{props.app.deployed.status}</span>
        </Show>
      </div>
      <p>{props.app.description}</p>
      <div class="meta">
        {props.app.image} · :{props.app.port}
      </div>

      <Show when={props.open}>
        <form onSubmit={submit} style={{ "margin-top": "0.9rem" }}>
          <div class="field">
            <label>Name</label>
            <input name="name" placeholder={props.app.id} />
          </div>
          <div class="row">
            <div class="field" style={{ flex: 1 }}>
              <label>Port</label>
              <input name="port" type="number" value={props.app.port} />
            </div>
            <div class="field" style={{ flex: 2 }}>
              <label>Domain (optional)</label>
              <input name="domain" placeholder="app.localhost" />
            </div>
          </div>
          <For each={props.app.env}>
            {(v) => (
              <div class="field">
                <label>
                  {v.label ?? v.key}
                  <Show when={v.required}> <span style={{ color: "var(--red)" }}>*</span></Show>
                  <Show when={v.secret}> <span class="muted">(secret)</span></Show>
                </label>
                <input
                  type={v.secret ? "password" : "text"}
                  placeholder={v.placeholder ?? v.default ?? ""}
                  value={env()[v.key] ?? v.default ?? ""}
                  onInput={(e) => setEnv({ ...env(), [v.key]: e.currentTarget.value })}
                />
                <Show when={v.placeholder}>
                  <span class="hint">{v.placeholder}</span>
                </Show>
              </div>
            )}
          </For>
          <Show when={error()}>
            <p class="error-text">{error()}</p>
          </Show>
          <button class="btn primary" type="submit" disabled={busy()}>
            {busy() ? "Deploying…" : "Deploy"}
          </button>
        </form>
      </Show>
    </div>
  );
}

export default function Catalog() {
  const [cat, setCat] = createSignal("all");
  const [openId, setOpenId] = createSignal<string | null>(null);
  const catalog = useQuery(() => ({
    queryKey: ["catalog"],
    queryFn: () => listCatalog(),
    refetchInterval: 5000,
  }));

  const filtered = () =>
    (catalog.data ?? []).filter((a) => cat() === "all" || a.category === cat());

  return (
    <main>
      <h1>Catalog</h1>
      <p class="sub">One click deploys a docker-compose stack managed by mise tasks.</p>

      <div class="tabs">
        <For each={categories}>
          {(c) => (
            <button class={cat() === c ? "active" : ""} onClick={() => setCat(c)}>
              {c}
            </button>
          )}
        </For>
      </div>

      <div class="grid">
        <For each={filtered()}>
          {(app) => (
            <DeployForm
              app={app}
              open={openId() === app.id}
              onToggle={() => setOpenId(openId() === app.id ? null : app.id)}
            />
          )}
        </For>
      </div>
    </main>
  );
}
