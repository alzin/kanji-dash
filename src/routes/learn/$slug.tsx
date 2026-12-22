import { createFileRoute, notFound } from "@tanstack/react-router";
import { ArticleBody } from "@/components/learn/blocks";
import { ArticleList, AuthorBox, Breadcrumbs, FaqSection, LearnScreen, PlayCta, TableOfContents, type Crumb } from "@/components/learn/layout";
import {
  ENTITY_NAME, absoluteUrl, articleBySlug, articlesInCluster, authorOf, clusterBySlug, loadArticleBody, relatedArticles,
  type ArticleMeta, type Cluster, type Quiz, type Segment,
} from "@/lib/blog";
import { PUBLISHER, breadcrumbLd, pageHead } from "@/lib/seo";

type LoaderData =
  | { kind: "article"; article: ArticleMeta; cluster: Cluster; segments: Segment[] }
  | { kind: "cluster"; cluster: Cluster };

export const Route = createFileRoute("/learn/$slug")({
  loader: async ({ params }): Promise<LoaderData> => {
    const article = articleBySlug.get(params.slug);
    if (article) {
      const body = await loadArticleBody(article.slug);
      const cluster = clusterBySlug.get(article.cluster);
      if (!body || !cluster) throw notFound();
      return { kind: "article", article, cluster, segments: body.segments };
    }
    const cluster = clusterBySlug.get(params.slug);
    if (cluster) return { kind: "cluster", cluster };
    throw notFound();
  },
  head: ({ loaderData }) => (loaderData ? headFor(loaderData) : {}),
  component: LearnSlugPage,
});

function crumbs(cluster: Cluster, article?: ArticleMeta): { visible: Crumb[]; schema: { name: string; path: string }[] } {
  const isHub = !article || article.slug === cluster.slug;
  const visible: Crumb[] = [{ name: "Guides", to: "/learn" }, isHub ? { name: cluster.name } : { name: cluster.name, to: `/learn/${cluster.slug}` }];
  if (!isHub) visible.push({ name: article.title });
  const schema = [{ name: ENTITY_NAME, path: "/" }, { name: "Guides", path: "/learn" }, { name: cluster.name, path: `/learn/${cluster.slug}` }];
  if (!isHub) schema.push({ name: article.title, path: article.url });
  return { visible, schema };
}

function quizLd(quiz: Quiz, article: ArticleMeta) {
  return {
    "@type": "Quiz",
    name: quiz.title,
    about: { "@type": "Thing", name: article.question },
    educationalLevel: article.cluster,
    hasPart: quiz.questions.map((question) => ({
      "@type": "Question",
      eduQuestionType: "Multiple choice",
      text: question.sentence ? `${question.prompt} ${question.sentence.replace(/\[\[|\]\]/g, "")}` : question.prompt,
      suggestedAnswer: question.choices.filter((_, i) => i + 1 !== question.answer).map((text) => ({ "@type": "Answer", text })),
      acceptedAnswer: { "@type": "Answer", text: question.choices[question.answer - 1], answerExplanation: { "@type": "Comment", text: question.explanation } },
    })),
  };
}

