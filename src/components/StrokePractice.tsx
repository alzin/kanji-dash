import { useEffect, useId, useRef, useState, type PointerEvent } from "react";
import type { Kanji } from "@/data/n5/types";
import { play } from "@/lib/sfx";
import { recordProduction } from "@/lib/srs";
import {
  STROKE_BOX,
  judgeStroke,
  scoreStrokes,
  strokeFeedback,
  strokePath,
  type Point,
  type StrokeData,
  type StrokeScore,
} from "@/lib/stroke-order";
import { StrokeAnimation, useStrokes } from "./StrokeOrder";

const SIZE = 320;
const INK = "#29251e";
const RED = "#b03a2e";
const HINT = "#2f6f8f";

type Feedback = { text: string; tone: "good" | "bad" | "info" };

export function StrokePractice({ kanji }: { kanji: Kanji }) {
  const { strokes, retry } = useStrokes(kanji.c);
  return (
    <div className="min-w-0">
      {Array.isArray(strokes) ? (
        <StrokePad key={kanji.c} kanji={kanji} strokes={strokes} />
      ) : (
        <div className="mx-auto w-full max-w-[clamp(204px,calc(100svh_-_450px_-_env(safe-area-inset-top,0px)_-_env(safe-area-inset-bottom,0px)),320px)] md:max-w-[320px]">
          <div className="ink-sheet flex aspect-square w-full items-center justify-center rounded-xl border-2 border-border font-serif text-[12rem] leading-none text-[#29251e]/20 shadow-inner">
            {kanji.c}
          </div>
          <p role="status" className="mt-2 flex min-h-10 items-center gap-3 text-xs text-muted-foreground">
            {strokes === undefined ? "Loading stroke order…" : "Stroke order isn’t available right now."}
            {strokes !== undefined && (
              <button type="button" onClick={retry} className="min-h-11 rounded-lg border border-border bg-surface px-3 font-bold shadow-e1">Try again</button>
            )}
          </p>
        </div>
      )}
    </div>
  );
}

