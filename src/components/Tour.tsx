import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";

export type TourRect = { left: number; top: number; width: number; height: number };

export type TourStep = {
  title: string;
  body: string;
  target?: string | string[];
  rect?: () => TourRect | null;
  action?: string;
  open?: boolean;
  next?: string;
};

type Props = {
  label: string;
  steps: TourStep[];
  index: number;
  onNext: () => void;
  onSkip: () => void;
};

const PAD = 8;
const CARD_GAP = 14;

function visibleRect(selectors: string[]): TourRect | null {
  for (const selector of selectors) {
    for (const element of document.querySelectorAll<HTMLElement>(selector)) {
      const r = element.getBoundingClientRect();
      if (r.width > 0 && r.height > 0) return { left: r.left, top: r.top, width: r.width, height: r.height };
    }
  }
  return null;
}

function same(a: TourRect | null, b: TourRect | null): boolean {
  if (!a || !b) return a === b;
  return Math.abs(a.left - b.left) < 0.5 && Math.abs(a.top - b.top) < 0.5 && Math.abs(a.width - b.width) < 0.5 && Math.abs(a.height - b.height) < 0.5;
}

export function Tour({ label, steps, index, onNext, onSkip }: Props) {
  const step = steps[index];
  const [hole, setHole] = useState<TourRect | null>(null);
  const [viewport, setViewport] = useState({ w: 0, h: 0 });
  const [cardHeight, setCardHeight] = useState(0);
  const card = useRef<HTMLDivElement>(null);
  const primary = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!step) return;
    let frame = 0, last: TourRect | null = null, lastW = 0, lastH = 0;
    const selectors = step.target ? (Array.isArray(step.target) ? step.target : [step.target]) : [];
    const measure = () => {
      const r = step.rect ? step.rect() : selectors.length ? visibleRect(selectors) : null;
      const padded = r && { left: r.left - PAD, top: r.top - PAD, width: r.width + PAD * 2, height: r.height + PAD * 2 };
      if (!same(padded, last)) { last = padded; setHole(padded); }
      if (innerWidth !== lastW || innerHeight !== lastH) { lastW = innerWidth; lastH = innerHeight; setViewport({ w: innerWidth, h: innerHeight }); }
      frame = requestAnimationFrame(measure);
    };
    measure();
    return () => cancelAnimationFrame(frame);
  }, [step]);

  useLayoutEffect(() => {
    if (card.current) setCardHeight(card.current.offsetHeight);
  });

  useEffect(() => {
    if (step && !step.action) primary.current?.focus({ preventScroll: true });
  }, [index, step]);

  useEffect(() => {
    const key = (event: KeyboardEvent) => {
      if (event.key === "Escape") { event.preventDefault(); event.stopPropagation(); onSkip(); }
    };
    window.addEventListener("keydown", key, true);
    return () => window.removeEventListener("keydown", key, true);
  }, [onSkip]);

  if (!step || typeof document === "undefined") return null;

  const width = Math.min(360, viewport.w - 24);
  let cardLeft = (viewport.w - width) / 2, cardTop = (viewport.h - cardHeight) / 2;
  if (hole) {
    cardLeft = Math.min(Math.max(12, hole.left + hole.width / 2 - width / 2), viewport.w - width - 12);
    const below = hole.top + hole.height + CARD_GAP, above = hole.top - CARD_GAP - cardHeight;
    if (below + cardHeight <= viewport.h - 12) cardTop = below;
    else if (above >= 12) cardTop = above;
    else cardTop = Math.max(12, viewport.h - cardHeight - 12);
  }
  const blockers = step.open
    ? []
    : hole && step.action
    ? [
        { left: 0, top: 0, width: viewport.w, height: Math.max(0, hole.top) },
        { left: 0, top: hole.top + hole.height, width: viewport.w, height: Math.max(0, viewport.h - hole.top - hole.height) },
        { left: 0, top: hole.top, width: Math.max(0, hole.left), height: hole.height },
        { left: hole.left + hole.width, top: hole.top, width: Math.max(0, viewport.w - hole.left - hole.width), height: hole.height },
      ]
    : [{ left: 0, top: 0, width: viewport.w, height: viewport.h }];

  return createPortal(
    <div className="tour" data-testid="tour" data-step={index}>
      {blockers.map((b, i) => <div key={i} className="tour-block" style={b} />)}
      {hole
        ? <div className={`tour-hole${step.action ? " tour-hole-action" : ""}${step.open ? " tour-hole-open" : ""}`} style={hole} aria-hidden="true" />
        : !step.open && <div className="tour-dim" aria-hidden="true" />}
      <div ref={card} className="tour-card" role="dialog" aria-modal="false" aria-label={label} aria-describedby={step.body ? "tour-body" : undefined}
        style={{ left: cardLeft, top: cardTop, width }}>
        <div className="tour-top">
          <span className="tour-count">{index + 1} of {steps.length}</span>
          <button type="button" className="tour-skip" onClick={onSkip}>Skip tutorial</button>
        </div>
        <h2 className="tour-title" aria-live="polite">{step.title}</h2>
        {step.body && <p id="tour-body" className="tour-body">{step.body}</p>}
        <ol className="tour-dots" aria-hidden="true">
          {steps.map((_, i) => <li key={i} data-state={i < index ? "done" : i === index ? "current" : "todo"} />)}
        </ol>
        {step.action
          ? <p className="tour-action" role="status"><b>Your turn</b> {step.action}</p>
          : <button ref={primary} type="button" className="tour-next" data-testid="tour-next" onClick={onNext}>
              {step.next ?? (index + 1 === steps.length ? "Let’s go" : "Next")} <span aria-hidden="true">→</span>
            </button>}
      </div>
    </div>,
    document.body,
  );
}
