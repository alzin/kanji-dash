import { Link, useRouter } from "@tanstack/react-router";
import { useEffect, useState, type MouseEvent } from "react";
import { CHAPTER_NAMES, REGIONS, kanjiByChar, kanjiOfLevel, levelOfChapter, type JLPTLevel } from "@/data";
import { StrokeOrderTile } from "@/components/StrokeOrder";
import { WordRuby } from "@/components/WordRuby";
import { getSnapshot, isChapterUnlocked, selectLevel } from "@/lib/srs";
import { publishedKanji, type Quiz, type Segment } from "@/lib/blog";

/** Link to a kanji's own page once it is published, otherwise plain text. */
export function KanjiLink({ char, className = "" }: { char: string; className?: string }) {
  if (!publishedKanji.has(char)) return <span lang="ja" className={className}>{char}</span>;
  return <Link to="/kanji/$char" params={{ char }} lang="ja" className={`learn-kanji-link ${className}`}>{char}</Link>;
}

export function KanjiCard({ char }: { char: string }) {
  const kanji = kanjiByChar.get(char);
  if (!kanji) return null;
  const level = levelOfChapter(kanji.ch);
  return (
    <aside className="learn-card learn-kanji-card" aria-label={`Kanji ${char}: ${kanji.m}`}>
      <StrokeOrderTile kanji={kanji} className="learn-kanji-glyph font-serif" />
      <div className="min-w-0">
        <p className="learn-eyebrow">{level} kanji · {kanji.strokes} strokes</p>
        <h3 className="font-serif text-2xl font-bold">
          <KanjiLink char={char} /> <span className="text-lg text-muted-foreground">{kanji.m}</span>
        </h3>
        <dl className="learn-readings">
          {kanji.on && <><dt>On</dt><dd lang="ja">{kanji.on}</dd></>}
          {kanji.kun && <><dt>Kun</dt><dd lang="ja">{kanji.kun}</dd></>}
        </dl>
        <p className="learn-mnemonic"><b>Mnemonic:</b> {kanji.mn}</p>
        <ul className="learn-vocab">
          {kanji.vocab.slice(0, 3).map((word) => (
            <li key={word.w}><WordRuby vocab={word} focus={char} className="text-lg" /> <span>{word.m}</span></li>
          ))}
        </ul>
      </div>
    </aside>
  );
}

export function StrokeOrderBlock({ char }: { char: string }) {
  const kanji = kanjiByChar.get(char);
  if (!kanji) return null;
  return (
    <figure className="learn-card learn-stroke">
      <StrokeOrderTile kanji={kanji} className="learn-stroke-tile font-serif" />
      <figcaption>Stroke order of <span lang="ja">{char}</span> ({kanji.m}), {kanji.strokes} {kanji.strokes === 1 ? "stroke" : "strokes"}. Tap to play.</figcaption>
    </figure>
  );
}

export function KanjiList({ chars }: { chars: string }) {
  return (
    <ul className="learn-kanji-list">
      {[...chars].map((char) => {
        const kanji = kanjiByChar.get(char);
        return (
          <li key={char}>
            <KanjiLink char={char} className="font-serif text-3xl font-bold" />
            <span>{kanji?.m}</span>
          </li>
        );
      })}
    </ul>
  );
}

