import { Link } from "@tanstack/react-router";
import { useEffect, useMemo, useRef, useState, type PointerEvent, type ReactNode } from "react";
import { GameScreen } from "./GameScreen";
import { AppIcon } from "./AppIcon";
import { WordRuby } from "./WordRuby";
import { StrokePractice } from "./StrokePractice";
import { WordAudio, primeSpeech } from "./WordAudio";
import { haptic } from "@/lib/sfx";
import { levelOfChapter } from "@/data";
import { buildQuestion, selectLevel, useSave, vocabKana, type Question } from "@/lib/srs";
import { useTour } from "@/lib/hints";
import { Tour, type TourStep } from "./Tour";

const LEARN_TOUR: TourStep[] = [
  { target: ".flashcard", title: "Game 1: meet the words", body: "Each card shows a word in kanji, how it’s read above it, and what it means. Tap the speaker button to hear it in Japanese." },
  { target: "[aria-label='Words in this run']", title: "See every word", body: "Each bar is one word. It turns green once you’ve seen it. Swipe the card, or use the buttons at the bottom." },
  { target: "[data-tour='next-word']", title: "Next word", body: "When every bar is green, the button changes to Start stacking.", action: "Tap Next to see the next word." },
];

const primary = "min-h-12 rounded-xl bg-primary px-5 py-3 font-bold text-primary-foreground shadow-e1 transition-colors hover:bg-primary-hover disabled:bg-muted disabled:text-muted-foreground disabled:shadow-none";
const choice = "min-h-14 w-full rounded-xl border border-border bg-surface px-4 py-3 text-base font-bold shadow-e1 transition-colors hover:border-primary hover:bg-secondary disabled:opacity-60 disabled:hover:border-border disabled:hover:bg-surface";
const STEPS = ["Learn & write", "Recall", "Run"] as const;

