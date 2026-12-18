import { resolve } from "node:path";
import type { Plugin, ViteDevServer } from "vite";
import {
  CONTENT_DIR, KANJI_NOTES_DIR, SITE_URL, BlogError, loadBlog, llmsTxt, sitemapXml, validateBlog, type BlogContent,
} from "./blog";

const MAIN_ID = "virtual:kanji-blog";
const ARTICLE_PREFIX = "virtual:kanji-blog/article/";
const KANJI_PREFIX = "virtual:kanji-blog/kanji/";

const hex = (char: string) => char.codePointAt(0)!.toString(16);

/**
 * Serves the /learn articles and kanji notes to the app as virtual modules, rendered from
 * Markdown at build time so no Markdown parser ships to the browser. Each article body is its
 * own lazily-loaded chunk; the metadata module is small. On build it also writes sitemap.xml
 * and llms.txt next to the other public files.
 */
export function kanjiBlog({ noindex = false }: { noindex?: boolean } = {}): Plugin {
  let base = "/";
  let cache: BlogContent | undefined;
  const content = () => {
    if (!cache) {
      cache = loadBlog({ base });
      const { errors } = validateBlog(cache);
      if (errors.length) throw new BlogError(`Blog content has errors:\n- ${errors.join("\n- ")}`);
    }
    return cache;
  };

  return {
    name: "kanji-dash:blog",
    enforce: "pre",
    configResolved(config) {
      base = config.base;
    },
    buildStart() {
      cache = undefined;
      this.addWatchFile(resolve(CONTENT_DIR, "clusters.yaml"));
      this.addWatchFile(resolve(CONTENT_DIR, "authors.yaml"));
    },
    resolveId(id) {
      if (id === MAIN_ID || id.startsWith(ARTICLE_PREFIX) || id.startsWith(KANJI_PREFIX)) return `\0${id}`;
      return undefined;
    },
    load(id) {
      if (!id.startsWith("\0virtual:kanji-blog")) return undefined;
      const blog = content();
      const raw = id.slice(1);
      if (raw === MAIN_ID) {
        const articles = blog.articles.map(({ segments: _segments, ...meta }) => meta);
        const loaders = blog.articles
          .map((article) => `  ${JSON.stringify(article.slug)}: () => import(${JSON.stringify(ARTICLE_PREFIX + article.slug)}),`)
          .join("\n");
        const kanjiLoaders = blog.kanjiNotes
          .map((note) => `  ${JSON.stringify(note.char)}: () => import(${JSON.stringify(KANJI_PREFIX + hex(note.char))}),`)
          .join("\n");
        return [
          `export const siteUrl = ${JSON.stringify(SITE_URL)};`,
          `export const noindex = ${JSON.stringify(noindex)};`,
          `export const clusters = ${JSON.stringify(blog.clusters)};`,
          `export const authors = ${JSON.stringify(blog.authors)};`,
          `export const articles = ${JSON.stringify(articles)};`,
          `export const kanjiNotes = ${JSON.stringify(blog.kanjiNotes.map(({ html: _html, ...meta }) => meta))};`,
          `const articleLoaders = {\n${loaders}\n};`,
          `const kanjiLoaders = {\n${kanjiLoaders}\n};`,
          "export async function loadArticleBody(slug) { const load = articleLoaders[slug]; return load ? (await load()).default : undefined; }",
          "export async function loadKanjiNote(char) { const load = kanjiLoaders[char]; return load ? (await load()).default : undefined; }",
        ].join("\n");
      }
      if (raw.startsWith(ARTICLE_PREFIX)) {
        const slug = raw.slice(ARTICLE_PREFIX.length);
        const article = blog.articles.find((entry) => entry.slug === slug);
        if (!article) throw new BlogError(`Unknown article ${slug}`);
        this.addWatchFile(resolve(CONTENT_DIR, "posts", `${slug}.md`));
        return `export default ${JSON.stringify({ segments: article.segments })};`;
      }
      if (raw.startsWith(KANJI_PREFIX)) {
        const char = String.fromCodePoint(parseInt(raw.slice(KANJI_PREFIX.length), 16));
        const note = blog.kanjiNotes.find((entry) => entry.char === char);
        if (!note) throw new BlogError(`Unknown kanji note ${char}`);
        this.addWatchFile(resolve(KANJI_NOTES_DIR, `${char}.md`));
        return `export default ${JSON.stringify({ html: note.html })};`;
      }
      return undefined;
    },
    configureServer(server: ViteDevServer) {
      server.watcher.add([CONTENT_DIR, KANJI_NOTES_DIR]);
      const reload = (file: string) => {
        if (!file.startsWith(CONTENT_DIR) && !file.startsWith(KANJI_NOTES_DIR)) return;
        cache = undefined;
        for (const environment of Object.values(server.environments)) {
          for (const module of [...environment.moduleGraph.idToModuleMap.values()]) {
            if (module.id?.startsWith("\0virtual:kanji-blog")) environment.moduleGraph.invalidateModule(module);
          }
        }
        server.ws.send({ type: "full-reload" });
      };
      server.watcher.on("change", reload);
      server.watcher.on("add", reload);
      server.watcher.on("unlink", reload);
    },
    generateBundle() {
      if (this.environment?.name !== "client") return;
      const blog = content();
      this.emitFile({ type: "asset", fileName: "sitemap.xml", source: sitemapXml(blog) });
      this.emitFile({ type: "asset", fileName: "llms.txt", source: llmsTxt(blog) });
    },
  };
}
