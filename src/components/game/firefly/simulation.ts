import { SPIRITS, gateTimesOf, type GateMode, type RunnerDifficulty, type SpiritId } from "../../../lib/firefly-catalog";

export const FIXED_STEP = 1 / 120;
export const STAGE_SECONDS = 30;
export const LANE_CHANGE_SECONDS = 0.15;
export const GATE_SIGHT: Record<RunnerDifficulty, number> = { standard: 3.4, relaxed: 3.6 };
export const PACE: Record<RunnerDifficulty, { start: number; end: number; streak: number }> = {
  standard: { start: 1.1, end: 1.35, streak: 0.1 },
  relaxed: { start: 0.85, end: 0.85, streak: 0 },
};
const PACE_EASE_RATE = 1.5;
const EPSILON = 1e-8;

export type { GateMode };
export type GateContent = { labels: [string, string, string]; answer: 0 | 1 | 2; card: string; word: string; mode: GateMode };
export type GateResult = { id: number; gate: number; lane: number; correct: boolean; card: string; word: string; mode: GateMode };
export type FireflyEntity = {
  id: number;
  kind: "firefly" | "cage" | "gate";
  lane: number;
  time: number;
  resolved: boolean;
  spirit?: SpiritId;
  gate?: number;
  content?: GateContent;
  chosen?: number;
};
export type FireflyCue = {
  serial: number;
  kind: "firefly" | "rescue" | "hit" | "gate" | "delivery" | "lost";
  spirit?: SpiritId;
};
export type FireflyState = {
  phase: "running" | "delivery" | "lost";
  stage: 0 | 1 | 2;
  elapsed: number;
  stageTime: number;
  lane: number;
  playerLane: number;
  hearts: number;
  maxHearts: number;
  immunityRemaining: number;
  chain: number;
  score: number;
  fireflies: number;
  rescued: SpiritId[];
  events: FireflyEntity[];
  lastEvent?: FireflyCue;
  difficulty: RunnerDifficulty;
  collected: SpiritId[];
  sight: number;
  awaitingGate: number | null;
  gateResults: GateResult[];
  gatesResolved: number;
  gatesCorrect: number;
  gateStreak: number;
  pace: number;
  seed: number;
  accumulator: number;
  nextGate: number;
  nextEntityId: number;
  cueSerial: number;
};
export type FireflyResult = { score: number; rescued: SpiritId[]; delivered: boolean };

export const multiplierOf = (chain: number): number => Math.min(4, 1 + Math.floor(chain / 10));

export function targetPace(s: Pick<FireflyState, "difficulty" | "elapsed" | "gateStreak">): number {
  const pace = PACE[s.difficulty];
  const progress = Math.min(1, s.elapsed / (3 * STAGE_SECONDS));
  return pace.start + (pace.end - pace.start) * progress + pace.streak * Math.min(1, s.gateStreak / 6);
}

function random(s: FireflyState): number {
  s.seed = (s.seed + 0x6d2b79f5) >>> 0;
  let n = s.seed;
  n = Math.imul(n ^ (n >>> 15), n | 1);
  n ^= n + Math.imul(n ^ (n >>> 7), n | 61);
  return ((n ^ (n >>> 14)) >>> 0) / 4294967296;
}

function shuffled<T>(s: FireflyState, values: readonly T[]): T[] {
  const out = [...values];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(random(s) * (i + 1));
    [out[i], out[j]] = [out[j]!, out[i]!];
  }
  return out;
}

function cue(s: FireflyState, kind: FireflyCue["kind"], spirit?: SpiritId): void {
  s.lastEvent = { serial: ++s.cueSerial, kind, ...(spirit ? { spirit } : {}) };
}

function addEvent(s: FireflyState, kind: FireflyEntity["kind"], lane: number, time: number, spirit?: SpiritId, gate?: number): void {
  s.events.push({ id: s.nextEntityId++, kind, lane, time, resolved: false, ...(spirit ? { spirit } : {}), ...(gate === undefined ? {} : { gate }) });
}