export function RunPreparation({ questions, title, onStart, learnOnly: learnOnlyProp = false, checkpoint }: {
  questions: Question[];
  title: string;
  onStart: () => void;
  learnOnly?: boolean;
  checkpoint?: { chapter: number; rail: ReactNode };
}) {
  const learnOnly = learnOnlyProp || !!checkpoint;
  const save = useSave();
  const tour = useTour("tour-learn", save);
  const [stage, setStage] = useState<"learn" | "recall">("learn");
  const [index, setIndex] = useState(0);
  const [seen, setSeen] = useState<Set<number>>(() => new Set([0]));
  const [recallIndex, setRecallIndex] = useState(0);
  const [feedback, setFeedback] = useState<"correct" | "wrong" | null>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => { heading.current?.focus(); }, [stage]);
  const checks = useMemo(() => (["reading", "meaning"] as const).flatMap((type) =>
    questions.map((q) => buildQuestion(q.kanji, type, q.vocab)),
  ), [questions]);
  useEffect(() => {
    if (stage !== "recall" || feedback !== "correct") return;
    const timeout = window.setTimeout(() => {
      setFeedback(null);
      if (recallIndex + 1 === checks.length) onStart();
      else setRecallIndex(recallIndex + 1);
    }, 800);
    return () => window.clearTimeout(timeout);
  }, [stage, feedback, recallIndex, checks.length, onStart]);
  const word = questions[index]!;
  const touring = tour.active && stage === "learn" && questions.length > 1;
  useEffect(() => {
    if (touring && tour.index === LEARN_TOUR.length - 1 && index > 0) tour.finish();
  }, [touring, tour, index]);
  const check = checks[recallIndex]!;
  const allSeen = seen.size === questions.length;
  const step = stage === "learn" ? 0 : 1;
  const [enter, setEnter] = useState<"next" | "prev" | null>(null);
  const [drag, setDrag] = useState(0);
  const selectWord = (next: number) => {
    if (next < 0 || next >= questions.length || next === index) return;
    primeSpeech();
    haptic(12);
    setEnter(next > index ? "next" : "prev");
    setIndex(next);
    setSeen((current) => current.has(next) ? current : new Set(current).add(next));
  };
  const finishLearning = () => {
    if (learnOnly) onStart();
    else { setRecallIndex(0); setFeedback(null); setStage("recall"); }
  };
  const swipe = useRef<{ id: number; x: number; y: number; horizontal: boolean } | null>(null);
  const startSwipe = (e: PointerEvent<HTMLElement>) => {
    if (e.target instanceof Element && e.target.closest("[data-no-swipe], button, a")) return;
    swipe.current = { id: e.pointerId, x: e.clientX, y: e.clientY, horizontal: false };
  };
  const moveSwipe = (e: PointerEvent<HTMLElement>) => {
    const start = swipe.current;
    if (!start || start.id !== e.pointerId) return;
    const dx = e.clientX - start.x, dy = e.clientY - start.y;
    if (!start.horizontal && Math.abs(dx) > 10 && Math.abs(dx) > Math.abs(dy)) {
      start.horizontal = true;
      e.currentTarget.setPointerCapture(e.pointerId);
    }
    if (start.horizontal) setDrag(dx);
  };
  const endSwipe = (e: PointerEvent<HTMLElement>) => {
    const start = swipe.current;
    swipe.current = null;
    setDrag(0);
    if (!start || start.id !== e.pointerId || !start.horizontal) return;
    const dx = e.clientX - start.x;
    if (Math.abs(dx) > 60) selectWord(index + (dx < 0 ? 1 : -1));
  };
  const cancelSwipe = () => { swipe.current = null; setDrag(0); };
  const move = useRef(selectWord);
  move.current = selectWord;
  useEffect(() => {
    if (stage !== "learn") return;
    const key = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLElement && e.target.closest("input, textarea, select, [contenteditable]")) return;
      if (e.key === "ArrowRight") { e.preventDefault(); move.current(index + 1); }
      else if (e.key === "ArrowLeft") { e.preventDefault(); move.current(index - 1); }
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [stage, index]);

  return (
    <GameScreen back={checkpoint ? { stop: checkpoint.chapter } : {}}>
      {touring && <Tour label="Flashcards tour" steps={LEARN_TOUR} index={tour.index} onNext={() => tour.next(LEARN_TOUR.length)} onSkip={tour.skip} />}
      <div className={`mx-auto max-w-4xl overflow-x-clip px-4 ${stage === "learn" ? "pb-44" : "pb-12"}`}>
        <div className="mt-3 sm:mt-5">
          <p className="text-[11px] font-bold uppercase tracking-widest text-primary">{title} · {checkpoint ? "Step 1 of 3" : "Dojo preparation"}</p>
          <h1 ref={heading} tabIndex={-1} className="mt-1 font-serif text-2xl font-bold leading-tight outline-none sm:text-4xl">
            {stage === "learn" ? checkpoint ? "Meet this region’s words" : learnOnly ? "Meet your new words" : "Learn before you run" : "Recall without the rush"}
          </h1>
        </div>

        {checkpoint ? <div className="mt-5">{checkpoint.rail}</div> : <ol aria-label="Learning steps" className="mt-3 flex items-center gap-2 sm:mt-5">
          {(learnOnly ? ["Learn & write", "Stack & recall"] : STEPS).map((label, i) => (
            <li key={label} aria-current={i === step ? "step" : undefined} className="min-w-0 flex-1">
              <span aria-hidden="true" className={`block h-1.5 rounded-full ${i <= step ? "bg-primary" : "bg-border"}`} />
              <span className={`mt-1.5 block truncate text-[11px] font-bold uppercase tracking-wider ${i === step ? "text-primary" : "text-muted-foreground"}`}>
                {i + 1}. {label}
              </span>
            </li>
          ))}
        </ol>}

        {!learnOnly && <p className="mt-5 text-sm leading-relaxed text-muted-foreground"><strong className="text-primary">Lantern Dash.</strong> Carry light from the riverbank to the shrine. Learn these words, then tap a path or use ↑ ↓ / 1–3 to follow the correct reading or meaning. You have three hearts.</p>}

        {stage === "learn" && <>
          <section aria-label="Words in this run" className="mx-auto mt-4 max-w-xl sm:mt-6">
            <div className="flex items-center justify-between gap-3">
              <p className="text-xs font-bold uppercase tracking-widest text-muted-foreground">Word {index + 1} of {questions.length}</p>
              <span role="status" className="text-xs font-bold tabular-nums text-muted-foreground">{seen.size} / {questions.length} words viewed</span>
            </div>
            <ol className="mt-2 flex gap-1.5">
              {questions.map((q, i) => <li key={i} className="min-w-0 flex-1">
                <button type="button" onClick={() => selectWord(i)} aria-current={i === index ? "true" : undefined}
                  aria-label={`View word ${i + 1}: ${q.vocab.w}${seen.has(i) ? ", viewed" : ""}`}
                  className="group flex h-11 w-full items-center">
                  <span aria-hidden="true" className={`block h-1.5 w-full rounded-full transition-colors group-aria-[current=true]:h-2 group-aria-[current=true]:bg-primary ${seen.has(i) ? "bg-success/70" : "bg-border"}`} />
                </button>
              </li>)}
            </ol>
          </section>

          <section aria-label="Study this word" onPointerDown={startSwipe} onPointerMove={moveSwipe} onPointerUp={endSwipe} onPointerCancel={cancelSwipe}
            className="mx-auto mt-2 max-w-xl touch-pan-y select-none">
            <div key={index} className={`flashcard rounded-3xl border border-border bg-card p-5 shadow-e2 sm:p-7 ${drag ? "" : "flashcard-settle"} ${enter ? `flashcard-from-${enter}` : ""}`}
              style={drag ? { transform: `translateX(${drag}px) rotate(${drag / 24}deg)`, opacity: Math.max(0.4, 1 - Math.abs(drag) / 400) } : undefined}>
              <div className="flex min-h-[38dvh] flex-col items-center justify-center text-center">
                <WordRuby vocab={word.vocab} focus={word.kanji.c} className="text-6xl font-bold sm:text-7xl" />
                <p data-testid="study-reading" className="mt-5 font-serif text-2xl text-muted-foreground">{vocabKana(word.vocab)}</p>
                <p data-testid="study-meaning" className="mt-1 text-xl font-bold">{word.vocab.m}</p>
                <WordAudio word={word.vocab.w} reading={vocabKana(word.vocab)} wordKey={`learn-${index}`} className="mt-5 justify-center" />
              </div>
              <div className="mt-4 rounded-2xl bg-surface-sunken p-4 text-sm leading-relaxed">
                <p><b className="font-serif text-xl text-primary">{word.kanji.c}</b> · {learnOnly ? word.kanji.keyword ?? word.kanji.m : word.kanji.m}</p>
                <p className="mt-1.5">{word.kanji.mn}</p>
              </div>
              <details className="mt-3" data-no-swipe>
                <summary className="flex min-h-11 cursor-pointer items-center text-sm font-bold text-muted-foreground">Trace {word.kanji.c} <span className="ml-1 font-normal">· optional</span></summary>
                <p className="mb-3 text-xs leading-relaxed text-muted-foreground">Trace {word.kanji.c}, then say the whole word: {vocabKana(word.vocab)}. Each stroke is checked for order and direction; tap Watch order to see it first. Writing is optional; you can also use paper.</p>
                <StrokePractice key={word.kanji.c} kanji={word.kanji} />
              </details>
            </div>
            <p className="mt-3 text-center text-xs text-muted-foreground">Swipe the card or use ← → keys</p>
          </section>

          <div className="fixed inset-x-0 bottom-0 z-30 border-t border-border bg-background/90 px-4 pt-3 backdrop-blur-md" style={{ paddingBottom: "max(0.75rem, env(safe-area-inset-bottom))" }}>
            <div className="mx-auto max-w-xl">
              <p className="mb-2 text-center text-xs text-muted-foreground">{checkpoint ? allSeen ? "Every word met. Next, match each one to its partner as it falls, then run them through Firefly Rescue." : `Open ${questions.length - seen.size} more ${questions.length - seen.size === 1 ? "word" : "words"} to finish this step.` : learnOnly ? allSeen ? "Every word met. Next, match each one to its partner as it falls into the river." : `Open ${questions.length - seen.size} more new words.` : allSeen ? "Every word covered. Try recalling them with the readings hidden." : `Open ${questions.length - seen.size} more to unlock the recall check.`}</p>
              <div className="flex gap-3">
                <button type="button" aria-label="Previous word" disabled={index === 0} onClick={() => selectWord(index - 1)}
                  className="flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl border border-border text-2xl font-bold transition-colors hover:bg-secondary disabled:opacity-30">‹</button>
                {index + 1 < questions.length
                  ? <button type="button" aria-label="Next word" data-tour="next-word" onClick={() => selectWord(index + 1)} className={`${primary} h-14 flex-1 rounded-2xl text-lg`}>Next ›</button>
                  : <button type="button" className={`${primary} h-14 flex-1 rounded-2xl text-lg`} disabled={!allSeen} onClick={finishLearning}>{learnOnly ? "Start stacking" : "Check my recall"}</button>}
              </div>
            </div>
          </div>
        </>}

        {stage === "recall" && <section aria-label="Recall check" className="mx-auto mt-6 max-w-lg rounded-2xl border border-border bg-card p-5 shadow-e2 sm:p-8">
          <div className="flex items-center justify-between gap-3">
            <p className="text-xs font-bold uppercase tracking-widest text-muted-foreground">Check {recallIndex + 1} of {checks.length}</p>
            <p className="text-xs text-muted-foreground">No timer, hearts or score</p>
          </div>
          <span aria-hidden="true" className="mt-2 block h-1.5 overflow-hidden rounded-full bg-secondary">
            <span className="ring-fill block h-full rounded-full bg-primary" style={{ width: `${(recallIndex / checks.length) * 100}%` }} />
          </span>
          <h2 className="mt-7 text-center font-serif text-5xl font-bold">{check.vocab.w}</h2>
          <WordAudio word={check.vocab.w} reading={vocabKana(check.vocab)} wordKey={`recall-${recallIndex}`} className="mt-4 w-full justify-center" />
          <p className="mt-6 text-center text-base font-bold">{check.sub}</p>
          <div role="group" aria-label="Answer choices" className="mt-4 grid gap-2.5">
            {check.choices.map((c) => <button key={c} type="button" disabled={feedback === "correct"} className={choice}
              onClick={() => setFeedback(c === check.answer ? "correct" : "wrong")}>{c}</button>)}
          </div>
          {feedback && <div role="status" className={`mt-4 flex items-start gap-2.5 rounded-xl p-3.5 text-sm leading-relaxed ${feedback === "correct" ? "bg-success/10 text-success" : "bg-primary/8 text-foreground"}`}>
            <AppIcon name={feedback === "correct" ? "check" : "alert"} className={`mt-0.5 h-4 w-4 shrink-0 ${feedback === "correct" ? "text-success" : "text-primary"}`} />
            <span>
              <b className="font-bold">{feedback === "correct" ? "Correct." : "Let’s learn that once more."}</b>{" "}
              <span className={feedback === "correct" ? "text-foreground" : undefined}>
                <b className="font-serif">{check.vocab.w}</b> — {vocabKana(check.vocab)} — {check.vocab.m}
              </span>
            </span>
          </div>}
          <div className="mt-6 border-t border-border pt-3">
            <button type="button" className="inline-flex min-h-11 items-center gap-2 rounded-sm text-sm font-bold text-muted-foreground underline-offset-4 transition-colors hover:text-foreground hover:underline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-primary"
              onClick={() => { setStage("learn"); selectWord(0); }}>
              <span aria-hidden="true">←</span>
              Back to word list
            </button>
          </div>
        </section>}

        <div className="mt-6 flex flex-wrap items-center justify-between gap-2">
          {checkpoint
            ? <Link to="/" search={{ stop: checkpoint.chapter }} onClick={() => selectLevel(levelOfChapter(checkpoint.chapter)!)} className="inline-flex min-h-11 items-center gap-1.5 text-sm font-bold text-muted-foreground transition-colors hover:text-foreground">
              <span aria-hidden="true">←</span> Back to the map
            </Link>
            : <Link to="/" className="inline-flex min-h-11 items-center gap-1.5 text-sm font-bold text-muted-foreground transition-colors hover:text-foreground">
              <span aria-hidden="true">←</span> Back to the map
            </Link>}
        </div>
      </div>
    </GameScreen>
  );
}
