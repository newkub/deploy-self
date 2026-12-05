import { Text, View } from "nsh";
import type { JSX } from "nsh";
import type { AppStatus } from "./api";

/** Shared text-input styling (nsh Input takes a style object, not classes). */
export const inputStyle = {
  fontSize: 14,
  padding: 8,
  borderWidth: 1,
  borderColor: "#3f3f46",
  borderRadius: 8,
  backgroundColor: "#18181b",
  color: "#fafafa",
} as const;

export function PageHeader(props: { title: string; subtitle?: string; children?: JSX.Element }) {
  return (
    <View class="flex-row items-start justify-between gap-3">
      <View class="flex-1">
        <Text class="text-2xl font-bold text-zinc-50">{props.title}</Text>
        <If when={props.subtitle}>
          <Text class="text-sm text-zinc-500 mt-0.5">{props.subtitle}</Text>
        </If>
      </View>
      <If when={props.children}>
        <View class="flex-row gap-2">{props.children}</View>
      </If>
    </View>
  );
}

const DOT_COLOR: Record<string, string> = {
  running: "#34d399",
  deploying: "#fbbf24",
  failed: "#f87171",
  stopped: "#52525b",
};

export function StatusDot(props: { status: string; size?: number }) {
  const s = props.size ?? 8;
  return (
    <View
      style={{
        width: s,
        height: s,
        borderRadius: s / 2,
        backgroundColor: DOT_COLOR[props.status] ?? DOT_COLOR.stopped,
      }}
    />
  );
}

const KIND_STYLE: Record<string, string> = {
  catalog: "bg-zinc-500/15 text-zinc-400",
  local: "bg-violet-500/15 text-violet-300",
  git: "bg-orange-500/15 text-orange-300",
  image: "bg-cyan-500/15 text-cyan-300",
};

export function KindChip(props: { kind?: string | null }) {
  const kind = props.kind ?? "catalog";
  return (
    <View class={`${KIND_STYLE[kind] ?? KIND_STYLE.catalog} px-1.5 py-0.5 rounded self-start`}>
      <Text class="text-[10px] font-semibold uppercase tracking-wide">{kind}</Text>
    </View>
  );
}

export function Btn(props: {
  label: string;
  onPress: () => void;
  kind?: "primary" | "danger" | "ghost";
  disabled?: boolean;
  small?: boolean;
}) {
  const kind = props.kind ?? "ghost";
  const cls =
    kind === "primary"
      ? "bg-sky-600 active:bg-sky-500"
      : kind === "danger"
        ? "bg-red-600/80 active:bg-red-500"
        : "bg-zinc-800 active:bg-zinc-700";
  const dis = props.disabled ? "opacity-40" : "";
  const size = props.small ? "px-3 py-1.5" : "px-4 py-2";
  return (
    <View
      onPress={props.disabled ? undefined : props.onPress}
      role="button"
      disabled={props.disabled}
      class={`${cls} ${dis} ${size} rounded-lg`}
    >
      <Text class={`${props.small ? "text-xs" : "text-sm"} font-medium text-white`}>
        {props.label}
      </Text>
    </View>
  );
}

const STATUS_STYLE: Record<AppStatus | "success" | "failed" | "deploying", string> = {
  running: "bg-emerald-500/15 text-emerald-400",
  stopped: "bg-zinc-500/15 text-zinc-400",
  failed: "bg-red-500/15 text-red-400",
  deploying: "bg-amber-500/15 text-amber-400",
  success: "bg-emerald-500/15 text-emerald-400",
};

export function Badge(props: { status: string }) {
  const cls = STATUS_STYLE[props.status as keyof typeof STATUS_STYLE] ?? STATUS_STYLE.stopped;
  return (
    <View class={`${cls} px-2 py-0.5 rounded-full self-start`}>
      <Text class="text-xs font-medium">{props.status}</Text>
    </View>
  );
}

export function Card(props: { children?: JSX.Element; onPress?: () => void; class?: string }) {
  return (
    <View
      onPress={props.onPress}
      role={props.onPress ? "button" : undefined}
      class={`bg-zinc-900 border border-zinc-800 rounded-xl p-4 ${props.class ?? ""} ${props.onPress ? "active:bg-zinc-800/60" : ""}`}
    >
      {props.children}
    </View>
  );
}

export function Field(props: {
  label: string;
  hint?: string;
  required?: boolean;
  children?: JSX.Element;
}) {
  return (
    <View class="gap-1.5">
      <View class="flex-row items-center gap-1">
        <Text class="text-sm text-zinc-300">{props.label}</Text>
        <If when={props.required}>
          <Text class="text-red-400">*</Text>
        </If>
      </View>
      {props.children}
      <If when={props.hint}>
        <Text class="text-xs text-zinc-500">{props.hint}</Text>
      </If>
    </View>
  );
}

export function Empty(props: { title: string; hint?: string }) {
  return (
    <View class="items-center gap-2 py-10">
      <Text class="text-4xl">📭</Text>
      <Text class="text-zinc-300 font-medium">{props.title}</Text>
      <If when={props.hint}>
        <Text class="text-sm text-zinc-500">{props.hint}</Text>
      </If>
    </View>
  );
}

export function ErrorText(props: { message: string }) {
  return <Text class="text-sm text-red-400">{props.message}</Text>;
}

export function timeAgo(ts: number) {
  const s = Math.floor((Date.now() - ts) / 1000);
  if (s < 60) return `${s}s ago`;
  if (s < 3600) return `${Math.floor(s / 60)}m ago`;
  if (s < 86400) return `${Math.floor(s / 3600)}h ago`;
  return `${Math.floor(s / 86400)}d ago`;
}