function buildStage(s: FireflyState): void {
  const start = s.stage * STAGE_SECONDS;
  const gates = gateTimesOf(s.stage);
  for (const time of gates) addEvent(s, "gate", 1, start + time, undefined, s.nextGate++);
  const gaps = gates.slice(0, -1).map((time, i) => [time, gates[i + 1]!] as const);
  const cageGaps = s.stage === 2 ? [0, 3] : [0, 4];
  const spirits = shuffled(s, SPIRITS.filter((spirit) => spirit.stage === s.stage).map((spirit) => spirit.id));
  spirits.sort((a, b) => Number(s.collected.includes(a)) - Number(s.collected.includes(b)));
  cageGaps.forEach((gap, i) => {
    const [from, to] = gaps[gap]!, time = (from + to) / 2;
    const lane = s.stage === 0 && i === 0 ? 1 : Math.floor(random(s) * 3);
    addEvent(s, "cage", lane, start + time, spirits[i]!);
    for (const offset of [-1.2, -0.8, -0.4]) addEvent(s, "firefly", lane, start + time + offset);
  });

  const lastPickup = s.stage === 2 ? 23.3 : 28.7;
  let lane = 1;
  for (let time = 2.8; time < lastPickup; time += 0.8) {
    if (Math.floor(time * 10) % 4 === 0) lane = Math.floor(random(s) * 3);
    if (gates.some((gate) => Math.abs(gate - time) < 0.5)) continue;
    addEvent(s, "firefly", lane, start + time);
  }
  s.events.sort((a, b) => a.time - b.time || a.id - b.id);
}

export function createFireflyState(options: { seed: number; difficulty: RunnerDifficulty; collected: SpiritId[] }): FireflyState {
  const maxHearts = 3;
  const s: FireflyState = {
    phase: "running", stage: 0, elapsed: 0, stageTime: 0, lane: 1, playerLane: 1,
    hearts: maxHearts, maxHearts,
    immunityRemaining: 0, chain: 0, score: 0, fireflies: 0, rescued: [], events: [],
    difficulty: options.difficulty, collected: [...options.collected],
    sight: GATE_SIGHT[options.difficulty], awaitingGate: null, gateResults: [], gatesResolved: 0, gatesCorrect: 0, gateStreak: 0,
    pace: PACE[options.difficulty].start,
    seed: options.seed >>> 0, accumulator: 0, nextGate: 0, nextEntityId: 1, cueSerial: 0,
  };
  buildStage(s);
  return s;
}

export function chooseLane(s: FireflyState, lane: number): boolean {
  if (s.phase !== "running" || !Number.isFinite(lane)) return false;
  s.lane = Math.max(0, Math.min(2, Math.round(lane)));
  return true;
}

export function assignGate(s: FireflyState, id: number, content: GateContent): boolean {
  const gate = s.events.find((e) => e.id === id && e.kind === "gate");
  if (!gate || gate.resolved || gate.content) return false;
  if (content.labels.length !== 3 || content.labels.some((label) => typeof label !== "string" || !label)) return false;
  if (![0, 1, 2].includes(content.answer) || !content.card || !content.word) return false;
  gate.content = { ...content, labels: [...content.labels] };
  if (s.awaitingGate === id) s.awaitingGate = null;
  return true;
}

export function takeGateResults(s: FireflyState): GateResult[] {
  const results = s.gateResults;
  s.gateResults = [];
  return results;
}

function loseHeart(s: FireflyState): void {
  s.immunityRemaining = 1.5;
  s.hearts--;
  s.chain = 0;
  cue(s, "hit");
  if (s.hearts > 0) return;
  s.hearts = 0;
  s.phase = "lost";
  cue(s, "lost");
}

function resolveGate(s: FireflyState, event: FireflyEntity, content: GateContent): void {
  const lane = s.lane, correct = lane === content.answer;
  event.chosen = lane;
  s.gatesResolved++;
  s.gateResults.push({ id: event.id, gate: event.gate ?? 0, lane, correct, card: content.card, word: content.word, mode: content.mode });
  if (!correct) {
    s.gateStreak = 0;
    loseHeart(s);
    return;
  }
  s.gatesCorrect++;
  s.score += content.mode === "intro" ? 25 : 50 * multiplierOf(s.chain);
  s.chain++;
  s.gateStreak++;
  cue(s, "gate");
}

