import { useNavigate } from "@tanstack/react-router";
import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { useAccount, deferAutomaticSavePrompts } from "@/lib/account";
import { levelOfChapter } from "@/data";
import { useSave, getSnapshot, equipRunnerLantern, markRunnerTutorial, selectLevel } from "@/lib/srs";
import { createAdventureDeck, createAdventureLedger, createCheckpointDeck, finishAdventure, gateContent, isAdventureLedgerCurrent, planGate, recordGate, type AdventureDeck, type AdventureLedger, type PlannedGate } from "@/lib/firefly-learning";
import { runnerOf } from "@/lib/firefly-progress";
import { hintsSeenNow, markHint, needsHint, useHintsSeen, useTour } from "@/lib/hints";
import { Tour, type TourStep } from "../../Tour";
import { GATES_PER_ADVENTURE, SPIRITS, STAGES, LANTERNS, type RunnerDifficulty, type SpiritId, type LanternId } from "@/lib/firefly-catalog";
import { useGameMusic } from "@/lib/music";
import { play, unlock } from "@/lib/sfx";
import { SoundToggle } from "../../SoundToggle";
import { MusicToggle } from "../../MusicToggle";
import { WordAudio, primeSpeech, speakReading, stopPronunciation } from "../../WordAudio";
import { advanceWithGates, chooseLane, createFireflyState, getFireflyResult, multiplierOf, takeGateResults, type FireflyEntity, type FireflyState, type GateResult } from "./simulation";
import type { FireflyView } from "./FireflyScene";
import { ReminderOffer } from "../../DailyReminder";

type Ticket = { deck: AdventureDeck; ledger: AdventureLedger; lantern: LanternId; collected: SpiritId[]; tutorial: boolean };
type Receipt = NonNullable<ReturnType<typeof finishAdventure>>;

const STALL_SECONDS = 1;
const FIRST_GATE_HOLD = 1.4;
let seedSerial = 0;
const FIREFLY_TOUR: TourStep[] = [
  { title: "This is the question", body: "Each gate asks about one word. On a new word the reading is shown, so you learn it before you are tested on it.", target: ".ff-call" },
  { title: "Three paths, three answers", body: "Each path in front of Aki carries an answer. Steer into the one that matches the question.", target: ".ff-canvas" },
  { title: "Watch your hearts", body: "A wrong path costs a heart. Lose them all and the run ends, and you can simply try again.", target: ".ff-hearts" },
  { title: "Now steer", body: "", target: ".ff-steer", open: true, action: "Tap ← or →, swipe, or tap a path. The run waits for you." },
];
const STEER_STEP = FIREFLY_TOUR.length - 1;
const nextSeed = () => (Date.now() ^ (++seedSerial * 2654435761)) >>> 0;

export function SpiritMark({ id, hidden = false }: { id: SpiritId; hidden?: boolean }) {
  const spirit = SPIRITS.find(s => s.id === id)!;
  return <span className={`ff-spirit ff-spirit-${spirit.shape} ${hidden ? "ff-spirit-hidden" : ""}`} style={{ "--spirit": spirit.color } as CSSProperties} aria-hidden="true">
    <i /><b /><em />
  </span>;
}

function Panel({ children, label, onClose, focusPrimary = false }: { children: ReactNode; label: string; onClose?: () => void; focusPrimary?: boolean }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => { const d = ref.current!; d.showModal(); if (focusPrimary) d.querySelector<HTMLElement>(".ff-primary")?.focus(); return () => d.close(); }, []);
  return <dialog ref={ref} className="ff-dialog" aria-label={label} onCancel={e => { e.preventDefault(); onClose?.(); }}>
    {onClose && <button className="ff-close" aria-label="Close" onClick={onClose}>×</button>}{children}
  </dialog>;
}

export type FireflyCheckpoint = { chapter: number; rail: ReactNode; onSeal: (receipt: Receipt) => void };