function StrokePad({ kanji, strokes }: { kanji: Kanji; strokes: StrokeData }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const activePointer = useRef<number | null>(null);
  const trail = useRef<Point[]>([]);
  const instructionsId = useId();
  const [done, setDone] = useState(0);
  const [misses, setMisses] = useState<number[]>(() => strokes.map(() => 0));
  const [demo, setDemo] = useState(1);
  const [hint, setHint] = useState<{ index: number; run: number } | null>(null);
  const [miss, setMiss] = useState<{ d: string; run: number } | null>(null);
  const [feedback, setFeedback] = useState<Feedback | null>(null);
  const [result, setResult] = useState<StrokeScore | null>(null);
  const total = strokes.length;
  const slips = misses.reduce((sum, m) => sum + m, 0);

  useEffect(() => () => {
    const canvas = canvasRef.current;
    if (canvas && activePointer.current !== null && canvas.hasPointerCapture(activePointer.current)) {
      canvas.releasePointerCapture(activePointer.current);
    }
  }, []);

  const clearInk = () => {
    canvasRef.current?.getContext("2d")?.clearRect(0, 0, SIZE, SIZE);
  };

  const reset = () => {
    const canvas = canvasRef.current;
    if (canvas && activePointer.current !== null && canvas.hasPointerCapture(activePointer.current)) {
      canvas.releasePointerCapture(activePointer.current);
    }
    activePointer.current = null;
    trail.current = [];
    clearInk();
    setDone(0);
    setMisses(strokes.map(() => 0));
    setHint(null);
    setMiss(null);
    setFeedback(null);
    setResult(null);
    setDemo(0);
  };

  const watch = () => {
    setHint(null);
    setMiss(null);
    setDemo((n) => n + 1);
    setFeedback({ text: `Watch the ${total} ${total === 1 ? "stroke" : "strokes"} in order, then write.`, tone: "info" });
  };

  const finish = (nextMisses: number[]) => {
    const score = scoreStrokes(nextMisses);
    setResult(score);
    if (score.pass) recordProduction(kanji.c, true);
    play(score.pass ? "dojoPass" : "dojoFail");
    const wrong = score.total - score.firstTry;
    setFeedback({
      tone: score.pass ? "good" : "bad",
      text: score.pass
        ? `Stamped! ${score.firstTry} of ${score.total} strokes right first time.`
        : `Done, with ${wrong} ${wrong === 1 ? "stroke" : "strokes"} out of order or off. Clear and try for the stamp.`,
    });
  };

  const judge = (points: Point[]) => {
    if (done >= total) return;
    const verdict = judgeStroke(points, strokes, done);
    const text = strokeFeedback(verdict, strokes, done);
    if (verdict.kind === "match") {
      play("strokeEnd");
      setMiss(null);
      setHint(null);
      const next = done + 1;
      setDone(next);
      if (next >= total) finish(misses);
      else setFeedback({ text, tone: "good" });
      return;
    }
    play("wrong");
    const nextMisses = misses.map((m, i) => (i === done ? m + 1 : m));
    setMisses(nextMisses);
    setMiss({ d: strokePath(points), run: Date.now() });
    setHint({ index: done, run: Date.now() });
    setFeedback({ text, tone: "bad" });
  };

  const pos = (e: PointerEvent<HTMLCanvasElement>) => {
    const r = canvasRef.current!.getBoundingClientRect();
    return {
      x: ((e.clientX - r.left) / r.width) * SIZE,
      y: ((e.clientY - r.top) / r.height) * SIZE,
    };
  };

  const remember = (p: Point) => {
    trail.current.push({ x: (p.x / SIZE) * STROKE_BOX, y: (p.y / SIZE) * STROKE_BOX });
  };

  const endStroke = (e: PointerEvent<HTMLCanvasElement>) => {
    if (activePointer.current !== e.pointerId) return;
    activePointer.current = null;
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
    const points = trail.current;
    trail.current = [];
    clearInk();
    judge(points);
  };

  const status = feedback?.text ?? (done === 0 ? `Write stroke 1 of ${total}. Swipe outside the square to scroll.` : `Write stroke ${done + 1} of ${total}.`);

  return (
    <>
      <div className="relative mx-auto w-full max-w-[clamp(204px,calc(100svh_-_450px_-_env(safe-area-inset-top,0px)_-_env(safe-area-inset-bottom,0px)),320px)] ink-sheet overflow-hidden rounded-xl border-2 border-border shadow-inner md:max-w-[320px]">
        <svg viewBox={`0 0 ${STROKE_BOX} ${STROKE_BOX}`} aria-hidden="true" className="pointer-events-none absolute inset-0 block h-full w-full">
          <g stroke={INK} strokeOpacity={0.12} strokeWidth={0.4} strokeDasharray="2 2">
            <line x1={STROKE_BOX / 2} y1={0} x2={STROKE_BOX / 2} y2={STROKE_BOX} />
            <line x1={0} y1={STROKE_BOX / 2} x2={STROKE_BOX} y2={STROKE_BOX / 2} />
          </g>
          <g fill="none" stroke={INK} strokeOpacity={demo ? 0.08 : 0.18} strokeWidth={5} strokeLinecap="round" strokeLinejoin="round" data-testid="stroke-guide">
            {strokes.map((stroke, i) => <path key={i} d={strokePath(stroke)} />)}
          </g>
          <g fill="none" stroke={INK} strokeWidth={5} strokeLinecap="round" strokeLinejoin="round" data-testid="stroke-done">
            {strokes.slice(0, done).map((stroke, i) => <path key={i} d={strokePath(stroke)} />)}
          </g>
          {demo > 0 && <StrokeAnimation key={`demo${demo}`} strokes={strokes} numbers color={INK} width={5} />}
          {hint && <StrokeAnimation key={`hint${hint.run}`} strokes={strokes} only={hint.index} numbers color={HINT} width={5} />}
          {miss && <path key={miss.run} d={miss.d} className="stroke-miss" fill="none" stroke={RED} strokeWidth={4} strokeLinecap="round" strokeLinejoin="round" />}
        </svg>
        <canvas
          ref={canvasRef}
          width={SIZE}
          height={SIZE}
          aria-label={`Trace ${kanji.c}`}
          aria-describedby={instructionsId}
          className="relative z-10 block aspect-square w-full touch-none select-none"
          onPointerDown={(e) => {
            if (activePointer.current !== null || e.button !== 0) return;
            e.preventDefault();
            if (done >= total) reset();
            activePointer.current = e.pointerId;
            canvasRef.current!.setPointerCapture(e.pointerId);
            setDemo(0);
            setMiss(null);
            const ctx = canvasRef.current!.getContext("2d")!;
            const p = pos(e);
            trail.current = [];
            remember(p);
            ctx.strokeStyle = RED;
            ctx.fillStyle = RED;
            ctx.lineWidth = 14;
            ctx.lineCap = "round";
            ctx.lineJoin = "round";
            ctx.beginPath();
            ctx.arc(p.x, p.y, ctx.lineWidth / 2, 0, Math.PI * 2);
            ctx.fill();
            ctx.beginPath();
            ctx.moveTo(p.x, p.y);
          }}
          onPointerMove={(e) => {
            if (activePointer.current !== e.pointerId) return;
            const ctx = canvasRef.current!.getContext("2d")!;
            const events = e.nativeEvent.getCoalescedEvents?.() ?? [];
            for (const event of events.length ? events : [e.nativeEvent]) {
              const r = canvasRef.current!.getBoundingClientRect();
              const p = { x: ((event.clientX - r.left) / r.width) * SIZE, y: ((event.clientY - r.top) / r.height) * SIZE };
              remember(p);
              ctx.lineTo(p.x, p.y);
            }
            ctx.stroke();
          }}
          onPointerUp={endStroke}
          onPointerCancel={endStroke}
          onLostPointerCapture={endStroke}
        />
        {result?.pass && (
          <div aria-hidden="true" className="dojo-stamp">
            印
          </div>
        )}
      </div>
      <div className="mt-2 text-sm sm:mt-3">
        <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
          <span className="text-muted-foreground">
            Strokes: <b key={done} className={`tabular-nums text-foreground${done > 0 ? " hud-pop-left" : ""}`}>{done}</b> / {total}
          </span>
          <span className="text-muted-foreground">
            Order slips: <b className={`tabular-nums ${slips ? "text-primary" : "text-foreground"}`}>{slips}</b>
          </span>
        </div>
        <p
          id={instructionsId}
          role="status"
          className={`mt-1 flex min-h-10 items-center text-xs leading-5 ${feedback?.tone === "good" ? "font-bold text-success" : feedback?.tone === "bad" ? "font-bold text-primary" : "text-muted-foreground"}`}
        >
          {status}
        </p>
        <div className="mt-2 grid grid-cols-2 gap-2 sm:mt-3">
          <button type="button" onClick={reset} className="min-h-11 rounded-lg border border-border bg-surface px-4 py-2.5 font-bold shadow-e1 transition-colors hover:bg-secondary active:bg-secondary">
            Clear
          </button>
          <button type="button" onClick={watch} className="min-h-11 rounded-lg bg-primary px-4 py-2.5 font-bold text-primary-foreground shadow-e1 transition-colors hover:bg-primary-hover active:bg-primary-hover">
            Watch order
          </button>
        </div>
      </div>
    </>
  );
}
