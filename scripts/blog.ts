// npm run blog:index  regenerate content/articles/index.json from the articles
// npm run blog:check  validate articles, links and the index (exit 1 on errors)
import { readFileSync, writeFileSync } from "node:fs";
import { INDEX_PATH, indexJson, loadBlog, validateBlog } from "../build/blog.ts";
import { LEVELS, REGIONS, allKanji } from "../src/data/index.ts";

const command = process.argv[2] ?? "check";
const content = loadBlog({ includeDrafts: true });
const published = { ...content, articles: content.articles.filter((article) => !article.draft) };
const known = { chars: new Set(allKanji.map((k) => k.c)), regions: new Set(REGIONS.map((r) => r.id)), levels: new Set<string>(LEVELS) };

if (command === "index") {
  writeFileSync(INDEX_PATH, indexJson(published));
  console.log(`Wrote content/articles/index.json: ${published.articles.length} articles, ${content.kanjiNotes.length} kanji pages.`);
}

const { errors, warnings } = validateBlog(content, known);
let stale = false;
try {
  stale = readFileSync(INDEX_PATH, "utf8") !== indexJson(published);
} catch {
  stale = true;
}
if (stale) errors.push("content/articles/index.json is out of date: run npm run blog:index");

for (const warning of warnings) console.warn(`warning: ${warning}`);
for (const error of errors) console.error(`error: ${error}`);
console.log(`${content.articles.length} articles, ${content.clusters.length} clusters: ${errors.length} errors, ${warnings.length} warnings.`);
if (errors.length) process.exit(1);
