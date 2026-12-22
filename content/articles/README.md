# Writing for /learn

The guides at `https://kanji.nipporia.com/learn` are Markdown files in this folder. Each one
becomes a prerendered page with breadcrumbs, a table of contents, an author box, related
articles, schema markup (BlogPosting, BreadcrumbList, FAQPage, Quiz) and a sitemap entry.
The rules and topics come from the SEO and AEO content plan.

| File | What it is |
| --- | --- |
| `posts/<slug>.md` | One article. The file name is the URL: `/learn/<slug>`. |
| `clusters.yaml` | The topic clusters. Each has a hub at `/learn/<cluster-slug>`. |
| `calendar.yaml` | Planned articles, in writing order, with their status. |
| `authors.yaml` | Who articles are credited to. |
| `index.json` | **Generated.** Every published article: title, URL, cluster, question, kanji, dates, the questions its sections answer, and its links. |
| `../kanji/<漢字>.md` | Optional note that publishes the kanji page `/kanji/<漢字>`. See `../kanji/README.md`. |

## Adding an article (what a scheduled task does)

1. Read `index.json` and `calendar.yaml`. Skip any question an existing article already
   answers (`answers` and `faq` list them) and note the articles you should link to.
2. Take the first `planned` row in `calendar.yaml` whose hub is already published.
3. Write `posts/<slug>.md` with the front matter below.
4. Set the row's `status` to `published`.
5. If the article is a spoke, add a sentence to its hub (`posts/<cluster>.md`) that links
   down to it, so no page is orphaned. Hubs also list every spoke automatically.
6. Run `npm run blog:index` (updates `index.json`), then `npm run blog:check`. Fix every
   error; fix warnings unless there is a good reason not to.
7. Run `npm run build` to be sure the site still builds, then open the pull request.

## Front matter

```yaml
---
title: "Best Way to Memorize Kanji: 5 Methods That Work"   # under 70 characters
description: "One or two sentences, 120 to 160 characters, used as the meta description and the index summary."
cluster: how-to-learn-kanji        # a slug from clusters.yaml
type: article                      # article, or hub (then the file name must be the cluster slug)
question: What is the best way to memorize kanji?   # the target question
keywords: [best way to memorize kanji, mnemonics for kanji]
kanji: 山川水                       # kanji the article teaches (each gets linked once its page exists)
play: [25]                         # optional: region ids for "play these kanji" blocks
author: kanji-dash                 # an id from authors.yaml
published: 2026-12-21
updated: 2026-12-21                # change when facts change; defaults to published
related: [onyomi-vs-kunyomi]       # optional: shown first under "Keep reading"
draft: false                       # true keeps it out of the build
image: how-to-learn-kanji.webp     # optional hero image from images/ (see Images below)
image_alt: "The kanji 休 drawn as a person resting against a tree"   # required with image
faq:                               # optional: rendered on the page and as FAQPage schema
  - q: How many kanji should I learn a day?
    a: "Five a day is a steady pace..."
---
```

Put text containing `: ` in quotes, or YAML will refuse it.

## Body

Plain Markdown (GitHub flavour: tables, lists, bold, links). Raw HTML is escaped, so it
shows as text; use the blocks below instead.

- `## Question headings`: every section is a question a learner asks. The first 40 to 60
  words under it answer that question on their own.
- Internal links are site paths: `[JLPT N5 kanji list](/learn/jlpt-n5-kanji)`,
  `[水](/kanji/水)`, `[play](/run?gate=2)`. `npm run blog:check` fails on a link to a page
  that does not exist.

### Interactive blocks

Each block goes on a line of its own. Every block is rendered into the page's HTML, so
search engines and AI crawlers read its text.

| Block | Shows |
| --- | --- |
| `{{kanji-card 水}}` | Big kanji with tap-to-play stroke order, meaning, on/kun readings, the game's mnemonic and 3 example words with furigana. |
| `{{stroke-order 水}}` | The stroke order animation with stroke count. |
| `{{kanji-list 日月火水木}}` | A grid of kanji with meanings, linked to their kanji pages. |
| `{{kanji-table N5}}` | Every kanji of a level (N5, N4, N3, N2) with readings, strokes and game region. |
| `{{play 2}}` | "Play these kanji": the region's name and kanji, with a button that opens it in the game. Region ids are in `src/data/regions.ts`. |
| ` ```quiz ` | A JLPT-style multiple-choice quiz (below). Also emitted as Quiz schema. |

Kanji, readings and words in these blocks come straight from the game data, so they are
always right. Kanji you write in prose must be checked against `src/data` yourself.

### Quiz

````markdown
```quiz
title: N5 kanji reading check
instructions: Choose the correct reading of the underlined word, as on the JLPT.
questions:
  - prompt: How is the underlined word read?
    sentence: あそこに たかい [[山]]が あります。   # optional; [[…]] is underlined
    choices: [かわ, やま, いし, もり]               # 2 to 4 choices
    answer: 2                                      # number of the correct choice, from 1
    explanation: 山 means mountain and is read やま on its own.
```
````

### Images

Save pictures in `content/articles/images/` with a lowercase-hyphen name ending in
`.webp`, `.png` or `.jpg` (WebP is smallest). They are served at `/learn/images/<file>`
and go live with the article, like any other content change.

- **Hero image:** `image:` and `image_alt:` in the front matter. It shows under the title
  and becomes the page's `og:image` and the BlogPosting `image` in schema. Make it at
  least 1200 px wide, 16:9 (1600 x 900 is a good size).
- **Inline image:** `![alt text](file.webp)`. On a line of its own it becomes a figure;
  add a caption as the title: `![The 言 radical](radical-gon.webp "Three kanji that share 言")`.
- Alt text is required and should say what the picture shows. Only files in `images/`
  work: links to other sites are refused, so a page never breaks when a host goes away.
- Keep each file under 300 KB (`blog:check` warns above that, the build fails above 1 MB).
- A picture that teaches a kanji must match the game data: same meaning, same parts.
  Never draw stroke order by hand; use `{{stroke-order 水}}`, which comes from real data.

Write questions in the JLPT's own formats: kanji reading (pick the hiragana for an
underlined kanji word), orthography (pick the kanji for an underlined hiragana word),
or vocabulary in context. Quote a sentence that starts with `[[`.

## Rules every article follows

From the content plan, checked by `npm run blog:check` where it can be:

1. One link up to its hub in the first 150 words, with the hub's main phrase as anchor text.
2. Two or three links to sibling articles in the same cluster, inside sentences.
3. One link to another cluster where it helps the reader.
4. A link to the kanji page of every kanji the article teaches, once that page exists.
5. A "play these kanji" block.
6. Answer first under every heading, one idea per section, tables for lists, specific numbers.
7. It teaches something a learner can do today, adds something the top results lack, is
   honest about other tools, and has no filler.
