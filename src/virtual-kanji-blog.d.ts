declare module "virtual:kanji-blog" {
  import type { ArticleMeta, Author, Cluster, KanjiNoteMeta, Segment } from "../build/blog";

  export const siteUrl: string;
  /** True on the GitHub Pages test site, which must stay out of search results. */
  export const noindex: boolean;
  export const clusters: Cluster[];
  export const authors: Author[];
  export const articles: ArticleMeta[];
  export const kanjiNotes: KanjiNoteMeta[];
  export function loadArticleBody(slug: string): Promise<{ segments: Segment[] } | undefined>;
  export function loadKanjiNote(char: string): Promise<{ html: string } | undefined>;
}
