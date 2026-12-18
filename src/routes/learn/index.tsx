import { createFileRoute, Link } from "@tanstack/react-router";
import { ArticleList, Breadcrumbs, LearnScreen, PlayCta } from "@/components/learn/layout";
import { ENTITY_NAME, absoluteUrl, articleBySlug, articles, articlesInCluster, clusters, latestArticles } from "@/lib/blog";
import { PUBLISHER, breadcrumbLd, pageHead } from "@/lib/seo";

const TITLE = "Kanji Dash Guides: Learn Kanji and Pass the JLPT";
const DESCRIPTION = "Free guides to JLPT N5 to N2 kanji: level lists, study methods, readings, and quizzes you can play, written by the team behind the Kanji Dash game.";

export const Route = createFileRoute("/learn/")({
  head: () => pageHead({
    title: TITLE,
    description: DESCRIPTION,
    path: "/learn",
    jsonLd: [
      {
        "@type": "Blog",
        name: "Kanji Dash Guides",
        url: absoluteUrl("/learn"),
        description: DESCRIPTION,
        publisher: PUBLISHER,
        blogPost: latestArticles(20).map((article) => ({ "@type": "BlogPosting", headline: article.title, url: absoluteUrl(article.url), datePublished: article.published })),
      },
      breadcrumbLd([{ name: ENTITY_NAME, path: "/" }, { name: "Guides", path: "/learn" }]),
    ],
  }),
  component: LearnIndex,
});

function LearnIndex() {
  const latest = latestArticles(6);
  return (
    <LearnScreen>
      <Breadcrumbs items={[{ name: "Guides" }]} />
      <header className="learn-hero">
        <p className="learn-eyebrow">Kanji Dash guides</p>
        <h1 className="font-serif">Learn kanji, pass the JLPT</h1>
        <p>Clear answers to the questions learners ask on the way from N5 to N2, with real kanji, readings and quizzes from the game.</p>
      </header>

      {latest.length > 0 && (
        <section aria-labelledby="latest">
          <h2 id="latest" className="learn-section-title font-serif">Latest guides</h2>
          <ArticleList articles={latest} showCluster />
        </section>
      )}

      <section aria-labelledby="topics">
        <h2 id="topics" className="learn-section-title font-serif">Topics</h2>
        <ul className="learn-cluster-grid">
          {clusters.map((cluster) => {
            const count = articlesInCluster(cluster.slug).length + (articleBySlug.has(cluster.slug) ? 1 : 0);
            return (
              <li key={cluster.slug}>
                <Link to="/learn/$slug" params={{ slug: cluster.slug }} className="learn-cluster-card">
                  <span className="learn-cluster-card-title font-serif">{cluster.name}</span>
                  <span className="learn-article-card-summary">{cluster.description}</span>
                  <span className="learn-eyebrow">{count ? `${count} ${count === 1 ? "guide" : "guides"}` : "Coming soon"}</span>
                </Link>
              </li>
            );
          })}
        </ul>
      </section>
      {articles.length === 0 && <p className="text-sm text-muted-foreground">The first guides are on their way.</p>}
      <PlayCta />
    </LearnScreen>
  );
}
