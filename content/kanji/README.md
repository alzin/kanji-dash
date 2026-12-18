# Kanji pages

Every kanji in the game has a page at `/kanji/<漢字>` built from `src/data`: meaning,
readings, stroke order, mnemonic, example words and a "play these kanji" block.

A page is **published** (indexed, prerendered and listed in the sitemap) only when it has a
note here: `content/kanji/<漢字>.md`, for example `content/kanji/水.md`. Without a note the
page still works in the app but tells search engines not to index it, because it would only
repeat the game data.

```markdown
---
published: 2026-12-22
updated: 2026-12-22
---

A short original usage note: where learners meet this kanji first, a common confusion
(水 vs 氷), and one tip for remembering the reading. 60 to 150 words, no repeated mnemonic.
```

After adding notes, run `npm run blog:index` and `npm run blog:check`. Articles that teach
a kanji should then link to its page (`[水](/kanji/水)`); the check warns when they do not.
