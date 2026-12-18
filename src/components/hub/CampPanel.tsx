import { Link } from "@tanstack/react-router";
import { useState } from "react";
import { AppIcon } from "@/components/AppIcon";
import { ReminderSetting } from "@/components/DailyReminder";
import { InstallApp } from "@/components/InstallApp";
import { MusicToggle } from "@/components/MusicToggle";
import { SiteFooter } from "@/components/SiteFooter";
import { SoundToggle } from "@/components/SoundToggle";
import { resetHints } from "@/lib/hints";
import { JOURNEY_STOPS, LEVELS, kanjiOfLevel } from "@/data";
import { explorerRank } from "@/lib/expedition";
import { journeySeals } from "@/lib/journey";
import { dueCount, learningLevel, levelMasteryPct, selectLevel, streakCount, useSave } from "@/lib/srs";
import { localDay, stackOf } from "@/lib/stack-progress";
import { setTravelAnonymously, useTravellers } from "@/lib/travellers";
import { setEmailSubscribed, useEmailPreference } from "@/lib/email-preferences";
import { GameDrawer } from "./GameDrawer";

function TipsSetting() {
  const [reset, setReset] = useState(false);
  return (
    <p className="camp-fine">
      <button type="button" className="forest-text-button" data-testid="replay-tips" onClick={() => { resetHints(); setReset(true); }}>
        Show game tips again
      </button>
      <span aria-live="polite">{reset ? " Tips will show again as you play." : ""}</span>
    </p>
  );
}

function MapNameSetting() {
  const { signedIn, anonymous } = useTravellers();
  if (!signedIn) return null;
  return (
    <div className="reminder-setting">
      <button type="button" role="switch" aria-checked={!anonymous} onClick={() => void setTravelAnonymously(!anonymous)} className="music-toggle">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <circle cx="12" cy="8" r="4" /><path d="M4 21a8 8 0 0 1 16 0" />{anonymous && <path d="m3 3 18 18" />}
        </svg>
        <span>Name on the shared map {anonymous ? "hidden" : "shown"}</span>
      </button>
      <p className="camp-fine">Other learners see your traveller at your checkpoint, {anonymous ? "as an anonymous 旅人." : "with your first name."}</p>
    </div>
  );
}

function EmailSetting() {
  const { subscribed, busy, failed } = useEmailPreference();
  if (subscribed === null) return failed ? <p role="status" className="camp-fine">Email settings could not be loaded. Try again later.</p> : null;
  return (
    <div className="reminder-setting">
      <button type="button" role="switch" aria-checked={subscribed} disabled={busy} onClick={() => void setEmailSubscribed(!subscribed)} className="music-toggle">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <rect x="3" y="5" width="18" height="14" rx="2" /><path d="m3 7 9 6 9-6" />{!subscribed && <path d="m3 3 18 18" />}
        </svg>
        <span>News emails {subscribed ? "on" : "off"}</span>
      </button>
      <p role="status" className="camp-fine">
        {failed ? "That did not save. Check your connection and try again." : subscribed ? "Now and then we email about new levels and features. Every email has a one-click unsubscribe link." : "We will not email you news or announcements."}
      </p>
    </div>
  );
}