export function FireflyAdventure({ checkpoint }: { checkpoint?: FireflyCheckpoint }) {
  const account = useAccount();
  const navigate = useNavigate();
  const difficulty: RunnerDifficulty = "relaxed";
  const [ticket, setTicket] = useState<Ticket | null>(null);
  const [seed, setSeed] = useState(nextSeed);
  useEffect(() => deferAutomaticSavePrompts(), []);
  useEffect(() => { void import("./FireflyScene").catch(() => {}); }, []);
  const start = () => {
    unlock();
    primeSpeech();
    const current = getSnapshot(), runner = runnerOf(current);
    const deck = checkpoint ? createCheckpointDeck(current, checkpoint.chapter, difficulty, seed) : createAdventureDeck(current, difficulty, seed);
    setSeed(nextSeed());
    setTicket({ deck, ledger: createAdventureLedger(deck), lantern: runner.equippedLantern, collected: [...runner.rescued], tutorial: !runner.tutorialSeen && current.clearedChapters.length === 0 });
  };
  const exit = () => {
    if (checkpoint) {
      selectLevel(levelOfChapter(checkpoint.chapter)!);
      void navigate({ to: "/", search: { stop: checkpoint.chapter } });
    } else void navigate({ to: "/" });
  };
  const autoStarted = useRef(false);
  const saveSettled = account.phase !== "checking" && account.phase !== "loading" && account.phase !== "conflict";
  useEffect(() => {
    if (autoStarted.current || !saveSettled) return;
    autoStarted.current = true;
    start();
  }, [saveSettled]);
  if (ticket) return <FireflyRun key={ticket.deck.seed} ticket={ticket} onAgain={start} onExit={exit} {...(checkpoint ? { onSeal: checkpoint.onSeal } : {})} />;
  return <main className="ff-shell ff-lobby" aria-label="Firefly Rescue"><div className="ff-landscape" aria-hidden="true" /></main>;
}

function SpiritJournal({ onClose }: { onClose: () => void }) {
  const progress = runnerOf(useSave()), count = progress.rescued.length;
  return <Panel label="Spirit journal" onClose={onClose}>
      <p className="ff-eyebrow">RESCUED SPIRITS</p><h2>Your spirit journal</h2><p>{count} of 9 spirits found. Each one you bring to the shrine joins this journal.</p>
      <div className="ff-collection">{SPIRITS.map(s => <div key={s.id} className={progress.rescued.includes(s.id) ? "found" : ""}><SpiritMark id={s.id} hidden={!progress.rescued.includes(s.id)} /><strong>{progress.rescued.includes(s.id) ? s.name : "Unknown"}</strong><small>{progress.rescued.includes(s.id) ? s.title : STAGES[s.stage].name}</small></div>)}</div>
      <h3>A lantern of your own</h3><div className="ff-lanterns">{LANTERNS.map(l => <button key={l.id} disabled={count < l.required} aria-pressed={l.id === progress.equippedLantern} onClick={() => equipRunnerLantern(l.id)}><i style={{ background: l.color }} /><span>{l.name}<small>{count < l.required ? `Find ${l.required} spirits` : l.id === progress.equippedLantern ? "Equipped" : "Equip"}</small></span></button>)}</div>
      <button className="ff-primary" onClick={onClose}>Back to the results</button>
    </Panel>;
}

function nearestGate(s: FireflyState) {
  return s.events.find(e => e.kind === "gate" && !e.resolved && e.content && e.time - s.elapsed <= s.sight + 1e-6);
}

function snapshot(s: FireflyState) {
  const cage = s.events.some(e => e.kind === "cage" && !e.resolved && e.time - s.elapsed <= 2.4);
  return {
    phase: s.phase, stage: s.stage, time: s.stageTime, elapsed: s.elapsed, hearts: s.hearts, maxHearts: s.maxHearts,
    score: s.score, chain: s.chain, rescued: [...s.rescued], lane: s.lane, gate: nearestGate(s)?.gate ?? null, gatesResolved: s.gatesResolved, gatesCorrect: s.gatesCorrect, cage,
    pace: Math.round(s.pace * 10) / 10, streak: s.gateStreak,
  };
}

