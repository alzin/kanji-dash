// Kanji Dash blog ("/learn") content pipeline.
//
// Articles are Markdown files in content/articles/posts/<slug>.md with YAML front matter.
// This module reads them, validates them, renders them to HTML segments, and produces the
// machine-readable index (content/articles/index.json), sitemap.xml and llms.txt.
// It runs in Node only: from the Vite plugin (build/blog-plugin.ts), from
// scripts/blog.ts (npm run blog:index / blog:check) and from tests/unit/blog.spec.ts.

import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { resolve } from "node:path";
import { Marked, type Tokens } from "marked";
import { parse as parseYaml } from "yaml";

export const SITE_URL = (process.env["VITE_SITE_URL"] ?? "https://kanji.nipporia.com").replace(/\/+$/, "");
export const ENTITY_NAME = "Kanji Dash by Nipporia";

const ROOT = resolve(import.meta.dirname, "..");
export const CONTENT_DIR = resolve(ROOT, "content/articles");
export const POSTS_DIR = resolve(CONTENT_DIR, "posts");
export const KANJI_NOTES_DIR = resolve(ROOT, "content/kanji");
export const INDEX_PATH = resolve(CONTENT_DIR, "index.json");
export const IMAGES_DIR = resolve(CONTENT_DIR, "images");
/** Where article images are served from, under the site base. */
export const IMAGES_PATH = "/learn/images/";
const IMAGE_FILE = /^[a-z0-9]+(?:-[a-z0-9]+)*\.(webp|png|jpe?g)$/;
/** Images bigger than this fail the build; above IMAGE_WARN_BYTES they only warn. */
export const IMAGE_MAX_BYTES = 1_000_000;
export const IMAGE_WARN_BYTES = 300_000;

/** App routes an article may link to besides other articles, clusters and kanji pages. */
export const APP_PATHS = new Set(["/", "/learn", "/run", "/collection", "/practice", "/camp", "/world", "/privacy", "/terms"]);

export type Cluster = {
  slug: string;
  name: string;
  title: string;
  description: string;
  order: number;
  priority: string;
  keywords: string[];
};

export type Author = { id: string; name: string; role: string; bio: string; url?: string };

export type Faq = { q: string; a: string };

/** A rendered body piece: Markdown HTML, or a block the page renders from game data. */
/** One JLPT-style multiple-choice question. `sentence` marks the tested word with [[…]]. */
export type QuizQuestion = {
  prompt: string;
  sentence?: string;
  choices: string[];
  /** 1-based index of the correct choice, as JLPT answer sheets number them. */
  answer: number;
  explanation: string;
};

export type Quiz = { title: string; instructions?: string; questions: QuizQuestion[] };

/** A rendered body piece: Markdown HTML, or an interactive block the page renders. */
export type Segment =
  | { kind: "html"; html: string }
  | { kind: "kanji-table"; level: string }
  | { kind: "kanji-list"; chars: string }
  | { kind: "kanji-card"; char: string }
  | { kind: "stroke-order"; char: string }
  | { kind: "play"; region: number }
  | { kind: "quiz"; quiz: Quiz };

export type Heading = { depth: 2 | 3; id: string; text: string };

/** An image from content/articles/images, with its pixel size so the page reserves its space. */
export type ArticleImage = {
  file: string;
  /** URL under the site base, for <img>. */
  src: string;
  /** App path without the base, for absolute URLs in og:image and schema. */
  path: string;
  alt: string;
  width: number;
  height: number;
};

export type ArticleMeta = {
  slug: string;
  url: string;
  title: string;
  description: string;
  cluster: string;
  type: "hub" | "article";
  question: string;
  keywords: string[];
  kanji: string[];
  play: number[];
  author: string;
  published: string;
  updated: string;
  related: string[];
  faq: Faq[];
  draft: boolean;
  /** Optional hero image: shown under the title and used for og:image and schema. */
  image?: ArticleImage;
  /** Every image file the article uses (hero and inline). */
  images: string[];
  /** H2 / H3 headings: the questions this article already answers. */
  headings: Heading[];
  /** Internal links found in the body (paths without the base). */
  links: string[];
  words: number;
  quizQuestions: number;
};

export type Article = ArticleMeta & { segments: Segment[] };

export type KanjiNoteMeta = { char: string; url: string; published: string; updated: string; words: number };
export type KanjiNote = KanjiNoteMeta & { html: string };

export type BlogContent = {
  clusters: Cluster[];
  authors: Author[];
  articles: Article[];
  kanjiNotes: KanjiNote[];
};