export function CampPanel({ onClose, onShowTitle }: { onClose: () => void; onShowTitle: () => void }) {
  const save = useSave();
  const level = learningLevel(save), rank = explorerRank(save), due = dueCount(save);
  const all = kanjiOfLevel(save.selectedLevel);
  const mastered = all.filter((k) => save.progress[k.c]?.mastery === 3).length;
  const encountered = all.filter((k) => (save.progress[k.c]?.mastery ?? 0) > 0).length;
  const stack = stackOf(save), today = localDay();
  const quests = [
    { title: "Type a reading from memory", detail: "At a checkpoint seal", done: stack.quests.day === today && stack.quests.typed > 0, to: "/" },
    { title: "Trace a kanji", detail: "In the Stroke Dojo", done: stack.strokeDay === today, to: "/practice" },
  ] as const;
  const completed = quests.filter((q) => q.done).length;

  return (
    <GameDrawer label="Your camp" eyebrow="野営 · CAMP" title="Your camp" onClose={onClose} className="camp-drawer">
      <section className="camp-rank" aria-label="Your journey so far">
        <div className="camp-rank-top">
          <span className="camp-rank-mark" aria-hidden="true">旅</span>
          <div>
            <small>LEVEL {rank.level} EXPLORER</small>
            <strong>{rank.title}</strong>
          </div>
        </div>
        <div className="camp-xp">
          <span>XP to the next level</span>
          <b>{rank.progress} / 200 XP</b>
        </div>
        <div className="world-meter" aria-hidden="true"><span style={{ width: `${rank.progress / 2}%` }} /></div>
        <dl className="camp-stats">
          <div><dt>Day streak</dt><dd data-testid="stat-streak">{streakCount(save)}</dd></div>
          <div><dt>Mon</dt><dd data-testid="stat-mon">{save.coins}</dd></div>
          <div><dt>Sessions</dt><dd data-testid="stat-runs">{save.runsCompleted}</dd></div>
          <div><dt>Seals</dt><dd data-testid="stat-seals" aria-label={`${journeySeals(save)} of ${JOURNEY_STOPS.length} checkpoints earned`}>{journeySeals(save)}<small>/{JOURNEY_STOPS.length}</small></dd></div>
        </dl>
      </section>

      <section className="camp-section" aria-labelledby="camp-quests">
        <div className="camp-section-head">
          <h3 id="camp-quests">Today’s quests</h3>
          <b>{completed}/3</b>
        </div>
        <div className="camp-quests">
          {quests.map((q) => (
            <Link key={q.title} to={q.to} className="camp-quest" data-done={q.done || undefined}>
              <span className="camp-quest-check" aria-hidden="true">{q.done ? "✓" : ""}</span>
              <span><strong>{q.title}</strong><small>{q.detail}</small></span>
              <span aria-hidden="true">›</span>
            </Link>
          ))}
        </div>
        <p className="camp-fine">
          {completed === 3 ? "All three quests done for today." : due ? `${due} ${due === 1 ? "word is" : "words are"} due for review.` : "No reviews due right now."}
        </p>
      </section>

      <section className="camp-section" aria-labelledby="camp-flow">
        <div className="camp-section-head"><h3 id="camp-flow">Other ways to play</h3></div>
        <div className="camp-modes">
          <Link to="/run" search={{ mode: "stack" }} className="camp-mode">
            <span className="camp-mode-glyph" aria-hidden="true">積</span>
            <span><strong>Word Weaver</strong><small>Stack falling words from memory</small></span>
          </Link>
          <Link to="/run" search={{ mode: "runner" }} className="camp-mode">
            <span className="camp-mode-glyph" aria-hidden="true">灯</span>
            <span><strong>Lantern Dash</strong><small>Carry fireflies down the trail</small></span>
          </Link>
          <Link to="/practice" className="camp-mode">
            <span className="camp-mode-glyph" aria-hidden="true">筆</span>
            <span><strong>Stroke Dojo</strong><small>Trace each kanji, stroke by stroke</small></span>
          </Link>
          <Link to="/collection" className="camp-mode">
            <span className="camp-mode-glyph" aria-hidden="true">字</span>
            <span><strong>Kanji Collection</strong><small>Every kanji you have met</small></span>
          </Link>
        </div>
      </section>

      <section className="camp-section" aria-labelledby="camp-road">
        <div className="camp-section-head"><h3 id="camp-road">Your road</h3></div>
        <div role="group" aria-label="JLPT level" className="camp-levels">
          {LEVELS.map((l) => (
            <button key={l} type="button" aria-label={`${l} ${kanjiOfLevel(l).length} kanji`} aria-pressed={l === save.selectedLevel} title={`Study ${l}`} onClick={() => selectLevel(l)}>
              {l}
            </button>
          ))}
        </div>
        <p className="camp-fine">Start at any level. Your next adventure uses {level}.</p>
        <p className="camp-count"><strong>{encountered}</strong> / {all.length} kanji discovered</p>
        <div className="world-meter" aria-hidden="true"><span style={{ width: `${encountered / all.length * 100}%` }} /></div>
        <small className="camp-fine" data-testid="mastery-summary">{mastered}/{all.length} mastered · {levelMasteryPct(save, save.selectedLevel)}% mastery progress</small>
      </section>

      <section className="camp-section" aria-labelledby="camp-settings">
        <div className="camp-section-head"><h3 id="camp-settings">Settings</h3></div>
        <div className="camp-settings">
          <SoundToggle variant="inline" />
          <MusicToggle />
        </div>
        <ReminderSetting />
        <MapNameSetting />
        <EmailSetting />
        <InstallApp />
        <button type="button" className="forest-text-button camp-title-link" onClick={onShowTitle}>
          <AppIcon name="seal" className="h-4 w-4" /> View the title screen
        </button>
        <TipsSetting />
      </section>
      <SiteFooter />
    </GameDrawer>
  );
}
