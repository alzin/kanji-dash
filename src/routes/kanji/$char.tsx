import { createFileRoute, Link, notFound } from "@tanstack/react-router";
import { KanjiCard, PlayBlock } from "@/components/learn/blocks";
import { ArticleList, Breadcrumbs, LearnScreen, PlayCta } from "@/components/learn/layout";
import { CHAPTER_NAMES, kanjiByChar, levelOfChapter } from "@/data";
import type { Kanji } from "@/data/n5/types";
import { ENTITY_NAME, absoluteUrl, articlesTeaching, clusterBySlug, kanjiNotes, loadKanjiNote } from "@/lib/blog";
import { PUBLISHER, breadcrumbLd, pageHead } from "@/lib/seo";

export const Route = createFileRoute("/kanji/$char")({
  loader: async ({ params }) => {
    const char = decodeURIComponent(params.char).normalize("NFC");
    const kanji = kanjiByChar.get(char);
    if (!kanji) throw notFound();
    const note = await loadKanjiNote(char);
    return { kanji, note: note?.html ?? null, meta: kanjiNotes.find((entry) => entry.char === char) ?? null };
  },
  head: ({ loaderData }) => (loaderData ? headFor(loaderData.kanji, loaderData.note !== null, loaderData.meta?.updated) : {}),
  component: KanjiPage,
});

const hubSlug = (kanji: Kanji) => `jlpt-${(levelOfChapter(kanji.ch) ?? "N5").toLowerCase()}-kanji`;

function headFor(kanji: Kanji, published: boolean, updated: string | undefined) {
  const level = levelOfChapter(kanji.ch) ?? "N5";
  const path = `/kanji/${kanji.c}`;
  const readings = [kanji.on, kanji.kun].filter(Boolean).join(" · ");
  const description = `${kanji.c} means “${kanji.m}”. ${level} kanji, ${kanji.strokes} strokes. Readings ${readings}. Stroke order, a mnemonic and example words, then practise it in the Kanji Dash game.`;
  const hub = clusterBySlug.get(hubSlug(kanji));
  return pageHead({
    title: `${kanji.c} kanji meaning: ${kanji.m} (JLPT ${level}) · Kanji Dash`,
    description: description.slice(0, 300),
    path,
    // Only kanji pages with a written note are indexed; the rest are useful in the app but thin.
    index: published,
    jsonLd: [
      {
        "@type": "LearningResource",
        name: `The kanji ${kanji.c} (${kanji.m})`,
        url: absoluteUrl(path),
        learningResourceType: "Kanji reference",
        educationalLevel: `JLPT ${level}`,
        inLanguage: ["en", "ja"],
        teaches: { "@type": "DefinedTerm", name: kanji.c, description: kanji.m, inDefinedTermSet: `JLPT ${level} kanji` },
        isAccessibleForFree: true,
        publisher: PUBLISHER,
        ...(updated ? { dateModified: updated } : {}),
      },
      breadcrumbLd([
        { name: ENTITY_NAME, path: "/" },
        { name: "Guides", path: "/learn" },
        ...(hub ? [{ name: hub.name, path: `/learn/${hub.slug}` }] : []),
        { name: `${kanji.c} (${kanji.m})`, path },
      ]),
    ],
  });
}

function KanjiPage() {
  const { kanji, note } = Route.useLoaderData();
  const level = levelOfChapter(kanji.ch) ?? "N5";
  const hub = clusterBySlug.get(hubSlug(kanji));
  const teaching = articlesTeaching(kanji.c);
  return (
    <LearnScreen>
      <Breadcrumbs items={[{ name: "Guides", to: "/learn" }, ...(hub ? [{ name: hub.name, to: `/learn/${hub.slug}` }] : []), { name: kanji.c }]} />
      <header className="learn-hero">
        <p className="learn-eyebrow">JLPT {level} kanji · {CHAPTER_NAMES[kanji.ch]?.name}</p>
        <h1 className="font-serif"><span lang="ja">{kanji.c}</span> kanji: {kanji.m}</h1>
        <p>Meaning, readings, stroke order, a mnemonic and example words for <span lang="ja">{kanji.c}</span>.</p>
      </header>
      <KanjiCard char={kanji.c} />
      {note && <div className="article-body"><div className="article-prose" dangerouslySetInnerHTML={{ __html: note }} /></div>}
      {kanji.vocab.length > 3 && (
        <section aria-labelledby="more-words">
          <h2 id="more-words" className="learn-section-title font-serif">More words with <span lang="ja">{kanji.c}</span></h2>
          <ul className="learn-vocab learn-vocab-wide">
            {kanji.vocab.slice(3).map((word) => <li key={word.w}><span lang="ja" className="font-serif text-lg">{word.w}</span> <span lang="ja">({word.r})</span> {word.m}</li>)}
          </ul>
        </section>
      )}
      <PlayBlock region={kanji.ch} />
      {teaching.length > 0 && (
        <section aria-labelledby="guides">
          <h2 id="guides" className="learn-section-title font-serif">Guides that teach <span lang="ja">{kanji.c}</span></h2>
          <ArticleList articles={teaching} />
        </section>
      )}
      {hub && <p className="text-sm"><Link to="/learn/$slug" params={{ slug: hub.slug }} className="font-bold text-primary">See every {level} kanji</Link></p>}
      <PlayCta />
    </LearnScreen>
  );
}