export function KanjiTable({ level }: { level: JLPTLevel }) {
  const cards = kanjiOfLevel(level);
  return (
    <div className="article-table">
      <table>
        <caption className="sr-only">All {cards.length} {level} kanji in Kanji Dash, with meanings and readings</caption>
        <thead>
          <tr><th>Kanji</th><th>Meaning</th><th>On reading</th><th>Kun reading</th><th>Strokes</th><th>Region</th></tr>
        </thead>
        <tbody>
          {cards.map((kanji) => (
            <tr key={kanji.c}>
              <td><KanjiLink char={kanji.c} className="font-serif text-2xl font-bold" /></td>
              <td>{kanji.m}</td>
              <td lang="ja">{kanji.on || "—"}</td>
              <td lang="ja">{kanji.kun || "—"}</td>
              <td>{kanji.strokes}</td>
              <td><Link to="/" search={{ stop: kanji.ch }}>{CHAPTER_NAMES[kanji.ch]?.name}</Link></td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/**
 * "Play these kanji": opens the region's checkpoint when the visitor has unlocked it, and the
 * map at that region otherwise. The server render always links to the map, which works for
 * every visitor; the client upgrades the link once it can read the saved progress.
 */
export function PlayBlock({ region }: { region: number }) {
  const info = REGIONS.find((entry) => entry.id === region);
  const level = levelOfChapter(region);
  const [unlocked, setUnlocked] = useState(false);
  useEffect(() => setUnlocked(isChapterUnlocked(getSnapshot(), region)), [region]);
  if (!info || !level) return null;
  const onClick = () => selectLevel(level);
  return (
    <aside className="learn-play" aria-label={`Play ${info.name}`}>
      <div>
        <p className="learn-eyebrow">Play these kanji · {level}</p>
        <p className="font-serif text-xl font-bold">{info.name} <span lang="ja" className="text-base text-muted-foreground">{info.jp}</span></p>
        <p className="learn-play-chars" lang="ja">{[...info.chars].join(" ")}</p>
      </div>
      {unlocked ? (
        <Link to="/run" search={{ gate: region }} onClick={onClick} className="learn-button">Play this region</Link>
      ) : (
        <Link to="/" search={{ stop: region }} onClick={onClick} className="learn-button">Open on the map</Link>
      )}
    </aside>
  );
}

function Sentence({ text }: { text: string }) {
  const parts = text.split(/\[\[([^\]]+)\]\]/);
  return (
    <p className="learn-quiz-sentence" lang="ja">
      {parts.map((part, i) => (i % 2 ? <u key={i}>{part}</u> : <span key={i}>{part}</span>))}
    </p>
  );
}

/**
 * JLPT-style multiple choice. Every question, choice and explanation is in the server HTML so
 * crawlers can read it; the explanation sits in a <details> that opens once the reader answers.
 */
export function QuizBlock({ quiz }: { quiz: Quiz }) {
  const [picked, setPicked] = useState<Record<number, number>>({});
  const answered = Object.keys(picked).length;
  const score = quiz.questions.reduce((sum, question, i) => sum + (picked[i] === question.answer ? 1 : 0), 0);
  return (
    <section className="learn-card learn-quiz" aria-label={quiz.title}>
      <p className="learn-eyebrow">Quick check · {quiz.questions.length} {quiz.questions.length === 1 ? "question" : "questions"}</p>
      <h3 className="font-serif text-xl font-bold">{quiz.title}</h3>
      {quiz.instructions && <p className="text-sm text-muted-foreground">{quiz.instructions}</p>}
      <ol className="learn-quiz-questions">
        {quiz.questions.map((question, qi) => {
          const choice = picked[qi];
          const done = choice !== undefined;
          return (
            <li key={qi} className="learn-quiz-question">
              <fieldset>
                <legend>
                  <span className="learn-quiz-number">{qi + 1}</span> {question.prompt}
                </legend>
                {question.sentence && <Sentence text={question.sentence} />}
                <ol className="learn-quiz-choices">
                  {question.choices.map((text, ci) => {
                    const number = ci + 1;
                    const state = !done ? "" : number === question.answer ? "is-correct" : number === choice ? "is-wrong" : "is-dim";
                    return (
                      <li key={ci}>
                        <button
                          type="button"
                          className={`learn-quiz-choice ${state}`}
                          aria-pressed={choice === number}
                          disabled={done}
                          onClick={() => setPicked((value) => ({ ...value, [qi]: number }))}
                        >
                          <span className="learn-quiz-choice-number" aria-hidden="true">{number}</span>
                          <span lang="ja">{text}</span>
                          {done && number === question.answer && <span className="sr-only"> (correct answer)</span>}
                        </button>
                      </li>
                    );
                  })}
                </ol>
                <details className="learn-quiz-answer" open={done}>
                  <summary>{done ? (choice === question.answer ? "Correct!" : "Not quite.") : "Show the answer"}</summary>
                  <p><b>Answer: {question.answer}. <span lang="ja">{question.choices[question.answer - 1]}</span></b> {question.explanation}</p>
                </details>
              </fieldset>
            </li>
          );
        })}
      </ol>
      <p className="learn-quiz-score" aria-live="polite">
        {answered === quiz.questions.length ? `You scored ${score} of ${quiz.questions.length}.` : answered ? `${answered} of ${quiz.questions.length} answered.` : ""}
      </p>
    </section>
  );
}

/** Renders an article body. Internal links inside Markdown navigate without a page reload. */
export function ArticleBody({ segments }: { segments: Segment[] }) {
  const router = useRouter();
  const onClick = (event: MouseEvent<HTMLDivElement>) => {
    if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    const anchor = (event.target as HTMLElement).closest("a[data-href]");
    const href = anchor?.getAttribute("data-href");
    if (!href) return;
    event.preventDefault();
    void router.navigate({ href });
  };
  return (
    <div className="article-body" onClick={onClick}>
      {segments.map((segment, i) => {
        switch (segment.kind) {
          case "html": return <div key={i} className="article-prose" dangerouslySetInnerHTML={{ __html: segment.html }} />;
          case "kanji-table": return <KanjiTable key={i} level={segment.level as JLPTLevel} />;
          case "kanji-list": return <KanjiList key={i} chars={segment.chars} />;
          case "kanji-card": return <KanjiCard key={i} char={segment.char} />;
          case "stroke-order": return <StrokeOrderBlock key={i} char={segment.char} />;
          case "play": return <PlayBlock key={i} region={segment.region} />;
          case "quiz": return <QuizBlock key={i} quiz={segment.quiz} />;
        }
      })}
    </div>
  );
}