function headFor(data: LoaderData) {
  if (data.kind === "cluster") {
    const { cluster } = data;
    const members = articlesInCluster(cluster.slug);
    return pageHead({
      title: `${cluster.title} · Kanji Dash`,
      description: cluster.description,
      path: `/learn/${cluster.slug}`,
      // An empty topic page has nothing to rank yet; it is indexed once it lists articles.
      index: members.length > 0,
      jsonLd: [
        { "@type": "CollectionPage", name: cluster.title, url: absoluteUrl(`/learn/${cluster.slug}`), description: cluster.description, publisher: PUBLISHER,
          mainEntity: { "@type": "ItemList", itemListElement: members.map((article, i) => ({ "@type": "ListItem", position: i + 1, url: absoluteUrl(article.url), name: article.title })) } },
        breadcrumbLd(crumbs(cluster).schema),
      ],
    });
  }
  const { article, cluster, segments } = data;
  const author = authorOf(article);
  const quizzes = segments.flatMap((segment) => (segment.kind === "quiz" ? [segment.quiz] : []));
  return pageHead({
    title: `${article.title} · Kanji Dash`,
    description: article.description,
    path: article.url,
    type: "article",
    ...(article.image ? { image: article.image.path } : {}),
    jsonLd: [
      {
        "@type": "BlogPosting",
        headline: article.title,
        description: article.description,
        url: absoluteUrl(article.url),
        mainEntityOfPage: absoluteUrl(article.url),
        datePublished: article.published,
        dateModified: article.updated,
        inLanguage: "en",
        keywords: article.keywords.join(", "),
        articleSection: cluster.name,
        wordCount: article.words,
        ...(article.image ? { image: { "@type": "ImageObject", url: absoluteUrl(article.image.path), width: article.image.width, height: article.image.height, caption: article.image.alt } } : {}),
        author: author ? { "@type": author.id === "kanji-dash" ? "Organization" : "Person", name: author.name, ...(author.url ? { url: author.url } : {}) } : PUBLISHER,
        publisher: PUBLISHER,
        isPartOf: { "@type": "Blog", name: "Kanji Dash Guides", url: absoluteUrl("/learn") },
      },
      breadcrumbLd(crumbs(cluster, article).schema),
      ...(article.faq.length ? [{ "@type": "FAQPage", mainEntity: article.faq.map((item) => ({ "@type": "Question", name: item.q, acceptedAnswer: { "@type": "Answer", text: item.a } })) }] : []),
      ...quizzes.map((quiz) => quizLd(quiz, article)),
    ],
  });
}

function LearnSlugPage() {
  const data = Route.useLoaderData();
  if (data.kind === "cluster") return <ClusterPage cluster={data.cluster} />;
  return <ArticlePage article={data.article} cluster={data.cluster} segments={data.segments} />;
}

function ClusterPage({ cluster }: { cluster: Cluster }) {
  const members = articlesInCluster(cluster.slug);
  return (
    <LearnScreen>
      <Breadcrumbs items={crumbs(cluster).visible} />
      <header className="learn-hero">
        <p className="learn-eyebrow">Topic</p>
        <h1 className="font-serif">{cluster.title}</h1>
        <p>{cluster.description}</p>
      </header>
      {members.length ? <ArticleList articles={members} /> : <p className="text-muted-foreground">The first guides on this topic are on their way.</p>}
      <PlayCta />
    </LearnScreen>
  );
}

function ArticlePage({ article, cluster, segments }: { article: ArticleMeta; cluster: Cluster; segments: Segment[] }) {
  const isHub = article.type === "hub";
  const members = isHub ? articlesInCluster(cluster.slug) : [];
  const related = isHub ? [] : relatedArticles(article);
  return (
    <LearnScreen>
      <Breadcrumbs items={crumbs(cluster, article).visible} />
      <article className="learn-article">
        <header className="learn-hero">
          <p className="learn-eyebrow">{isHub ? "Guide" : cluster.name}</p>
          <h1 className="font-serif">{article.title}</h1>
          <p>{article.description}</p>
        </header>
        {article.image && (
          <img
            className="learn-hero-image"
            src={article.image.src}
            alt={article.image.alt}
            width={article.image.width}
            height={article.image.height}
            fetchPriority="high"
            decoding="async"
          />
        )}
        <TableOfContents headings={article.headings} />
        <ArticleBody segments={segments} />
        <FaqSection faq={article.faq} />
        {isHub && members.length > 0 && (
          <section aria-labelledby="in-this-topic">
            <h2 id="in-this-topic" className="learn-section-title font-serif">All guides in {cluster.name}</h2>
            <ArticleList articles={members} />
          </section>
        )}
        <AuthorBox author={authorOf(article)} article={article} />
      </article>
      {related.length > 0 && (
        <section aria-labelledby="related">
          <h2 id="related" className="learn-section-title font-serif">Keep reading</h2>
          <ArticleList articles={related} />
        </section>
      )}
      <PlayCta />
    </LearnScreen>
  );
}
