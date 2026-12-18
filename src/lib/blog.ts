import { articles, authors, clusters, kanjiNotes, noindex, siteUrl } from "virtual:kanji-blog";
import type { ArticleMeta, Cluster } from "../../build/blog";

export type { ArticleMeta, Cluster, Segment, Quiz, QuizQuestion, Heading, Faq, Author } from "../../build/blog";
export { articles, authors, clusters, kanjiNotes, noindex, siteUrl };
export { loadArticleBody, loadKanjiNote } from "virtual:kanji-blog";

export const ENTITY_NAME = "Kanji Dash by Nipporia";

export const articleBySlug = new Map(articles.map((article) => [article.slug, article]));
export const clusterBySlug = new Map(clusters.map((cluster) => [cluster.slug, cluster]));
export const publishedKanji = new Set(kanjiNotes.map((note) => note.char));

export function authorOf(article: ArticleMeta) {
  return authors.find((author) => author.id === article.author) ?? authors[0];
}

/** Spokes of a cluster, oldest first, so the hub reads like a course outline. */
export function articlesInCluster(slug: string): ArticleMeta[] {
  return articles
    .filter((article) => article.cluster === slug && article.type === "article")
    .sort((a, b) => a.published.localeCompare(b.published) || a.title.localeCompare(b.title));
}

export function latestArticles(limit = 6): ArticleMeta[] {
  return [...articles]
    .filter((article) => article.type === "article")
    .sort((a, b) => b.published.localeCompare(a.published))
    .slice(0, limit);
}

/** Front-matter related articles first, then siblings in the same cluster. */
export function relatedArticles(article: ArticleMeta, limit = 3): ArticleMeta[] {
  const picked = new Map<string, ArticleMeta>();
  for (const slug of article.related) {
    const other = articleBySlug.get(slug);
    if (other && other.slug !== article.slug) picked.set(other.slug, other);
  }
  for (const other of articlesInCluster(article.cluster)) {
    if (picked.size >= limit) break;
    if (other.slug !== article.slug) picked.set(other.slug, other);
  }
  return [...picked.values()].slice(0, limit);
}

export function articlesTeaching(char: string): ArticleMeta[] {
  return articles.filter((article) => article.kanji.includes(char));
}

export function hubOf(article: ArticleMeta): { cluster: Cluster | undefined; hub: ArticleMeta | undefined } {
  return { cluster: clusterBySlug.get(article.cluster), hub: articleBySlug.get(article.cluster) };
}

export function formatDate(date: string): string {
  return new Date(`${date}T00:00:00Z`).toLocaleDateString("en", { year: "numeric", month: "long", day: "numeric", timeZone: "UTC" });
}

/** Absolute production URL for canonical links and schema. */
export function absoluteUrl(path: string): string {
  return `${siteUrl}${path === "/" ? "/" : path.split("/").map((part) => encodeURIComponent(part)).join("/")}`;
}
