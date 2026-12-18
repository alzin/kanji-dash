import { API } from "./account";

export type UsageEvent = "first-learn" | "first-stack" | "first-stack-passed" | "first-rescue" | "first-seal";

const COUNTED_KEY = "kanji-dash-counted-v1";

function counted(): string[] {
  try {
    const list: unknown = JSON.parse(window.localStorage.getItem(COUNTED_KEY) || "[]");
    return Array.isArray(list) ? list.filter((item): item is string => typeof item === "string") : [];
  } catch {
    return [];
  }
}

function claim(event: UsageEvent): boolean {
  const list = counted();
  if (list.includes(event)) return false;
  try { window.localStorage.setItem(COUNTED_KEY, JSON.stringify([...list, event])); }
  catch { return false; }
  return true;
}

function send(event: UsageEvent): void {
  void fetch(`${API}/usage`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ event }),
    credentials: "omit",
    keepalive: true,
  }).catch(() => undefined);
}

export function countOnce(event: UsageEvent): void {
  if (typeof window === "undefined") return;
  const locks = navigator.locks;
  if (!locks) {
    if (claim(event)) send(event);
    return;
  }
  void locks.request(COUNTED_KEY, () => claim(event))
    .then((claimed) => { if (claimed) send(event); })
    .catch(() => undefined);
}