const CALL_EYEBROW = { intro: "NEW WORD · STEER INTO ITS READING", reading: "HOW IS IT READ?", listen: "WHICH WORD DID YOU HEAR?" } as const;

function Segments({ gate }: { gate: PlannedGate }) {
  return <>{gate.segments.map((segment, i) => segment.furigana ? <ruby key={i}>{segment.t}<rt>{segment.furigana}</rt></ruby> : <span key={i}>{segment.t}</span>)}</>;
}

type Echo = { gate: PlannedGate; correct: boolean };

function LanternCall({ gate, echo, idle, subtitle, badges, progress, paused }: { gate: PlannedGate | undefined; echo: Echo | null; idle: string; subtitle: string; badges: ReactNode; progress: string; paused: boolean }) {
  const mode = gate?.mode;
  const hint = mode === "reading" ? "Steer into the right reading" : mode === "listen" ? "Steer into the word you heard" : "Word gates light up here";
  return <>
    <div className="ff-call-top"><span className="ff-eyebrow">{mode ? CALL_EYEBROW[mode] : idle}</span><span className="ff-call-badges">{badges}<b>{progress}</b></span></div>
    <div className="ff-call-main">
      {!gate && <p className="ff-call-idle">{subtitle}</p>}
      {gate && mode === "intro" && <><strong lang="ja" className="ff-call-word">{gate.vocab.w}</strong><span lang="ja" className="ff-call-kana">{gate.kana}</span></>}
      {gate && mode === "reading" && <strong lang="ja" className="ff-call-word"><Segments gate={gate} /></strong>}
      {gate && mode === "listen" && <strong lang="ja" className="ff-call-word ff-call-heard">{gate.kana}</strong>}
      {gate && (mode === "listen" || mode === "intro") && <WordAudio variant="hud" word={gate.vocab.w} reading={gate.kana} wordKey={`gate-${gate.index}`} paused={paused} className="ff-call-audio" />}
    </div>
    {gate && mode === "intro"
      ? <p className="ff-call-sub ff-call-meaning"><b>{gate.vocab.m}</b> · {gate.kanji.mn}</p>
      : echo
        ? <p className={`ff-call-sub ff-echo ${echo.correct ? "" : "ff-echo-miss"}`} data-testid="ff-echo"><span aria-hidden="true">{echo.correct ? "✓" : "↺"}</span> <b lang="ja">{echo.gate.vocab.w}</b> <span lang="ja">{echo.gate.kana}</span> · {echo.gate.vocab.m}{!echo.correct && <em> · −1 heart, back soon</em>}</p>
        : <p className="ff-call-sub">{hint}</p>}
  </>;
}

