import { kanjiByChar, levelOfChapter } from "@/data";
import type { JLPTLevel } from "@/data";

export const STROKE_BOX = 109;

export type Point = { x: number; y: number };
export type StrokeData = Point[][];

export type StrokeVerdict =
  | { kind: "match" }
  | { kind: "direction" }
  | { kind: "order"; drew: number }
  | { kind: "shape" };

const SAMPLES = 24;
const MATCH_DISTANCE = 14;
const ORDER_PREFERENCE = 0.6;

const loaders: Record<JLPTLevel, () => Promise<{ default: Record<string, number[][]> }>> = {
  N5: () => import("@/data/strokes/n5.json"),
  N4: () => import("@/data/strokes/n4.json"),
  N3: () => import("@/data/strokes/n3.json"),
  N2: () => import("@/data/strokes/n2.json"),
};

const levelCache = new Map<JLPTLevel, Promise<Record<string, number[][]>>>();

export function parseStrokes(flat: number[][]): StrokeData {
  return flat.map((stroke) => {
    const points: Point[] = [];
    for (let i = 0; i + 1 < stroke.length; i += 2) points.push({ x: stroke[i]!, y: stroke[i + 1]! });
    return points;
  });
}

export async function loadStrokes(char: string): Promise<StrokeData | null> {
  const kanji = kanjiByChar.get(char);
  const level = kanji ? levelOfChapter(kanji.ch) : undefined;
  if (!level) return null;
  let pending = levelCache.get(level);
  if (!pending) {
    pending = loaders[level]().then((module) => module.default);
    pending.catch(() => levelCache.delete(level));
    levelCache.set(level, pending);
  }
  const table = await pending;
  const flat = table[char];
  return flat ? parseStrokes(flat) : null;
}

export function strokePath(points: Point[]) {
  return points.map((p, i) => `${i ? "L" : "M"}${p.x} ${p.y}`).join("");
}

export function pathLength(points: Point[]) {
  let length = 0;
  for (let i = 1; i < points.length; i++) length += Math.hypot(points[i]!.x - points[i - 1]!.x, points[i]!.y - points[i - 1]!.y);
  return length;
}

export function resample(points: Point[], count = SAMPLES): Point[] {
  if (points.length === 0) return [];
  const total = pathLength(points);
  if (points.length === 1 || total === 0) return Array.from({ length: count }, () => ({ ...points[0]! }));
  const step = total / (count - 1);
  const out: Point[] = [{ ...points[0]! }];
  let segment = 1, walked = 0;
  for (let n = 1; n < count - 1; n++) {
    const target = n * step;
    while (segment < points.length - 1 && walked + segmentLength(points, segment) < target) {
      walked += segmentLength(points, segment);
      segment++;
    }
    const a = points[segment - 1]!, b = points[segment]!;
    const length = segmentLength(points, segment);
    const t = length ? Math.min(1, (target - walked) / length) : 0;
    out.push({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });
  }
  out.push({ ...points[points.length - 1]! });
  return out;
}

function segmentLength(points: Point[], index: number) {
  return Math.hypot(points[index]!.x - points[index - 1]!.x, points[index]!.y - points[index - 1]!.y);
}

function meanDistance(a: Point[], b: Point[]) {
  let sum = 0;
  for (let i = 0; i < a.length; i++) sum += Math.hypot(a[i]!.x - b[i]!.x, a[i]!.y - b[i]!.y);
  return sum / a.length;
}

function lengthFits(drawn: number, expected: number) {
  const floor = Math.max(expected, 12);
  return drawn >= Math.min(expected * 0.4, floor * 0.4) && drawn <= floor * 2.5;
}

function distanceTo(drawn: Point[], expected: Point[]) {
  return meanDistance(drawn, resample(expected));
}

export function judgeStroke(drawn: Point[], strokes: StrokeData, index: number): StrokeVerdict {
  const expected = strokes[index];
  if (!expected || drawn.length === 0) return { kind: "shape" };
  const sampled = resample(drawn);
  const drawnLength = pathLength(resample(drawn, 12));
  const forward = distanceTo(sampled, expected);
  const fits = lengthFits(drawnLength, pathLength(expected));

  let rival = -1, rivalDistance = Infinity;
  for (let j = index + 1; j < strokes.length; j++) {
    if (!lengthFits(drawnLength, pathLength(strokes[j]!))) continue;
    const distance = distanceTo(sampled, strokes[j]!);
    if (distance < rivalDistance) { rival = j; rivalDistance = distance; }
  }

  if (fits && forward <= MATCH_DISTANCE && !(rival >= 0 && rivalDistance < forward * ORDER_PREFERENCE)) return { kind: "match" };
  if (rival >= 0 && rivalDistance <= MATCH_DISTANCE && rivalDistance < forward) return { kind: "order", drew: rival };
  const backward = meanDistance([...sampled].reverse(), resample(expected));
  if (fits && backward <= MATCH_DISTANCE && backward < forward) return { kind: "direction" };
  return { kind: "shape" };
}

const DIRECTIONS = ["left to right", "top-left to bottom-right", "top to bottom", "top-right to bottom-left", "right to left", "bottom-right to top-left", "bottom to top", "bottom-left to top-right"];

export function strokeDirection(points: Point[]) {
  const start = points[0], end = points[points.length - 1];
  if (!start || !end) return DIRECTIONS[0]!;
  const angle = Math.atan2(end.y - start.y, end.x - start.x);
  const sector = Math.round(angle / (Math.PI / 4));
  return DIRECTIONS[(sector + 8) % 8]!;
}

export type StrokeScore = { firstTry: number; total: number; pct: number; pass: boolean };

export function scoreStrokes(misses: number[]): StrokeScore {
  const total = misses.length;
  const firstTry = misses.filter((m) => m === 0).length;
  const pct = total ? Math.round(firstTry * 100 / total) : 0;
  return { firstTry, total, pct, pass: total > 0 && firstTry * 100 >= total * 75 };
}

export function strokeFeedback(verdict: StrokeVerdict, strokes: StrokeData, index: number) {
  const number = index + 1;
  const direction = strokeDirection(strokes[index] ?? []);
  switch (verdict.kind) {
    case "match":
      return index + 1 >= strokes.length ? "Every stroke in order." : `Stroke ${number} ✓`;
    case "direction":
      return `Right place, wrong way. Draw stroke ${number} ${direction}.`;
    case "order":
      return `That's stroke ${verdict.drew + 1}. Stroke ${number} comes first: ${direction}.`;
    case "shape":
      return `Not quite. Stroke ${number} goes ${direction}. Watch the hint and try again.`;
  }
}
