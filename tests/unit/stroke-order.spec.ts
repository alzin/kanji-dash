import { expect, test } from "@playwright/test";
import { allKanji } from "../../src/data";
import n5 from "../../src/data/strokes/n5.json" with { type: "json" };
import n4 from "../../src/data/strokes/n4.json" with { type: "json" };
import n3 from "../../src/data/strokes/n3.json" with { type: "json" };
import n2 from "../../src/data/strokes/n2.json" with { type: "json" };
import { judgeStroke, parseStrokes, resample, scoreStrokes, strokeDirection, strokeFeedback, type Point } from "../../src/lib/stroke-order";

const table: Record<string, number[][]> = { ...n5, ...n4, ...n3, ...n2 };
const strokesOf = (char: string) => parseStrokes(table[char]!);
const wobble = (points: Point[], amount: number) => resample(points, 30).map((p, i) => ({ x: p.x + Math.sin(i * 0.5) * amount, y: p.y + Math.cos(i * 0.4) * amount }));

test("every kanji in the game has KanjiVG strokes matching its stroke count", () => {
  for (const kanji of allKanji) {
    expect(table[kanji.c], kanji.c).toBeDefined();
    expect(table[kanji.c]!.length, kanji.c).toBe(kanji.strokes);
  }
});

test("each stroke drawn in order with a shaky hand matches", () => {
  for (const char of ["右", "書", "必", "飛", "九"]) {
    const strokes = strokesOf(char);
    strokes.forEach((stroke, i) => {
      expect(judgeStroke(wobble(stroke, 2.5), strokes, i), `${char} stroke ${i + 1}`).toEqual({ kind: "match" });
    });
  }
});

test("right and left start with different strokes", () => {
  const right = strokesOf("右");
  expect(judgeStroke(right[1]!, right, 0)).toEqual({ kind: "order", drew: 1 });
  const left = strokesOf("左");
  expect(judgeStroke(left[0]!, left, 0)).toEqual({ kind: "match" });
  expect(judgeStroke(left[1]!, left, 0)).toEqual({ kind: "order", drew: 1 });
});

test("drawing three's bottom line first is an order slip", () => {
  const three = strokesOf("三");
  expect(judgeStroke(three[2]!, three, 0)).toEqual({ kind: "order", drew: 2 });
  expect(judgeStroke(three[1]!, three, 0)).toEqual({ kind: "order", drew: 1 });
});

test("a reversed stroke is a direction slip", () => {
  const one = strokesOf("一");
  expect(judgeStroke([...one[0]!].reverse(), one, 0)).toEqual({ kind: "direction" });
  const ten = strokesOf("十");
  expect(judgeStroke([...ten[1]!].reverse(), ten, 1)).toEqual({ kind: "direction" });
});

test("scribbles, taps and far away lines do not count", () => {
  const one = strokesOf("一");
  expect(judgeStroke([{ x: 50, y: 50 }], one, 0)).toEqual({ kind: "shape" });
  expect(judgeStroke([{ x: 10, y: 90 }, { x: 95, y: 92 }], one, 0)).toEqual({ kind: "shape" });
  expect(judgeStroke([{ x: 54, y: 10 }, { x: 54, y: 100 }], one, 0)).toEqual({ kind: "shape" });
  const scribble = Array.from({ length: 40 }, (_, i) => ({ x: 10 + (i % 2) * 85, y: 52 + (i % 3) }));
  expect(judgeStroke(scribble, one, 0)).toEqual({ kind: "shape" });
});

test("directions read naturally", () => {
  expect(strokeDirection(strokesOf("一")[0]!)).toBe("left to right");
  expect(strokeDirection(strokesOf("十")[1]!)).toBe("top to bottom");
  expect(strokeDirection(strokesOf("人")[0]!)).toBe("top-right to bottom-left");
  expect(strokeDirection(strokesOf("人")[1]!)).toBe("top-left to bottom-right");
});

test("feedback names the stroke the player should draw", () => {
  const right = strokesOf("右");
  expect(strokeFeedback({ kind: "order", drew: 1 }, right, 0)).toBe("That's stroke 2. Stroke 1 comes first: top-right to bottom-left.");
  expect(strokeFeedback({ kind: "direction" }, right, 1)).toBe("Right place, wrong way. Draw stroke 2 left to right.");
});

test("the stamp needs three quarters of strokes right first time", () => {
  expect(scoreStrokes([0, 0, 0, 0])).toEqual({ firstTry: 4, total: 4, pct: 100, pass: true });
  expect(scoreStrokes([0, 2, 0, 0])).toEqual({ firstTry: 3, total: 4, pct: 75, pass: true });
  expect(scoreStrokes([0, 1, 1, 0])).toMatchObject({ pct: 50, pass: false });
  expect(scoreStrokes([1])).toMatchObject({ pct: 0, pass: false });
  expect(scoreStrokes([])).toMatchObject({ pass: false });
});