export class BlogError extends Error {}

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const DIRECTIVE = /^\{\{\s*([a-z-]+)\s*(.*?)\s*\}\}\s*$/;
const BLOCK_FENCE = /^```(quiz)\s*$/;
export const BLOCK_HELP = "Use {{kanji-table N5}}, {{kanji-list 日月火}}, {{kanji-card 水}}, {{stroke-order 水}}, {{play 2}} or a ```quiz block.";

function parseQuiz(source: string): Quiz {
  const data = parseYaml(source, { schema: "core" }) as Record<string, unknown> | null;
  if (!data || typeof data !== "object") throw new BlogError("A ```quiz block must be YAML with title and questions");
  const title = typeof data["title"] === "string" ? data["title"].trim() : "";
  const instructions = typeof data["instructions"] === "string" ? data["instructions"].trim() : "";
  const raw = data["questions"];
  if (!title || !Array.isArray(raw) || !raw.length) throw new BlogError("A ```quiz block needs a title and at least one question");
  const questions = raw.map((item, i) => {
    const q = item as Record<string, unknown>;
    const at = `quiz "${title}" question ${i + 1}`;
    const prompt = typeof q["prompt"] === "string" ? q["prompt"].trim() : "";
    const sentence = typeof q["sentence"] === "string" ? q["sentence"].trim() : "";
    const choices = Array.isArray(q["choices"]) ? q["choices"].map((c) => String(c).trim()) : [];
    const answer = Number(q["answer"]);
    const explanation = typeof q["explanation"] === "string" ? q["explanation"].trim() : "";
    if (!prompt) throw new BlogError(`${at}: needs a prompt`);
    if (choices.length < 2 || choices.length > 4 || choices.some((c) => !c)) throw new BlogError(`${at}: needs 2 to 4 choices`);
    if (new Set(choices).size !== choices.length) throw new BlogError(`${at}: choices must differ`);
    if (!Number.isInteger(answer) || answer < 1 || answer > choices.length) throw new BlogError(`${at}: answer must be the number (1 to ${choices.length}) of the correct choice`);
    if (!explanation) throw new BlogError(`${at}: needs an explanation`);
    if (sentence && !/\[\[[^\]]+\]\]/.test(sentence)) throw new BlogError(`${at}: mark the tested word in the sentence with [[…]]`);
    return { prompt, ...(sentence ? { sentence } : {}), choices, answer, explanation };
  });
  return { title, ...(instructions ? { instructions } : {}), questions };
}

function splitFrontMatter(source: string, file: string): { data: Record<string, unknown>; body: string } {
  const match = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/.exec(source);
  if (!match) throw new BlogError(`${file}: missing YAML front matter between --- lines`);
  let data: unknown;
  try {
    data = parseYaml(match[1]!, { schema: "core" });
  } catch (error) {
    throw new BlogError(`${file}: front matter is not valid YAML (put text containing ": " in quotes). ${(error as Error).message}`);
  }
  if (!data || typeof data !== "object" || Array.isArray(data)) throw new BlogError(`${file}: front matter must be a YAML mapping`);
  return { data: data as Record<string, unknown>, body: match[2] ?? "" };
}

function str(data: Record<string, unknown>, key: string, file: string, required = true): string {
  const value = data[key];
  if (value instanceof Date) return value.toISOString().slice(0, 10);
  if (value === undefined || value === null || value === "") {
    if (required) throw new BlogError(`${file}: "${key}" is required`);
    return "";
  }
  if (typeof value !== "string" && typeof value !== "number") throw new BlogError(`${file}: "${key}" must be text`);
  return String(value).trim();
}

function list(data: Record<string, unknown>, key: string, file: string): string[] {
  const value = data[key];
  if (value === undefined || value === null) return [];
  if (typeof value === "string") return [value];
  if (!Array.isArray(value)) throw new BlogError(`${file}: "${key}" must be a list`);
  return value.map((item) => String(item).trim()).filter(Boolean);
}

