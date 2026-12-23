import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { expect, test } from "@playwright/test";
import { BlogError, IMAGES_DIR, INDEX_PATH, imageSize, indexJson, llmsTxt, loadBlog, parseArticle, renderMarkdown, sitemapXml, validateBlog } from "../../build/blog.ts";
import { LEVELS, REGIONS, allKanji } from "../../src/data/index.ts";

const known = { chars: new Set(allKanji.map((k) => k.c)), regions: new Set(REGIONS.map((r) => r.id)), levels: new Set<string>(LEVELS) };

test("published articles have no content errors and the index is current", () => {
  const content = loadBlog({ includeDrafts: true });
  const { errors } = validateBlog(content, known);
  expect(errors).toEqual([]);
  const published = { ...content, articles: content.articles.filter((article) => !article.draft) };
  expect(readFileSync(INDEX_PATH, "utf8"), "run npm run blog:index").toBe(indexJson(published));
});

test("Markdown renders headings, internal links under the base path, and escapes raw HTML", () => {
  const { segments, headings, links } = renderMarkdown(
    "## What is 水?\n\nSee [the list](/learn/jlpt-n5-kanji) and [水](/kanji/水).\n\n<script>alert(1)</script>",
    "/kanji-dash/",
  );
  expect(headings).toEqual([{ depth: 2, id: "what-is-水", text: "What is 水?" }]);
  expect(links).toEqual(["/kanji/水", "/learn/jlpt-n5-kanji"]);
  const html = segments.map((s) => (s.kind === "html" ? s.html : "")).join("");
  expect(html).toContain('href="/kanji-dash/learn/jlpt-n5-kanji" data-href="/learn/jlpt-n5-kanji"');
  expect(html).not.toContain("<script>");
});

test("blocks and quizzes become typed segments", () => {
  const body = [
    "Intro",
    "{{kanji-card 水}}",
    "{{play 2}}",
    "```quiz",
    "title: Check",
    "questions:",
    "  - prompt: How is it read?",
    "    sentence: \"[[水]]を のみます。\"",
    "    choices: [みず, みつ, すい, もく]",
    "    answer: 1",
    "    explanation: 水 alone is みず.",
    "```",
    "Outro",
  ].join("\n");
  const kinds = renderMarkdown(body).segments.map((s) => s.kind);
  expect(kinds).toEqual(["html", "kanji-card", "play", "quiz", "html"]);
});

test("a quiz with a wrong answer number is refused", () => {
  const body = "```quiz\ntitle: Bad\nquestions:\n  - prompt: Pick\n    choices: [a, b]\n    answer: 3\n    explanation: x\n```";
  expect(() => renderMarkdown(body)).toThrow(BlogError);
});

test("validation reports missing hubs links, unknown kanji and broken links", () => {
  const article = parseArticle("sample-article.md", [
    "---",
    "title: A sample article about learning kanji quickly",
    "description: A sample description that is long enough to pass the length check for search result snippets.",
    "cluster: how-to-learn-kanji",
    "question: How?",
    "kanji: 水",
    "published: 2026-12-18",
    "---",
    "## Why?",
    "Read [this](/learn/does-not-exist).",
    "{{kanji-card 𠀋}}",
  ].join("\n"));
  const content = { ...loadBlog(), articles: [article] };
  const { errors, warnings } = validateBlog(content, known);
  expect(errors.join("\n")).toContain("/learn/does-not-exist");
  expect(errors.join("\n")).toContain("𠀋");
  expect(warnings.join("\n")).toContain("link up to its hub /learn/how-to-learn-kanji");
});

test("sitemap and llms.txt list published pages on the production host", () => {
  const content = loadBlog();
  const sitemap = sitemapXml(content, "https://example.com");
  expect(sitemap).toContain("<loc>https://example.com/learn/jlpt-n5-kanji</loc>");
  expect(sitemap).not.toContain("/learn/start-japanese<");
  expect(llmsTxt(content, "https://example.com")).toContain("(https://example.com/learn/jlpt-n5-kanji)");
});

test("images: a hero from front matter and inline figures get their size, and bad ones are refused", () => {
  const dir = IMAGES_DIR;
  const png = Buffer.alloc(33);
  png.writeUInt32BE(0x89504e47, 0);
  png.writeUInt32BE(1600, 16);
  png.writeUInt32BE(900, 20);
  const name = "zz-test-hero.png";
  mkdirSync(dir, { recursive: true });
  writeFileSync(resolve(dir, name), png);
  try {
    const source = [
      "---",
      "title: Test",
      "description: A test article.",
      "cluster: how-to-learn-kanji",
      "question: Does it work?",
      "published: 2026-12-22",
      `image: ${name}`,
      "image_alt: A test picture",
      "---",
      "## Does it work?",
      "",
      `![The 言 radical](${name} "Three kanji share 言")`,
    ].join("\n");
    const article = parseArticle("zz-test.md", source, "/kanji-dash/");
    expect(article.image).toEqual({ file: name, src: `/kanji-dash/learn/images/${name}`, path: `/learn/images/${name}`, alt: "A test picture", width: 1600, height: 900 });
    expect(article.images).toEqual([name]);
    const html = article.segments.map((s) => (s.kind === "html" ? s.html : "")).join("");
    expect(html).toContain(`<figure class="article-figure"><img src="/kanji-dash/learn/images/${name}" alt="The 言 radical" width="1600" height="900"`);
    expect(html).toContain("<figcaption>Three kanji share 言</figcaption>");
    expect(() => renderMarkdown(`![](${name})`)).toThrow(BlogError);
    expect(() => renderMarkdown("![A cat](https://example.com/cat.png)")).toThrow(BlogError);
    expect(() => renderMarkdown("![A cat](missing-cat.webp)")).toThrow(BlogError);
    expect(() => parseArticle("zz-test.md", source.replace("image_alt: A test picture\n", ""))).toThrow(BlogError);
  } finally {
    rmSync(resolve(dir, name));
  }
});

test("imageSize reads WebP and JPEG headers", () => {
  const webp = Buffer.alloc(32);
  webp.write("RIFF", 0, "ascii");
  webp.write("WEBP", 8, "ascii");
  webp.write("VP8X", 12, "ascii");
  webp.writeUIntLE(1199, 24, 3);
  webp.writeUIntLE(674, 27, 3);
  expect(imageSize(webp)).toEqual({ width: 1200, height: 675 });
  const jpeg = Buffer.from([0xff, 0xd8, 0xff, 0xc0, 0x00, 0x11, 0x08, 0x02, 0xa3, 0x04, 0xb0, 0, 0, 0, 0, 0]);
  expect(imageSize(jpeg)).toEqual({ width: 1200, height: 675 });
});
