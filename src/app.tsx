// @refresh reload
import { Navigate, Router, useLocation, A } from "@solidjs/router";
import { FileRoutes } from "@solidjs/start/router";
import { QueryClient, QueryClientProvider, useQuery } from "@tanstack/solid-query";
import { Show, Suspense } from "solid-js";
import { logout, sessionUser } from "~/api";
import "./app.css";

const queryClient = new QueryClient();

const PUBLIC_PATHS = ["/login"];

function useUser() {
  const loc = useLocation();
  return useQuery(() => ({
    // pathname in the key forces a fresh session check on every navigation
    queryKey: ["user", loc.pathname],
    queryFn: () => sessionUser(),
    staleTime: 0,
    retry: false,
  }));
}

function Guard(props: { children: any }) {
  const loc = useLocation();
  const user = useUser();

  if (PUBLIC_PATHS.includes(loc.pathname)) return props.children;

  return (
    <Show when={!user.isPending} fallback={<div class="empty">Loading…</div>}>
      <Show
        when={!user.isError}
        fallback={
          <div class="empty">
            <p>Session check failed.</p>
            <button class="btn" onClick={() => user.refetch()}>Retry</button>
          </div>
        }
      >
        <Show when={user.data} fallback={<Navigate href="/login" />}>
          {props.children}
        </Show>
      </Show>
    </Show>
  );
}

function Nav() {
  const loc = useLocation();
  const user = useUser();
  const isLogin = () => loc.pathname === "/login";
  return (
    <Show when={!isLogin()}>
      <header class="topnav">
        <A href="/" class="brand">deploy<span>-self</span></A>
        <nav>
          <A href="/" classList={{ active: loc.pathname === "/" }}>Dashboard</A>
          <A href="/catalog" classList={{ active: loc.pathname.startsWith("/catalog") }}>Catalog</A>
          <A href="/settings" classList={{ active: loc.pathname === "/settings" }}>Settings</A>
        </nav>
        <div class="user">
          <span>{user.data?.username ?? "…"}</span>
          <form action={logout} method="post" style={{ display: "inline" }}>
            <button class="btn" type="submit">Logout</button>
          </form>
        </div>
      </header>
    </Show>
  );
}

export default function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <Router
        root={props => (
          <>
            <Nav />
            <Suspense>
              <Guard>{props.children}</Guard>
            </Suspense>
          </>
        )}
      >
        <FileRoutes />
      </Router>
    </QueryClientProvider>
  );
}
