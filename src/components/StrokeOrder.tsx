import { useEffect, useState } from "react";
import type { Kanji } from "@/data/n5/types";
import { STROKE_BOX, loadStrokes, pathLength, strokePath, type StrokeData } from "@/lib/stroke-order";

const GAP = 0.18;

export function strokeTimeline(strokes: StrokeData, indices: number[]) {
  let time = 0;
  return indices.map((index) => {
    const duration = 0.3 + (pathLength(strokes[index] ?? []) / STROKE_BOX) * 0.7;
    const entry = { index, start: time, duration };
    time += duration + GAP;
    return entry;
  });
}

function labelSpots(strokes: StrokeData, indices: number[]) {
  const placed: { index: number; x: number; y: number }[] = [];
  for (const index of indices) {
    const head = strokes[index]![0]!;
    let x = Math.min(STROKE_BOX - 4, Math.max(4, head.x - 4));
    const y = Math.min(STROKE_BOX - 2, Math.max(7, head.y - 3));
    for (let tries = 0; tries < 4 && placed.some((p) => Math.abs(p.x - x) < 6 && Math.abs(p.y - y) < 6); tries++) {
      x = x + 6 > STROKE_BOX - 4 ? x - 12 : x + 6;
    }
    placed.push({ index, x, y });
  }
  return placed;
}

export function StrokeAnimation({ strokes, only, numbers = false, color, width = 4, halo = "#f4ecd8", numberColor = "#b03a2e" }: {
  strokes: StrokeData;
  only?: number;
  numbers?: boolean;
  color: string;
  width?: number;
  halo?: string;
  numberColor?: string;
}) {
  const timeline = strokeTimeline(strokes, only === undefined ? strokes.map((_, i) => i) : [only]);
  return (
    <g fill="none" stroke={color} strokeWidth={width} strokeLinecap="round" strokeLinejoin="round">
      {timeline.map(({ index, start, duration }) => (
        <path
          key={index}
          d={strokePath(strokes[index]!)}
          pathLength={1}
          className="stroke-draw"
          style={{ animationDelay: `${start}s`, animationDuration: `${duration}s` }}
        />
      ))}
      {numbers && labelSpots(strokes, timeline.map((entry) => entry.index)).map(({ index, x, y }, n) => {
        const start = timeline[n]!.start;
        return (
          <text
            key={`n${index}`}
            x={x}
            y={y}
            className="stroke-number"
            style={{ animationDelay: `${start}s`, fill: numberColor, stroke: halo }}
            strokeWidth={1.6}
            paintOrder="stroke"
            fontSize={7}
            fontWeight={800}
            textAnchor="middle"
          >
            {index + 1}
          </text>
        );
      })}
    </g>
  );
}

export function useStrokes(char: string) {
  const [state, setState] = useState<{ char: string; strokes: StrokeData | null | "error" } | null>(null);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let cancelled = false;
    loadStrokes(char).then(
      (strokes) => { if (!cancelled) setState({ char, strokes }); },
      () => { if (!cancelled) setState({ char, strokes: "error" }); },
    );
    return () => { cancelled = true; };
  }, [char, attempt]);
  const strokes = state?.char === char ? state.strokes : undefined;
  return { strokes, retry: () => setAttempt((n) => n + 1) };
}

export function StrokeOrderTile({ kanji, className = "" }: { kanji: Kanji; className?: string }) {
  const { strokes } = useStrokes(kanji.c);
  const [run, setRun] = useState(0);
  const ready = Array.isArray(strokes);
  return (
    <button
      type="button"
      disabled={!ready}
      onClick={() => setRun((n) => n + 1)}
      aria-label={`Play the stroke order of ${kanji.c}, ${kanji.strokes} ${kanji.strokes === 1 ? "stroke" : "strokes"}`}
      className={`group relative flex shrink-0 items-center justify-center overflow-hidden ${className}`}
    >
      {run > 0 && ready ? (
        <svg key={run} viewBox={`0 0 ${STROKE_BOX} ${STROKE_BOX}`} aria-hidden="true" className="absolute inset-[6%] h-[88%] w-[88%]">
          <StrokeAnimation strokes={strokes} numbers color="currentColor" width={5} halo="var(--paper)" numberColor="var(--primary)" />
        </svg>
      ) : (
        <span aria-hidden="true">{kanji.c}</span>
      )}
      {ready && (
        <span aria-hidden="true" className="absolute bottom-1 right-1 flex h-5 w-5 items-center justify-center rounded-full bg-primary text-[9px] text-primary-foreground shadow-e1 transition-transform group-hover:scale-110">
          {run > 0 ? "↻" : "▶"}
        </span>
      )}
    </button>
  );
}