function FireflyRun({ ticket, onAgain, onExit, onSeal }: { ticket: Ticket; onAgain: () => void; onExit: () => void; onSeal?: (receipt: Receipt) => void }) {
  const account = useAccount(), save = useSave();
  const [state] = useState(() => createFireflyState({ seed: ticket.deck.seed, difficulty: ticket.deck.difficulty, collected: ticket.collected }));
  const [hud, setHud] = useState(() => snapshot(state));
  const [ready, setReady] = useState(false), [failed, setFailed] = useState(false), [paused, setPaused] = useState(false);
  const [receipt, setReceipt] = useState<Receipt | null>(null), [announcement, setAnnouncement] = useState("");
  const [echo, setEcho] = useState<Echo | null>(null);
  const [moved, setMoved] = useState(false);
  const host = useRef<HTMLDivElement>(null), call = useRef<HTMLElement>(null), gameView = useRef<FireflyView | null>(null);
  const trackTop = useRef(150);
  const control = useRef({ blocked: true, external: false, waitForMove: false });
  const invalid = !isAdventureLedgerCurrent(ticket.ledger);
  const hintsSeen = useHintsSeen();
  const [tip, setTip] = useState("");
  const [tipsFor] = useState(() => ({ heart: needsHint(getSnapshot(), hintsSeenNow(), "firefly-heart"), word: needsHint(getSnapshot(), hintsSeenNow(), "firefly-new-word") }));
  const [journal, setJournal] = useState(false);
  const [held, setHeld] = useState(false);
  const tour = useTour("tour-firefly", save, ready);
  const touring = tour.active && held && hud.phase === "running" && !paused && !receipt && !invalid;
  control.current.waitForMove = (ticket.tutorial && !moved) || tour.active;
  control.current.blocked = !ready || paused || account.prompt || invalid || !!receipt || (touring && tour.index < STEER_STEP);
  control.current.external = account.prompt || invalid;
  if (gameView.current) gameView.current.paused = control.current.blocked;
  useGameMusic(hud.phase === "running" ? "run" : "shrine", !ready || paused || account.prompt || invalid || !!receipt);
  const refresh = () => setHud(snapshot(state));
  const select = (lane: number) => {
    if (control.current.blocked) return;
    if (chooseLane(state, lane)) { unlock(); play("laneChange"); setMoved(true); refresh(); if (touring && tour.index === STEER_STEP) tour.finish(); }
  };
  const actions = useRef({ select, togglePause: () => setPaused(p => !p) });
  actions.current = { select, togglePause: () => setPaused(p => !p) };
  useEffect(() => {
    if (moved && ticket.tutorial) markRunnerTutorial();
  }, [moved, ticket.tutorial]);

  useEffect(() => { if (paused || receipt) stopPronunciation(); }, [paused, receipt]);

  useEffect(() => {
    const banner = call.current, field = host.current;
    if (!banner || !field) return;
    const measure = () => {
      trackTop.current = banner.getBoundingClientRect().bottom - field.getBoundingClientRect().top + 16;
      if (gameView.current) gameView.current.trackTop = trackTop.current;
    };
    const observer = new ResizeObserver(measure);
    observer.observe(banner); observer.observe(field); measure();
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    let disposed = false, game: { destroy: (remove: boolean) => void } | undefined;
    let lastHud = "", lastCue = 0, terminal = false, heldOnce = false, finishTimer: ReturnType<typeof setTimeout> | undefined;
    const media = matchMedia("(prefers-reduced-motion: reduce)");
    let feedback: GateResult[] = [];
    const flush = () => {
      for (const result of takeGateResults(state)) { recordGate(ticket.ledger, result); feedback.push(result); }
    };
    const provide = (entity: Readonly<FireflyEntity>) => {
      flush();
      const content = gateContent(planGate(ticket.ledger, entity.gate ?? 0));
      void document.fonts?.load('20px "Zen Kaku Gothic New"', content.labels.join("")).catch(() => undefined);
      return content;
    };
    const gateResolved = (result: GateResult) => {
      const gate = ticket.ledger.gates.get(result.gate);
      if (!gate) return;
      if (result.correct && result.mode === "intro") play("gateIntro");
      else if (result.correct) play(state.gateStreak % 3 === 0 ? "gateStreak" : "gateHit", { combo: state.gateStreak });
      else { play("gateMiss"); speakReading(gate.vocab.w, gate.kana); }
      setEcho({ gate, correct: result.correct });
    };
    const view: FireflyView = {
      state, lantern: ticket.lantern, paused: true, reducedMotion: media.matches, trackTop: trackTop.current,
      ready: () => { if (!disposed) { clearTimeout(loadTimer); setReady(true); } },
      tick: (seconds) => {
        if (disposed) return;
        view.paused = control.current.blocked;
        const first = control.current.waitForMove ? nearestGate(state) : undefined;
        const holding = !!first && first.time - state.elapsed <= FIRST_GATE_HOLD;
        if (holding && !heldOnce) { heldOnce = true; setHeld(true); }
        if (!control.current.blocked && !holding && seconds <= STALL_SECONDS) advanceWithGates(state, seconds, provide);
        flush();
        const resolved = feedback;
        feedback = [];
        resolved.forEach(gateResolved);
        if (state.lastEvent && state.lastEvent.serial !== lastCue) {
          lastCue = state.lastEvent.serial;
          const cue = state.lastEvent;
          if (cue.kind === "rescue") {
            play("mastered"); setAnnouncement(`${SPIRITS.find(s => s.id === cue.spirit)?.name ?? "A spirit"} rescued!`);
          } else if (cue.kind === "hit") setAnnouncement(`Wrong path · ${state.hearts} ${state.hearts === 1 ? "heart" : "hearts"} left`);
          else if (cue.kind === "firefly" && state.chain % 10 === 0) play("chain", { combo: multiplierOf(state.chain) });
        }
        const signature = `${Math.floor(state.elapsed * 10)}:${state.phase}:${state.lane}:${state.score}:${state.gatesResolved}:${nearestGate(state)?.gate}:${state.lastEvent?.serial}`;
        if (signature !== lastHud) {
          lastHud = signature; setHud(snapshot(state));
        }
        if (!terminal && (state.phase === "delivery" || state.phase === "lost")) {
          terminal = true;
          play(state.phase === "delivery" ? "runComplete" : "runEnded");
          const result = finishAdventure(ticket.ledger, getFireflyResult(state));
          finishTimer = setTimeout(() => {
            if (!disposed && result) setReceipt(result);
          }, state.phase === "delivery" ? 1800 : 650);
        }
      },
    };
    gameView.current = view;
    const loadTimer = setTimeout(() => { if (!disposed) setFailed(true); }, 15000);
    import("./FireflyScene").then(({ mountFirefly }) => {
      if (!disposed && host.current) game = mountFirefly(host.current, view);
    }).catch(() => { if (!disposed) setFailed(true); });
    const motion = () => { view.reducedMotion = media.matches; };
    media.addEventListener("change", motion);
    const key = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLElement && e.target.closest("dialog, input, select, textarea")) return;
      if (control.current.external) return;
      if (e.key === "Escape") { if (state.phase === "running") { e.preventDefault(); actions.current.togglePause(); } return; }
      if (["ArrowLeft", "a", "A", "ArrowRight", "d", "D", "1", "2", "3"].includes(e.key)) e.preventDefault();
      if (e.key === "ArrowLeft" || e.key.toLowerCase() === "a") actions.current.select(state.lane - 1);
      else if (e.key === "ArrowRight" || e.key.toLowerCase() === "d") actions.current.select(state.lane + 1);
      else if (/^[123]$/.test(e.key)) actions.current.select(Number(e.key) - 1);
    };
    const blur = () => { if (state.phase === "running") { control.current.blocked = true; setPaused(true); } };
    const hide = () => { if (document.hidden) blur(); };
    window.addEventListener("keydown", key); window.addEventListener("blur", blur); document.addEventListener("visibilitychange", hide);
    const bridge = window as typeof window & { __fireflyInspect?: () => unknown };
    const inspect = () => {
      const gate = nearestGate(state);
      return {
        ...snapshot(state), next: state.events.filter(e => !e.resolved && e.time >= state.elapsed && e.time < state.elapsed + 4).map(e => structuredClone(e)),
        gate: gate?.content ? { id: gate.id, index: gate.gate, mode: gate.content.mode, answer: gate.content.answer, labels: [...gate.content.labels], lead: gate.time - state.elapsed } : null,
        pace: state.pace, graded: ticket.ledger.scheduledGraded, scheduledCorrect: ticket.ledger.scheduledCorrect,
        recalls: ticket.ledger.recalls.map(r => ({ ...r })),
      };
    };
    if (import.meta.env.DEV) bridge.__fireflyInspect = inspect;
    return () => {
      disposed = true; clearTimeout(loadTimer); clearTimeout(finishTimer); game?.destroy(true); gameView.current = null;
      media.removeEventListener("change", motion); window.removeEventListener("keydown", key); window.removeEventListener("blur", blur); document.removeEventListener("visibilitychange", hide);
      if (bridge.__fireflyInspect === inspect) delete bridge.__fireflyInspect;
    };
  }, [state, ticket]);

  const gateMode = hud.gate === null ? undefined : ticket.ledger.gates.get(hud.gate)?.mode;
  const firstMove = ticket.tutorial && hud.stage === 0 && !moved && (hud.time < 3.4 || hud.gate !== null);
  const cagePrompt = ticket.tutorial && hud.stage === 0 && hud.cage && !hud.rescued.length;
  const tipFree = !touring && !firstMove && !cagePrompt;
  useEffect(() => {
    if (hud.phase !== "running" || !tipFree || tip) return;
    if (hud.hearts < hud.maxHearts && tipsFor.heart && !hintsSeen.has("firefly-heart")) {
      markHint("firefly-heart");
      setTip(`A wrong path costs a heart. ${hud.hearts} ${hud.hearts === 1 ? "heart" : "hearts"} left.`);
    } else if (gateMode === "intro" && tipsFor.word && !hintsSeen.has("firefly-new-word")) {
      markHint("firefly-new-word");
      setTip("New word! Steer into its reading. It comes back later.");
    }
  }, [hud.phase, hud.hearts, hud.maxHearts, gateMode, tipsFor, hintsSeen, tipFree, tip]);
  useEffect(() => {
    if (!tip) return;
    const id = window.setTimeout(() => setTip(""), 4000);
    return () => window.clearTimeout(id);
  }, [tip]);
  const pointer = useRef<{ id: number; x: number; y: number } | null>(null);
  const count = runnerOf(save).rescued.length, nextMilestone = [3, 6, 9].find(n => n > count);
  const gate = hud.gate === null ? undefined : ticket.ledger.gates.get(hud.gate);
  const trail = hud.stage === 2 && hud.time >= 24 ? "THE SHRINE IS JUST AHEAD" : "FOLLOW THE FIREFLIES";
  const summary = receipt?.summary ?? [];
  const asked = summary.reduce((n, w) => n + w.attempts.length, 0), right = summary.reduce((n, w) => n + w.attempts.filter(Boolean).length, 0);
  const sightings = summary.reduce((n, w) => n + w.attempts.length + Number(w.introduced), 0);
  return <main className="ff-shell ff-playing" data-testid="firefly-adventure">
    <aside className="ff-side ff-side-left" aria-hidden="true"><span>灯</span><p>lamp ·<br />light</p></aside>
    <div className="ff-playfield">
      <div ref={host} className="ff-canvas" role="img" aria-label="A lantern runner steering Aki through word gates and rescuing forest spirits" onPointerDown={e => {
        if (control.current.blocked || state.phase !== "running") return;
        pointer.current = { id: e.pointerId, x: e.clientX, y: e.clientY }; e.currentTarget.setPointerCapture(e.pointerId);
      }} onPointerUp={e => {
        const p = pointer.current; pointer.current = null;
        if (!p || p.id !== e.pointerId) return;
        const dx = e.clientX - p.x, dy = e.clientY - p.y;
        if (Math.abs(dx) > 28 && Math.abs(dx) > Math.abs(dy)) select(state.lane + (dx > 0 ? 1 : -1));
        else if (Math.abs(dx) < 15 && Math.abs(dy) < 15) select(Math.min(2, Math.max(0, Math.floor((e.clientX - e.currentTarget.getBoundingClientRect().left) / e.currentTarget.clientWidth * 3))));
      }} onPointerCancel={() => { pointer.current = null; }} />
      <header className="ff-hud">
        <div><span className="ff-eyebrow">FIREFLY RESCUE</span><strong>{STAGES[hud.stage].name}</strong></div>
        <button className="ff-pause" aria-label="Pause adventure" disabled={!ready || !!receipt || invalid || hud.phase === "delivery" || hud.phase === "lost"} onClick={() => setPaused(true)}>Ⅱ</button>
        <div className="ff-hearts" aria-label={`${hud.hearts} of ${hud.maxHearts} hearts`}>{Array.from({ length: hud.maxHearts }, (_, i) => <span key={i} className={i < hud.hearts ? "" : "empty"}>♥</span>)}</div>
        <div className="ff-tally"><span aria-label={`${hud.rescued.length} spirits rescued`}>✧ <b>{hud.rescued.length}</b></span><span data-testid="firefly-score">{hud.score.toLocaleString()} <small>×{multiplierOf(hud.chain)}</small></span></div>
        <div className="ff-progress" aria-label={`Stage ${hud.stage + 1} of 3`}>{[0, 1, 2].map(i => <i key={i}><b style={{ transform: `scaleX(${i < hud.stage ? 1 : i === hud.stage ? hud.time / 30 : 0})` }} /></i>)}</div>
      </header>
      <section ref={call} className={`ff-call ff-call-${gate?.mode ?? "idle"} ${ready && hud.phase === "running" && !receipt ? "" : "ff-call-hidden"}`} data-testid="ff-call" data-mode={gate?.mode ?? "idle"} aria-hidden="true">
        <LanternCall gate={gate} echo={echo} paused={paused || !!receipt} idle={trail} subtitle={STAGES[hud.stage].subtitle} progress={`${hud.gatesResolved}/${GATES_PER_ADVENTURE}`}
          badges={<>{hud.streak >= 3 && <i className="ff-call-streak">🔥{hud.streak}</i>}<i className="ff-call-pace" data-testid="ff-pace">⚡{hud.pace.toFixed(1)}×</i></>} />
      </section>
      <p className="sr-only" aria-live="polite">{gate ? gate.mode === "intro" ? `New word: ${gate.vocab.w}, read ${gate.kana}, meaning ${gate.vocab.m}.` : `${gate.mode === "reading" ? `How is ${gate.vocab.w} read?` : `Which word is read ${gate.kana}?`} Path 1 ${gate.labels[0]}, path 2 ${gate.labels[1]}, path 3 ${gate.labels[2]}.` : ""}</p>
      {ready && hud.phase === "running" && !receipt && <>
        {touring ? null : firstMove
          ? <div className="ff-tutorial" role="status" data-testid="ff-first-move">{hud.gate === null ? "Swipe or use ← → to change lanes" : "Steer into the right answer: swipe, tap a path, or use ← →"}</div>
          : cagePrompt
            ? <div className="ff-tutorial" role="status">Run into the golden cage to free the spirit</div>
            : tip && <div className="ff-tutorial" role="status" data-testid="ff-tip">{tip}</div>}
        <footer className="ff-controls">
          <div className="ff-steer"><button aria-label="Move left" onClick={() => select(state.lane - 1)}>←</button><button aria-label="Move right" onClick={() => select(state.lane + 1)}>→</button></div>
        </footer>
      </>}
      <div className="ff-announcement" role="status" key={announcement}>{announcement}</div>
      {hud.phase === "delivery" && !receipt && <div className="ff-delivery"><span>おかえり</span><h2>Welcome home!</h2></div>}
      {!ready && <div className="ff-loading" role={failed ? "alert" : "status"}><span>灯</span><h2>{failed ? "The trail couldn’t load." : "Waking the fireflies…"}</h2>{failed && <button className="ff-primary" onClick={onExit}>Back to the map</button>}</div>}
    </div>
    {touring && <Tour label="Firefly Rescue tour" steps={FIREFLY_TOUR} index={tour.index} onNext={() => tour.next(FIREFLY_TOUR.length)} onSkip={tour.skip} />}
    <aside className="ff-side ff-side-right" aria-hidden="true"><p>FIREFLY RESCUE</p><div>{STAGES.map((stage, i) => <span key={stage.name} className={i === hud.stage ? "active" : ""}><i>{stage.kanji}</i>{stage.name}</span>)}</div><small>MOVE ← → / 1 2 3</small></aside>
    {invalid && <Panel label="Your progress changed"><p className="ff-eyebrow">A FRESH START</p><h2>Your save changed.</h2><p>Your account or saved progress changed. Start a new adventure with the current save.</p><button className="ff-primary" onClick={onAgain}>Start a new adventure</button></Panel>}
    {!invalid && paused && !receipt && <Panel label="Adventure paused" focusPrimary onClose={() => setPaused(false)}><p className="ff-eyebrow">PAUSED</p><h2>Take a breather.</h2><p>Your run picks up right where you left it.</p><button className="ff-primary" onClick={() => setPaused(false)}>Back to the trail →</button><div className="ff-audio"><SoundToggle variant="inline" /><MusicToggle /></div><button className="ff-text-button" onClick={onExit}>Leave · back to the map</button></Panel>}
    {receipt && <Panel label="Adventure results"><p className="ff-eyebrow">{receipt.stepCompleted ? "STEP 3 OF 3 · COMPLETE" : hud.phase === "delivery" ? "SHRINE REACHED" : "RUN OVER"}</p><h2>{hud.phase === "delivery" ? "You made it to the shrine." : "Rest your lantern."}</h2><p>{hud.phase === "delivery" ? `${hud.rescued.length} ${hud.rescued.length === 1 ? "spirit followed" : "spirits followed"} you to the shrine.` : "The caged spirits are still on the trail. Try another path to free them."}{receipt.stepCompleted ? " Next, type the readings to earn this region’s seal." : ticket.deck.checkpoint !== undefined && hud.phase === "lost" ? ` Reach the shrine to finish this step.` : ""}</p>
      <div className="ff-results-spirits">{hud.rescued.map(id => <div key={id}><SpiritMark id={id} /><small>{SPIRITS.find(s => s.id === id)!.name}</small>{receipt.newSpirits.includes(id) && <b>NEW SPIRIT</b>}</div>)}{!hud.rescued.length && <div><SpiritMark id="komorebi" hidden /><small>No spirits rescued this run</small></div>}</div>
      <div className="ff-result-score"><strong>{hud.score.toLocaleString()}</strong><span>{hud.score > receipt.previousBest ? "A NEW PERSONAL BEST" : `BEST ${receipt.best.toLocaleString()}`}</span></div>
      {summary.length > 0 && <section className="ff-words" data-testid="ff-words" aria-label="Words on this trail">
        <p className="ff-words-total"><b>{summary.length}</b> {summary.length === 1 ? "word" : "words"} · <b>{sightings}</b> sightings · <b>{right}/{asked}</b> right{receipt.earned > 0 && <> · +{receipt.earned} mon</>}</p>
        <div className="ff-words-list">{summary.map(w => <div key={w.word} data-testid="ff-word-row"><b lang="ja">{w.word}</b><span><span lang="ja">{w.kana}</span><small>{w.meaning}</small></span><i role="img" aria-label={`${w.attempts.filter(Boolean).length} of ${w.attempts.length} right`}>{w.attempts.map((ok, i) => <em key={i} className={ok ? "ok" : "miss"} />)}</i>{w.introduced && <strong>NEW</strong>}</div>)}</div>
      </section>}
      <ReminderOffer />
      <p className="ff-collection-progress">{count}/9 spirits found{nextMilestone ? ` · ${nextMilestone - count} more for your next lantern` : " · Every lantern unlocked"} · <button type="button" className="ff-text-button" onClick={() => setJournal(true)}>Spirit journal</button></p>
      {receipt.stepCompleted && onSeal ? <>
        <button className="ff-primary" onClick={() => onSeal(receipt)}>Continue to the seal <span aria-hidden="true">→</span></button>
        <button className="ff-text-button" onClick={onAgain}>Run again</button>
      </> : <>
        <button className="ff-primary" onClick={onAgain}>Run again <span>↗</span></button>
        <button className="ff-text-button" onClick={onExit}>Back to the map</button>
      </>}
    </Panel>}
    {journal && <SpiritJournal onClose={() => setJournal(false)} />}
  </main>;
}
