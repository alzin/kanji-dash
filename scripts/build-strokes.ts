import { mkdir, readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { LEVELS, kanjiOfLevel } from "../src/data";

const SOURCE = "https://raw.githubusercontent.com/KanjiVG/kanjivg/master/kanji";
const CACHE = resolve(process.env.KANJIVG_CACHE ?? "/tmp/kanjivg-cache");
const OUT = resolve(import.meta.dirname, "../src/data/strokes");
const CURVE_STEPS = 16;
const TOLERANCE = 0.3;

type Point = [number, number];

function tokenize(d: string) {
  return d.match(/[MmLlHhVvCcSsZz]|-?(?:\d+\.?\d*|\.\d+)(?:e-?\d+)?/g) ?? [];
}

function cubic(p0: Point, p1: Point, p2: Point, p3: Point, out: Point[]) {
  for (let i = 1; i <= CURVE_STEPS; i++) {
    const t = i / CURVE_STEPS, u = 1 - t;
    out.push([
      u * u * u * p0[0] + 3 * u * u * t * p1[0] + 3 * u * t * t * p2[0] + t * t * t * p3[0],
      u * u * u * p0[1] + 3 * u * u * t * p1[1] + 3 * u * t * t * p2[1] + t * t * t * p3[1],
    ]);
  }
}

export function flattenPath(d: string): Point[] {
  const tokens = tokenize(d);
  const points: Point[] = [];
  let i = 0, command = "", cursor: Point = [0, 0], start: Point = [0, 0], control: Point | null = null;
  const num = () => Number(tokens[i++]);
  while (i < tokens.length) {
    if (/[A-Za-z]/.test(tokens[i]!)) command = tokens[i++]!;
    const relative = command === command.toLowerCase();
    const base = (p: Point): Point => relative ? [cursor[0] + p[0], cursor[1] + p[1]] : p;
    switch (command.toUpperCase()) {
      case "M": {
        cursor = base([num(), num()]);
        start = cursor;
        points.push(cursor);
        command = relative ? "l" : "L";
        control = null;
        break;
      }
      case "L": {
        cursor = base([num(), num()]);
        points.push(cursor);
        control = null;
        break;
      }
      case "H": {
        cursor = [relative ? cursor[0] + num() : num(), cursor[1]];
        points.push(cursor);
        control = null;
        break;
      }
      case "V": {
        cursor = [cursor[0], relative ? cursor[1] + num() : num()];
        points.push(cursor);
        control = null;
        break;
      }
      case "C": {
        const c1 = base([num(), num()]), c2 = base([num(), num()]), end = base([num(), num()]);
        cubic(cursor, c1, c2, end, points);
        control = c2;
        cursor = end;
        break;
      }
      case "S": {
        const c1: Point = control ? [2 * cursor[0] - control[0], 2 * cursor[1] - control[1]] : cursor;
        const c2 = base([num(), num()]), end = base([num(), num()]);
        cubic(cursor, c1, c2, end, points);
        control = c2;
        cursor = end;
        break;
      }
      case "Z": {
        cursor = start;
        points.push(cursor);
        control = null;
        break;
      }
      default:
        throw new Error(`Unsupported path command ${command} in ${d}`);
    }
  }
  return points;
}

function distanceToSegment(p: Point, a: Point, b: Point) {
  const dx = b[0] - a[0], dy = b[1] - a[1];
  const length = dx * dx + dy * dy;
  const t = length ? Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / length)) : 0;
  return Math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dy);
}

function simplify(points: Point[]): Point[] {
  if (points.length < 3) return points;
  let worst = 0, index = 0;
  for (let i = 1; i < points.length - 1; i++) {
    const distance = distanceToSegment(points[i]!, points[0]!, points[points.length - 1]!);
    if (distance > worst) { worst = distance; index = i; }
  }
  if (worst <= TOLERANCE) return [points[0]!, points[points.length - 1]!];
  return [...simplify(points.slice(0, index + 1)).slice(0, -1), ...simplify(points.slice(index))];
}

async function source(char: string) {
  const name = `${char.codePointAt(0)!.toString(16).padStart(5, "0")}.svg`;
  const cached = resolve(CACHE, name);
  try {
    return await readFile(cached, "utf8");
  } catch {
    const response = await fetch(`${SOURCE}/${name}`);
    if (!response.ok) throw new Error(`KanjiVG has no file for ${char} (${response.status})`);
    const text = await response.text();
    await writeFile(cached, text);
    return text;
  }
}

export function strokesFromSvg(svg: string) {
  const paths = [...svg.matchAll(/<path\b[^>]*\bid="kvg:[0-9a-f]+-s(\d+)"[^>]*\bd="([^"]+)"/g)];
  return paths
    .sort((a, b) => Number(a[1]) - Number(b[1]))
    .map((match) => simplify(flattenPath(match[2]!)).flatMap(([x, y]) => [Math.round(x * 10) / 10, Math.round(y * 10) / 10]));
}

async function main() {
  await mkdir(CACHE, { recursive: true });
  await mkdir(OUT, { recursive: true });
  const mismatches: string[] = [];
  for (const level of LEVELS) {
    const kanji = kanjiOfLevel(level);
    const entries: [string, number[][]][] = [];
    for (let i = 0; i < kanji.length; i += 12) {
      const batch = await Promise.all(kanji.slice(i, i + 12).map(async (k) => [k.c, strokesFromSvg(await source(k.c))] as [string, number[][]]));
      entries.push(...batch);
    }
    for (const [char, strokes] of entries) {
      const expected = kanji.find((k) => k.c === char)!.strokes;
      if (strokes.length !== expected) mismatches.push(`${level} ${char}: card ${expected}, KanjiVG ${strokes.length}`);
    }
    await writeFile(resolve(OUT, `${level.toLowerCase()}.json`), `${JSON.stringify(Object.fromEntries(entries))}\n`);
    console.log(`${level}: ${entries.length} kanji`);
  }
  if (mismatches.length) console.log(`Stroke count differences:\n${mismatches.join("\n")}`);
}

if (import.meta.url === `file://${process.argv[1]}`) await main();