export function slugifyHeading(text: string): string {
  return text
    .toLowerCase()
    .replace(/<[^>]+>/g, "")
    .replace(/&[a-z0-9#]+;/g, "")
    .replace(/[^\p{L}\p{N}\s-]/gu, "")
    .trim()
    .replace(/\s+/g, "-")
    .replace(/-+/g, "-") || "section";
}

function plainText(html: string): string {
  return html.replace(/<[^>]+>/g, " ").replace(/&[a-z0-9#]+;/g, " ").replace(/\s+/g, " ").trim();
}

function countWords(text: string): number {
  const latin = text.replace(/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/gu, " ").split(/\s+/).filter(Boolean).length;
  const cjk = (text.match(/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/gu) ?? []).length;
  return latin + Math.ceil(cjk / 2);
}

function escapeAttr(value: string): string {
  return value.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

/** Pixel size of a PNG, JPEG or WebP file, read from its header. */
export function imageSize(buffer: Buffer): { width: number; height: number } | undefined {
  if (buffer.length > 24 && buffer.readUInt32BE(0) === 0x89504e47) return { width: buffer.readUInt32BE(16), height: buffer.readUInt32BE(20) };
  if (buffer.length > 30 && buffer.toString("ascii", 0, 4) === "RIFF" && buffer.toString("ascii", 8, 12) === "WEBP") {
    const chunk = buffer.toString("ascii", 12, 16);
    if (chunk === "VP8X") return { width: 1 + buffer.readUIntLE(24, 3), height: 1 + buffer.readUIntLE(27, 3) };
    if (chunk === "VP8 ") return { width: buffer.readUInt16LE(26) & 0x3fff, height: buffer.readUInt16LE(28) & 0x3fff };
    if (chunk === "VP8L") {
      const bits = buffer.readUInt32LE(21);
      return { width: (bits & 0x3fff) + 1, height: ((bits >> 14) & 0x3fff) + 1 };
    }
    return undefined;
  }
  if (buffer.length > 4 && buffer[0] === 0xff && buffer[1] === 0xd8) {
    let at = 2;
    while (at + 9 < buffer.length) {
      if (buffer[at] !== 0xff) return undefined;
      const marker = buffer[at + 1]!;
      const length = buffer.readUInt16BE(at + 2);
      if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
        return { width: buffer.readUInt16BE(at + 7), height: buffer.readUInt16BE(at + 5) };
      }
      at += 2 + length;
    }
  }
  return undefined;
}

/** Look up an image in content/articles/images. Problems are thrown as BlogError. */
export function articleImage(file: string, alt: string, base = "/", where = "image"): ArticleImage {
  const name = file.replace(/^(\.\/)?(images\/)?/, "");
  if (!IMAGE_FILE.test(name)) throw new BlogError(`${where} "${file}": use a lowercase-hyphen file name ending in .webp, .png or .jpg, saved in content/articles/images/`);
  if (!alt.trim()) throw new BlogError(`${where} "${name}": needs alt text that says what the picture shows`);
  const path = resolve(IMAGES_DIR, name);
  if (!existsSync(path)) throw new BlogError(`${where} "${name}" is not in content/articles/images/`);
  const bytes = statSync(path).size;
  if (bytes > IMAGE_MAX_BYTES) throw new BlogError(`${where} "${name}" is ${Math.round(bytes / 1000)} KB; compress it under ${IMAGE_MAX_BYTES / 1000} KB (WebP works best)`);
  const size = imageSize(readFileSync(path));
  if (!size || !size.width || !size.height) throw new BlogError(`${where} "${name}": could not read its size; save it again as WebP, PNG or JPEG`);
  return { file: name, src: `${base.replace(/\/$/, "")}${IMAGES_PATH}${name}`, path: `${IMAGES_PATH}${name}`, alt: alt.trim(), ...size };
}

/** Normalize an internal href to a decoded path without query or hash, e.g. "/kanji/水". */
export function internalPath(href: string): string | undefined {
  if (!href.startsWith("/") || href.startsWith("//")) return undefined;
  const path = href.split(/[?#]/)[0] ?? "/";
  try {
    return decodeURIComponent(path).replace(/\/+$/, "") || "/";
  } catch {
    return path;
  }
}

/**
 * Render Markdown to segments. Internal links ("/learn/…", "/kanji/水", "/run?gate=2") get the
 * site base prefixed and keep the unprefixed href in data-href, so the page can route them client-side.
 */
export function renderMarkdown(body: string, base = "/") {
  const headings: Heading[] = [];
  const links = new Set<string>();
  const used = new Map<string, number>();
  const images = new Set<string>();
  const prefix = base.replace(/\/$/, "");
  const img = (href: string, alt: string) => {
    const image = articleImage(href, alt, base);
    images.add(image.file);
    return `<img src="${escapeAttr(image.src)}" alt="${escapeAttr(image.alt)}" width="${image.width}" height="${image.height}" loading="lazy" decoding="async">`;
  };

  const marked = new Marked({
    gfm: true,
    renderer: {
      heading(this: { parser: { parseInline: (tokens: Tokens.Heading["tokens"]) => string } }, { tokens, depth }: Tokens.Heading) {
        const inner = this.parser.parseInline(tokens);
        const text = plainText(inner);
        let id = slugifyHeading(text);
        const seen = used.get(id) ?? 0;
        used.set(id, seen + 1);
        if (seen) id = `${id}-${seen + 1}`;
        if (depth === 2 || depth === 3) headings.push({ depth, id, text });
        const level = Math.min(Math.max(depth, 2), 6);
        return `<h${level} id="${escapeAttr(id)}">${inner}</h${level}>\n`;
      },
      link(this: { parser: { parseInline: (tokens: Tokens.Link["tokens"]) => string } }, { href, title, tokens }: Tokens.Link) {
        const inner = this.parser.parseInline(tokens);
        const titleAttr = title ? ` title="${escapeAttr(title)}"` : "";
        const path = internalPath(href);
        if (path !== undefined) {
          links.add(path);
          return `<a href="${escapeAttr(prefix + href)}" data-href="${escapeAttr(href)}"${titleAttr}>${inner}</a>`;
        }
        if (href.startsWith("#") || href.startsWith("mailto:")) return `<a href="${escapeAttr(href)}"${titleAttr}>${inner}</a>`;
        return `<a href="${escapeAttr(href)}" rel="noopener noreferrer" target="_blank"${titleAttr}>${inner}</a>`;
      },
      table(this: unknown, token: Tokens.Table) {
        // Wrap tables so they scroll sideways on phones instead of widening the page.
        const head = token.header.map((cell) => `<th${cell.align ? ` style="text-align:${cell.align}"` : ""}>${(this as { parser: { parseInline: (t: unknown) => string } }).parser.parseInline(cell.tokens)}</th>`).join("");
        const rows = token.rows.map((row) => `<tr>${row.map((cell) => `<td${cell.align ? ` style="text-align:${cell.align}"` : ""}>${(this as { parser: { parseInline: (t: unknown) => string } }).parser.parseInline(cell.tokens)}</td>`).join("")}</tr>`).join("");
        return `<div class="article-table"><table><thead><tr>${head}</tr></thead><tbody>${rows}</tbody></table></div>\n`;
      },
      image({ href, text }: Tokens.Image) {
        return `<span class="article-image">${img(href, text)}</span>`;
      },
      paragraph(this: { parser: { parseInline: (tokens: Tokens.Paragraph["tokens"]) => string } }, { tokens }: Tokens.Paragraph) {
        // A paragraph that is only an image becomes a figure; its "title" becomes the caption.
        const only = tokens.filter((token) => !(token.type === "text" && !token.raw.trim()));
        if (only.length === 1 && only[0]!.type === "image") {
          const image = only[0] as Tokens.Image;
          const caption = image.title ? `<figcaption>${escapeAttr(image.title)}</figcaption>` : "";
          return `<figure class="article-figure">${img(image.href, image.text)}${caption}</figure>\n`;
        }
        return `<p>${this.parser.parseInline(tokens)}</p>\n`;
      },
      html({ text }: Tokens.HTML | Tokens.Tag) {
        // Raw HTML is not allowed in articles: escape it so content stays safe to inject.
        return escapeAttr(text);
      },
    },
  });

  const segments: Segment[] = [];
  let buffer: string[] = [];
  let fenced = false;
  const flush = () => {
    const source = buffer.join("\n");
    buffer = [];
    if (!source.trim()) return;
    segments.push({ kind: "html", html: marked.parse(source, { async: false }) });
  };
  const directives: { kind: string; arg: string }[] = [];
  const lines = body.split(/\r?\n/);
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]!;
    const block = fenced ? null : BLOCK_FENCE.exec(line);
    if (block) {
      const end = lines.findIndex((next, j) => j > i && /^```\s*$/.test(next));
      if (end < 0) throw new BlogError("A ```quiz block is not closed with ```");
      flush();
      segments.push({ kind: "quiz", quiz: parseQuiz(lines.slice(i + 1, end).join("\n")) });
      directives.push({ kind: "quiz", arg: "" });
      i = end;
      continue;
    }
    if (/^\s*(```|~~~)/.test(line)) fenced = !fenced;
    const directive = fenced ? null : DIRECTIVE.exec(line);
    if (!directive) {
      buffer.push(line);
      continue;
    }
    flush();
    const [, kind = "", arg = ""] = directive;
    const char = arg.replace(/\s+/g, "");
    directives.push({ kind, arg });
    if (kind === "kanji-table") segments.push({ kind, level: arg.toUpperCase() });
    else if (kind === "kanji-list") segments.push({ kind, chars: char });
    else if (kind === "kanji-card" || kind === "stroke-order") {
      if ([...char].length !== 1) throw new BlogError(`{{${kind}}} takes one kanji, e.g. {{${kind} 水}}`);
      segments.push({ kind, char });
    } else if (kind === "play") segments.push({ kind, region: Number(arg) });
    else throw new BlogError(`Unknown block {{${kind}}}. ${BLOCK_HELP}`);
  }
  flush();

  const text = segments.map((segment) => (segment.kind === "html" ? plainText(segment.html) : segment.kind === "quiz" ? segment.quiz.questions.map((q) => `${q.prompt} ${q.explanation}`).join(" ") : "")).join(" ");
  return { segments, headings, links: [...links].sort(), images: [...images].sort(), words: countWords(text), directives };
}

function readYaml<T>(file: string): T {
  try {
    return parseYaml(readFileSync(file, "utf8"), { schema: "core" }) as T;
  } catch (error) {
    throw new BlogError(`${file.replace(/^.*[\\/]content[\\/]/, "content/")}: ${(error as Error).message}`);
  }
}

export function loadClusters(): Cluster[] {
  const raw = readYaml<{ clusters?: Partial<Cluster>[] }>(resolve(CONTENT_DIR, "clusters.yaml"));
  const clusters = (raw.clusters ?? []).map((cluster, i) => {
    if (!cluster.slug || !SLUG.test(cluster.slug)) throw new BlogError(`clusters.yaml: cluster ${i + 1} needs a lowercase-hyphen slug`);
    if (!cluster.name || !cluster.title || !cluster.description) throw new BlogError(`clusters.yaml: ${cluster.slug} needs name, title and description`);
    return {
      slug: cluster.slug,
      name: cluster.name,
      title: cluster.title,
      description: cluster.description.trim(),
      order: cluster.order ?? i + 1,
      priority: cluster.priority ?? "",
      keywords: cluster.keywords ?? [],
    };
  });
  return clusters.sort((a, b) => a.order - b.order);
}

export function loadAuthors(): Author[] {
  const raw = readYaml<{ authors?: Author[] }>(resolve(CONTENT_DIR, "authors.yaml"));
  return (raw.authors ?? []).map((author) => ({ ...author, bio: author.bio.trim() }));
}

export function parseArticle(file: string, source: string, base = "/"): Article {
  const name = file.replace(/^.*[\\/]/, "");
  const slug = name.replace(/\.md$/, "");
  if (!SLUG.test(slug)) throw new BlogError(`${name}: file name must be a lowercase-hyphen slug, e.g. best-way-to-memorize-kanji.md`);
  const { data, body } = splitFrontMatter(source, name);
  const type = str(data, "type", name, false) || "article";
  if (type !== "hub" && type !== "article") throw new BlogError(`${name}: "type" must be hub or article`);
  const published = str(data, "published", name);
  const updated = str(data, "updated", name, false) || published;
  for (const [key, value] of [["published", published], ["updated", updated]] as const) {
    if (!DATE.test(value)) throw new BlogError(`${name}: "${key}" must be a YYYY-MM-DD date`);
  }
  const faqRaw = data["faq"];
  const faq: Faq[] = Array.isArray(faqRaw)
    ? faqRaw.map((item, i) => {
        const entry = item as Record<string, unknown>;
        const q = typeof entry["q"] === "string" ? entry["q"].trim() : "";
        const a = typeof entry["a"] === "string" ? entry["a"].trim() : "";
        if (!q || !a) throw new BlogError(`${name}: faq item ${i + 1} needs q and a`);
        return { q, a };
      })
    : [];
  const play = list(data, "play", name).map(Number);
  if (play.some((n) => !Number.isInteger(n))) throw new BlogError(`${name}: "play" must be region numbers`);
  let rendered: ReturnType<typeof renderMarkdown>;
  try {
    rendered = renderMarkdown(body, base);
  } catch (error) {
    throw error instanceof BlogError ? new BlogError(`${name}: ${error.message}`) : error;
  }
  const imageFile = str(data, "image", name, false);
  const image = imageFile ? articleImage(imageFile, str(data, "image_alt", name, false), base, `${name}: image`) : undefined;
  if (!imageFile && data["image_alt"]) throw new BlogError(`${name}: "image_alt" is set but "image" is not`);
  for (const segment of rendered.segments) if (segment.kind === "play" && !play.includes(segment.region)) play.push(segment.region);
  const quizQuestions = rendered.segments.reduce((sum, segment) => sum + (segment.kind === "quiz" ? segment.quiz.questions.length : 0), 0);
  return {
    slug,
    url: `/learn/${slug}`,
    title: str(data, "title", name),
    description: str(data, "description", name),
    cluster: str(data, "cluster", name),
    type,
    question: str(data, "question", name),
    keywords: list(data, "keywords", name),
    kanji: list(data, "kanji", name).flatMap((value) => [...value.replace(/\s+/g, "")]),
    play,
    author: str(data, "author", name, false) || "kanji-dash",
    published,
    updated,
    related: list(data, "related", name),
    faq,
    draft: data["draft"] === true,
    ...(image ? { image } : {}),
    images: [...new Set([...(image ? [image.file] : []), ...rendered.images])].sort(),
    headings: rendered.headings,
    links: rendered.links,
    words: rendered.words,
    quizQuestions,
    segments: rendered.segments,
  };
}

export function loadArticles(base = "/"): Article[] {
  if (!existsSync(POSTS_DIR)) return [];
  return readdirSync(POSTS_DIR)
    .filter((file) => file.endsWith(".md"))
    .sort()
    .map((file) => parseArticle(file, readFileSync(resolve(POSTS_DIR, file), "utf8"), base));
}

export function loadKanjiNotes(base = "/"): KanjiNote[] {
  if (!existsSync(KANJI_NOTES_DIR)) return [];
  return readdirSync(KANJI_NOTES_DIR)
    .filter((file) => file.endsWith(".md") && file !== "README.md")
    .sort()
    .map((file) => {
      const char = file.replace(/\.md$/, "").normalize("NFC");
      if ([...char].length !== 1) throw new BlogError(`content/kanji/${file}: name the file after one kanji, e.g. 水.md`);
      const { data, body } = splitFrontMatter(readFileSync(resolve(KANJI_NOTES_DIR, file), "utf8"), file);
      const published = str(data, "published", file);
      const updated = str(data, "updated", file, false) || published;
      const rendered = renderMarkdown(body, base);
      const html = rendered.segments.map((segment) => (segment.kind === "html" ? segment.html : "")).join("");
      return { char, url: `/kanji/${char}`, published, updated, html, words: rendered.words };
    });
}

/** Read every content file. Drafts are dropped unless includeDrafts is set. */
export function loadBlog({ base = "/", includeDrafts = false }: { base?: string; includeDrafts?: boolean } = {}): BlogContent {
  const articles = loadArticles(base).filter((article) => includeDrafts || !article.draft);
  return { clusters: loadClusters(), authors: loadAuthors(), articles, kanjiNotes: loadKanjiNotes(base) };
}

/** Every page the blog adds, as app paths (no base): used for prerendering and the sitemap. */
export function blogPaths(content: BlogContent): string[] {
  const paths = new Set(["/learn"]);
  for (const cluster of content.clusters) paths.add(`/learn/${cluster.slug}`);
  for (const article of content.articles) paths.add(article.url);
  for (const note of content.kanjiNotes) paths.add(note.url);
  return [...paths];
}

export type KnownKanji = { chars: Set<string>; regions: Set<number>; levels: Set<string> };

/**
 * Check the content against the plan's rules. Errors break the build; warnings are reported by
 * `npm run blog:check` so the writing task can fix them before opening its pull request.
 */
export function validateBlog(content: BlogContent, known?: KnownKanji): { errors: string[]; warnings: string[] } {
  const errors: string[] = [];
  const warnings: string[] = [];
  const clusters = new Map(content.clusters.map((cluster) => [cluster.slug, cluster]));
  const articles = new Map(content.articles.map((article) => [article.slug, article]));
  const authors = new Set(content.authors.map((author) => author.id));

  for (const article of content.articles) {
    const at = `posts/${article.slug}.md`;
    const cluster = clusters.get(article.cluster);
    if (!cluster) errors.push(`${at}: cluster "${article.cluster}" is not in clusters.yaml`);
    if (article.type === "hub" && article.slug !== article.cluster) errors.push(`${at}: a hub's file name must equal its cluster slug (${article.cluster}.md)`);
    if (article.type === "article" && clusters.has(article.slug)) errors.push(`${at}: "${article.slug}" is a cluster slug; set type: hub`);
    if (!authors.has(article.author)) errors.push(`${at}: author "${article.author}" is not in authors.yaml`);
    if (article.updated < article.published) errors.push(`${at}: "updated" is before "published"`);
    if (article.title.length > 70) warnings.push(`${at}: title is ${article.title.length} characters; keep it under 70 for search results`);
    if (article.description.length > 160) warnings.push(`${at}: description is ${article.description.length} characters; keep it under 160`);
    if (article.description.length < 70) warnings.push(`${at}: description is short (${article.description.length} characters); aim for 120 to 160`);
    if (article.image && article.image.width < 1200) warnings.push(`${at}: hero image is ${article.image.width}px wide; use at least 1200px so search and social previews show it large`);
    for (const file of article.images) {
      const bytes = statSync(resolve(IMAGES_DIR, file)).size;
      if (bytes > IMAGE_WARN_BYTES) warnings.push(`${at}: image ${file} is ${Math.round(bytes / 1000)} KB; aim for under ${IMAGE_WARN_BYTES / 1000} KB`);
    }
    if (!article.headings.some((heading) => heading.depth === 2)) warnings.push(`${at}: no ## headings; each section should be a question learners ask`);
    for (const slug of article.related) {
      if (!articles.has(slug) && !clusters.has(slug)) errors.push(`${at}: related "${slug}" does not exist`);
    }
    for (const path of article.links) {
      const problem = checkInternalPath(path, content, known);
      if (problem) errors.push(`${at}: link ${path} ${problem}`);
    }
    if (known) {
      for (const segment of article.segments) {
        if ((segment.kind === "kanji-card" || segment.kind === "stroke-order") && !known.chars.has(segment.char)) errors.push(`${at}: {{${segment.kind} ${segment.char}}} is not in the game data`);
        if (segment.kind === "kanji-list") for (const char of segment.chars) if (!known.chars.has(char)) errors.push(`${at}: {{kanji-list}} kanji ${char} is not in the game data`);
        if (segment.kind === "kanji-table" && !known.levels.has(segment.level)) errors.push(`${at}: {{kanji-table ${segment.level}}} must name N5, N4, N3 or N2`);
      }
      for (const char of article.kanji) if (!known.chars.has(char)) errors.push(`${at}: kanji ${char} is not in the game data`);
      for (const region of article.play) if (!known.regions.has(region)) errors.push(`${at}: play region ${region} does not exist`);
    }
    // Internal-linking rules from the content plan.
    if (article.type === "article") {
      const hubPath = `/learn/${article.cluster}`;
      if (!article.links.includes(hubPath)) warnings.push(`${at}: add a link up to its hub ${hubPath} in the first 150 words`);
      const siblings = article.links.filter((path) => {
        const other = articles.get(path.replace(/^\/learn\//, ""));
        return other && other.slug !== article.slug && other.cluster === article.cluster && other.type === "article";
      });
      const siblingCount = content.articles.filter((other) => other.cluster === article.cluster && other.type === "article" && other.slug !== article.slug).length;
      if (siblingCount >= 2 && siblings.length < 2) warnings.push(`${at}: link to 2 or 3 sibling articles in the ${article.cluster} cluster (found ${siblings.length})`);
      const missingKanji = article.kanji.filter((char) => !article.links.includes(`/kanji/${char}`));
      const published = new Set(content.kanjiNotes.map((note) => note.char));
      const linkable = missingKanji.filter((char) => published.has(char));
      if (linkable.length) warnings.push(`${at}: link the kanji pages of ${linkable.join(" ")}`);
    }
    if (!article.play.length && !article.links.some((path) => path === "/run" || path === "/")) {
      warnings.push(`${at}: add a "play these kanji" block ({{play N}} or play: in front matter) or a link to the game`);
    }
  }

  for (const cluster of content.clusters) {
    const members = content.articles.filter((article) => article.cluster === cluster.slug && article.type === "article");
    const hub = articles.get(cluster.slug);
    if (hub) {
      const unlinked = members.filter((article) => !hub.links.includes(article.url));
      if (unlinked.length) warnings.push(`posts/${hub.slug}.md: the hub should link down to ${unlinked.map((a) => a.slug).join(", ")} in its text`);
    }
  }
  return { errors, warnings };
}

function checkInternalPath(path: string, content: BlogContent, known?: KnownKanji): string | undefined {
  if (APP_PATHS.has(path)) return undefined;
  const learn = /^\/learn\/([^/]+)$/.exec(path);
  if (learn) {
    const slug = learn[1]!;
    return content.articles.some((a) => a.slug === slug) || content.clusters.some((c) => c.slug === slug) ? undefined : "points to an article that does not exist";
  }
  const kanji = /^\/kanji\/(.+)$/.exec(path);
  if (kanji) {
    if (known && !known.chars.has(kanji[1]!)) return "points to a kanji that is not in the game data";
    return undefined;
  }
  return "is not a known page";
}

/** The machine-readable list of everything published, for scheduled writing tasks. */
export function buildIndex(content: BlogContent) {
  const clusters = content.clusters.map((cluster) => ({
    slug: cluster.slug,
    url: `/learn/${cluster.slug}`,
    name: cluster.name,
    priority: cluster.priority,
    hubWritten: content.articles.some((article) => article.slug === cluster.slug),
    articles: content.articles.filter((article) => article.cluster === cluster.slug && article.type === "article").map((article) => article.slug),
  }));
  const articles = [...content.articles]
    .sort((a, b) => a.published.localeCompare(b.published) || a.slug.localeCompare(b.slug))
    .map((article) => ({
      slug: article.slug,
      url: article.url,
      title: article.title,
      summary: article.description,
      cluster: article.cluster,
      type: article.type,
      question: article.question,
      keywords: article.keywords,
      kanji: article.kanji,
      play: article.play,
      author: article.author,
      published: article.published,
      updated: article.updated,
      draft: article.draft,
      ...(article.image ? { image: article.image.file } : {}),
      words: article.words,
      quizQuestions: article.quizQuestions,
      answers: article.headings.filter((heading) => heading.depth === 2).map((heading) => heading.text),
      faq: article.faq.map((item) => item.q),
      linksTo: article.links,
    }));
  const linkedFrom: Record<string, string[]> = {};
  for (const article of content.articles) {
    for (const path of article.links) (linkedFrom[path] ??= []).push(article.url);
  }
  const kanjiPages = content.kanjiNotes.map((note) => ({ char: note.char, url: note.url, published: note.published, updated: note.updated }));
  return {
    note: "Generated by `npm run blog:index` from content/articles. Do not edit by hand. Read it before writing so you do not repeat a published question, and link to related pages.",
    site: SITE_URL,
    counts: { clusters: clusters.length, articles: articles.length, kanjiPages: kanjiPages.length },
    clusters,
    articles,
    kanjiPages,
    linkedFrom,
  };
}

export function indexJson(content: BlogContent): string {
  return `${JSON.stringify(buildIndex(content), null, 2)}\n`;
}

function encodePath(path: string): string {
  return path.split("/").map((part) => encodeURIComponent(part)).join("/");
}

export function absoluteUrl(path: string, site = SITE_URL): string {
  return `${site}${path === "/" ? "/" : encodePath(path)}`;
}

export function sitemapXml(content: BlogContent, site = SITE_URL): string {
  const entries: { path: string; lastmod?: string }[] = [{ path: "/" }, { path: "/privacy" }, { path: "/terms" }];
  const newest = (dates: string[]) => dates.sort().at(-1);
  const learnLastmod = newest(content.articles.map((a) => a.updated));
  entries.push(learnLastmod ? { path: "/learn", lastmod: learnLastmod } : { path: "/learn" });
  for (const cluster of content.clusters) {
    const dates = content.articles.filter((a) => a.cluster === cluster.slug).map((a) => a.updated);
    // A cluster with no articles yet is a thin page: keep it out of the sitemap until it has some.
    if (!dates.length) continue;
    entries.push({ path: `/learn/${cluster.slug}`, lastmod: newest(dates)! });
  }
  for (const article of content.articles) {
    if (article.slug === article.cluster) continue;
    entries.push({ path: article.url, lastmod: article.updated });
  }
  for (const note of content.kanjiNotes) entries.push({ path: note.url, lastmod: note.updated });
  const urls = entries
    .map((entry) => `  <url><loc>${absoluteUrl(entry.path, site)}</loc>${entry.lastmod ? `<lastmod>${entry.lastmod}</lastmod>` : ""}</url>`)
    .join("\n");
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls}\n</urlset>\n`;
}

export function llmsTxt(content: BlogContent, site = SITE_URL): string {
  const lines = [
    `# ${ENTITY_NAME}`,
    "",
    "> Kanji Dash is a free browser game for learning the kanji of JLPT N5, N4, N3 and N2: 981 kanji with readings, vocabulary, original mnemonics, stroke order and spaced repetition.",
    "",
    `- [Play Kanji Dash](${absoluteUrl("/", site)}): the game, free, no sign-up needed`,
    `- [Kanji Dash guides](${absoluteUrl("/learn", site)}): articles on learning kanji and passing the JLPT`,
    "",
  ];
  for (const cluster of content.clusters) {
    const members = content.articles.filter((article) => article.cluster === cluster.slug);
    if (!members.length) continue;
    lines.push(`## ${cluster.name}`, "");
    for (const article of members.sort((a, b) => (a.type === "hub" ? -1 : b.type === "hub" ? 1 : a.published.localeCompare(b.published)))) {
      lines.push(`- [${article.title}](${absoluteUrl(article.url, site)}): ${article.description}`);
    }
    lines.push("");
  }
  return `${lines.join("\n").trimEnd()}\n`;
}