function resolveArrivals(s: FireflyState): void {
  for (const event of s.events) {
    if (event.resolved || event.time > s.elapsed + EPSILON) continue;
    event.resolved = true;
    const distance = Math.abs(s.playerLane - event.lane);
    if (event.kind === "gate") {
      if (event.content) resolveGate(s, event, event.content);
      if (s.phase !== "running") return;
    } else if (distance > 0.45) {
      continue;
    } else if (event.kind === "firefly") {
      s.score += 10 * multiplierOf(s.chain);
      s.chain++;
      s.fireflies++;
      cue(s, "firefly");
    } else if (event.spirit) {
      s.rescued.push(event.spirit);
      s.score += 250;
      cue(s, "rescue", event.spirit);
    }
  }
}

function inSight(s: FireflyState, e: FireflyEntity): boolean {
  return e.kind === "gate" && !e.resolved && e.time - s.elapsed <= s.sight + EPSILON;
}

function pendingGate(s: FireflyState): FireflyEntity | undefined {
  const next = s.events.find((e) => e.kind === "gate" && !e.resolved);
  return next && !next.content && inSight(s, next) ? next : undefined;
}

function tick(s: FireflyState): void {
  s.pace += (targetPace(s) - s.pace) * Math.min(1, FIXED_STEP * PACE_EASE_RATE);
  const dt = FIXED_STEP * s.pace;
  const stageEnd = (s.stage + 1) * STAGE_SECONDS;
  const step = Math.min(dt, Math.max(0, stageEnd - s.elapsed));
  s.elapsed += step;
  s.stageTime = s.elapsed - s.stage * STAGE_SECONDS;
  s.playerLane += Math.sign(s.lane - s.playerLane) * Math.min(Math.abs(s.lane - s.playerLane), step / LANE_CHANGE_SECONDS);
  s.immunityRemaining = Math.max(0, s.immunityRemaining - step);
  resolveArrivals(s);
  if (s.phase !== "running") return;
  if (s.elapsed + EPSILON < stageEnd) return;
  s.elapsed = stageEnd;
  s.stageTime = STAGE_SECONDS;
  if (s.stage < 2) {
    s.stage = (s.stage + 1) as 1 | 2;
    s.stageTime = 0;
    buildStage(s);
  } else {
    s.phase = "delivery";
    s.score += 500;
    cue(s, "delivery");
  }
}

export function advanceFirefly(s: FireflyState, seconds: number): void {
  if (s.phase !== "running" || !Number.isFinite(seconds) || seconds < 0) return;
  if (s.awaitingGate === null) s.accumulator += seconds;
  while (s.accumulator + EPSILON >= FIXED_STEP && s.phase === "running") {
    const pending = pendingGate(s);
    if (pending) { s.awaitingGate = pending.id; return; }
    s.accumulator = Math.max(0, s.accumulator - FIXED_STEP);
    tick(s);
  }
  if (s.phase !== "running") { s.accumulator = 0; return; }
  s.awaitingGate = pendingGate(s)?.id ?? null;
}

export function advanceWithGates(s: FireflyState, seconds: number, provide: (gate: Readonly<FireflyEntity>) => GateContent | null): void {
  advanceFirefly(s, seconds);
  for (let guard = 0; s.awaitingGate !== null && guard < 8; guard++) {
    const gate = s.events.find((e) => e.id === s.awaitingGate)!;
    const content = provide(gate);
    if (!content || !assignGate(s, gate.id, content)) { gate.resolved = true; s.awaitingGate = null; }
    advanceFirefly(s, 0);
  }
}

export function getFireflyResult(s: FireflyState): FireflyResult {
  return { score: s.score, rescued: [...s.rescued], delivered: s.phase === "delivery" };
}

export function validateRoute(events: readonly FireflyEntity[], stageStart = 0): boolean {
  const inStage = (e: FireflyEntity) => e.time >= stageStart && e.time < stageStart + STAGE_SECONDS;
  const gates = events.filter((e) => e.kind === "gate" && inStage(e)).map((e) => e.time).sort((a, b) => a - b);
  const longestSight = Math.max(...Object.values(GATE_SIGHT));
  if (gates.length && gates[0]! - stageStart < longestSight + FIXED_STEP) return false;
  if (gates.some((time, i) => i > 0 && time - gates[i - 1]! < longestSight - EPSILON)) return false;
  const near = (time: number, clearance: number) => gates.some((gate) => Math.abs(gate - time) < clearance - EPSILON);
  return events.filter(inStage).every((event) =>
    event.kind === "gate" || !near(event.time, event.kind === "cage" ? 1 : 0.45));
}
