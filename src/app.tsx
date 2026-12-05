// @refresh reload
import { Router, useLocation, A } from "@solidjs/router";
import { FileRoutes } from "@solidjs/start/router";
import { QueryClient, QueryClientProvider, useQuery } from "@tanstack/solid-query";
import { Show, Suspense } from "solid-js";
import { getUser, logout } from "~/api";
import "./app.css";

const queryClient = new QueryClient();

function Nav() {
  const loc = useLocation();
  const user = useQuery(() => ({ queryKey: ["user"], queryFn: () => getUser(), staleTime: 60_000 }));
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
            <Suspense>{props.children}</Suspense>
          </>
        )}
      >
        <FileRoutes />
      </Router>
    </QueryClientProvider>
  );
}
