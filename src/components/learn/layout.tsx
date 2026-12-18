import { Link } from "@tanstack/react-router";
import type { ReactNode } from "react";
import { GameScreen } from "@/components/GameScreen";
import { SiteFooter } from "@/components/SiteFooter";
import { clusterBySlug, formatDate, type ArticleMeta, type Author, type Heading } from "@/lib/blog";

export type Crumb = { name: string; to?: string };

export function LearnScreen({ children }: { children: ReactNode }) {
  return (
    <GameScreen hud="minimal" className="learn-screen">
      <div className="learn-page">{children}</div>
      <SiteFooter />
    </GameScreen>
  );
}

/** Visible breadcrumbs; the matching BreadcrumbList schema is added in each route's head. */
export function Breadcrumbs({ items }: { items: Crumb[] }) {
  return (
    <nav aria-label="Breadcrumb" className="learn-breadcrumbs">
      <ol>
        <li><Link to="/">Kanji Dash</Link></li>
        {items.map((item) => (
          <li key={item.name}>
            {item.to ? <Link to={item.to as "/"}>{item.name}</Link> : <span aria-current="page">{item.name}</span>}
          </li>
        ))}
      </ol>
    </nav>
  );
}

export function TableOfContents({ headings }: { headings: Heading[] }) {
  const sections = headings.filter((heading) => heading.depth === 2);
  if (sections.length < 3) return null;
  return (
    <nav aria-label="On this page" className="learn-toc">
      <p className="learn-eyebrow">On this page</p>
      <ol>
        {sections.map((heading) => (
          <li key={heading.id}><a href={`#${heading.id}`}>{heading.text}</a></li>
        ))}
      </ol>
    </nav>
  );
}

export function AuthorBox({ author, article }: { author: Author | undefined; article: ArticleMeta }) {
  if (!author) return null;
  return (
    <aside className="learn-author" aria-label="About the author">
      <div aria-hidden="true" className="learn-author-mark font-serif">{author.name.slice(0, 1)}</div>
      <div>
        <p className="font-bold">{author.url ? <a href={author.url}>{author.name}</a> : author.name}</p>
        <p className="text-xs text-muted-foreground">{author.role}</p>
        <p className="mt-2 text-sm text-muted-foreground">{author.bio}</p>
        <p className="mt-2 text-xs text-muted-foreground">
          Published {formatDate(article.published)}
          {article.updated !== article.published && <> · Updated {formatDate(article.updated)}</>}
        </p>
      </div>
    </aside>
  );
}

export function ArticleCard({ article, showCluster = false }: { article: ArticleMeta; showCluster?: boolean }) {
  const cluster = clusterBySlug.get(article.cluster);
  return (
    <li className="learn-article-card">
      <Link to="/learn/$slug" params={{ slug: article.slug }}>
        {showCluster && cluster && <span className="learn-eyebrow">{cluster.name}</span>}
        <span className="learn-article-card-title font-serif">{article.title}</span>
        <span className="learn-article-card-summary">{article.description}</span>
      </Link>
    </li>
  );
}

export function ArticleList({ articles, showCluster = false }: { articles: ArticleMeta[]; showCluster?: boolean }) {
  if (!articles.length) return null;
  return (
    <ul className="learn-article-list">
      {articles.map((article) => <ArticleCard key={article.slug} article={article} showCluster={showCluster} />)}
    </ul>
  );
}

export function FaqSection({ faq }: { faq: { q: string; a: string }[] }) {
  if (!faq.length) return null;
  return (
    <section className="learn-faq" aria-labelledby="faq">
      <h2 id="faq" className="font-serif">Frequently asked questions</h2>
      {faq.map((item) => (
        <details key={item.q} open>
          <summary>{item.q}</summary>
          <p>{item.a}</p>
        </details>
      ))}
    </section>
  );
}

export function PlayCta() {
  return (
    <aside className="learn-cta">
      <p className="font-serif text-xl font-bold">Learn these kanji by playing</p>
      <p className="text-sm text-muted-foreground">Kanji Dash is a free game for JLPT N5 to N2 kanji: short daily runs, spaced repetition and stroke practice. No sign-up needed.</p>
      <Link to="/" className="learn-button">Play Kanji Dash</Link>
    </aside>
  );
}
