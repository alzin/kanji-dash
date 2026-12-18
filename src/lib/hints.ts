import { useEffect, useState, useSyncExternalStore } from "react";
import type { SaveData } from "./srs";
import { hasRunnerProgress } from "./firefly-progress";

export const HINTS_KEY = "kanji-dash-hints-v1";

export const HINT_IDS = [
  "map-steps",
  "stack-first-stone",
  "stack-ink",
  "stack-meaning",
  "stack-full",
  "firefly-heart",
  "firefly-new-word",
  "tour-map",
  "tour-learn",
  "tour-stack",
  "tour-firefly",
  "tour-seal",
] as const;

export type HintId = typeof HINT_IDS[number];

const listeners = new Set<() => void>();
let cached = "";
let seen = new Set<HintId>();
let replay = false;
const REPLAY = "replay";

function read(): Set<HintId> {
  if (typeof window === "undefined") return seen;
  let raw = "";
  try { raw = window.localStorage.getItem(HINTS_KEY) ?? ""; }
  catch {}
  if (raw === cached) return seen;
  cached = raw;
  let list: unknown = [];
  try { list = JSON.parse(raw || "[]"); }
  catch {}
  seen = new Set(Array.isArray(list) ? HINT_IDS.filter((id) => list.includes(id)) : []);
  replay = Array.isArray(list) && list.includes(REPLAY);
  return seen;
}

function write(next: Set<HintId>, again = replay): void {
  const raw = JSON.stringify(again ? [...next, REPLAY] : [...next]);
  seen = next;
  replay = again;
  try {
    window.localStorage.setItem(HINTS_KEY, raw);
    cached = raw;
  }
  catch {}
  listeners.forEach((listener) => listener());
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  const onStorage = (event: StorageEvent) => {
    if (event.key === HINTS_KEY || event.key === null) listener();
  };
  window.addEventListener("storage", onStorage);
  return () => {
    listeners.delete(listener);
    window.removeEventListener("storage", onStorage);
  };
}

const EMPTY = new Set<HintId>();

export function useHintsSeen(): ReadonlySet<HintId> {
  return useSyncExternalStore(subscribe, read, () => EMPTY);
}

export function hintsSeenNow(): ReadonlySet<HintId> {
  return read();
}

export function markHint(id: HintId): void {
  const current = read();
  if (current.has(id)) return;
  write(new Set([...current, id]));
}

export const TOUR_IDS = ["tour-map", "tour-learn", "tour-stack", "tour-firefly", "tour-seal"] as const satisfies readonly HintId[];

export function skipTutorial(): void {
  const current = read();
  write(new Set([...current, ...TOUR_IDS, "stack-first-stone"]));
}

export function resetHints(): void {
  write(new Set(), true);
}

function knownFromSave(save: SaveData, id: HintId): boolean {
  const sealed = save.clearedChapters.length > 0;
  if (id === "map-steps") return sealed;
  if (id === "tour-map" || id === "tour-learn") return sealed || save.runsCompleted > 0;
  if (id === "tour-stack") return sealed || (save.stack?.sheetsCleared ?? 0) > 0;
  if (id === "tour-firefly") return sealed || hasRunnerProgress(save);
  if (id.startsWith("stack-")) return sealed || (save.stack?.sheetsCleared ?? 0) > 0;
  if (id.startsWith("firefly-")) return sealed || hasRunnerProgress(save);
  return sealed;
}

export function needsHint(save: SaveData, seenHints: ReadonlySet<HintId>, id: HintId): boolean {
  read();
  return !seenHints.has(id) && (replay || !knownFromSave(save, id));
}

export function useTour(id: HintId, save: SaveData, ready = true) {
  const seenHints = useHintsSeen();
  const [started, setStarted] = useState<boolean | null>(null);
  const [index, setIndex] = useState(0);
  useEffect(() => {
    if (ready && started === null) setStarted(needsHint(save, hintsSeenNow(), id));
  }, [ready, started, save, id]);
  const active = ready && started === true && !seenHints.has(id);
  return {
    active,
    index,
    setIndex,
    next: (total: number) => setIndex((i) => {
      if (i + 1 >= total) { markHint(id); return i; }
      return i + 1;
    }),
    finish: () => markHint(id),
    skip: () => skipTutorial(),
  };
}
