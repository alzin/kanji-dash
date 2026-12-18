import { ENTITY_NAME, absoluteUrl, noindex } from "@/lib/blog";

type JsonLd = Record<string, unknown>;

export const PUBLISHER: JsonLd = {
  "@type": "Organization",
  name: ENTITY_NAME,
  url: absoluteUrl("/"),
  logo: { "@type": "ImageObject", url: absoluteUrl("/icons/icon-512.png") },
};

/**
 * Head tags for a content page: title, description, canonical (always the production URL, so
 * the test site never competes with it), Open Graph, and JSON-LD blocks.
 */
export function pageHead({ title, description, path, type = "website", image = "/screenshots/map.png", jsonLd = [], index = true }: {
  title: string;
  description: string;
  path: string;
  type?: "website" | "article";
  image?: string;
  jsonLd?: JsonLd[];
  index?: boolean;
}) {
  const url = absoluteUrl(path);
  const robots = noindex || !index ? "noindex, follow" : "index, follow, max-image-preview:large";
  return {
    meta: [
      { title },
      { name: "description", content: description },
      { name: "robots", content: robots },
      { property: "og:title", content: title },
      { property: "og:description", content: description },
      { property: "og:type", content: type },
      { property: "og:url", content: url },
      { property: "og:site_name", content: ENTITY_NAME },
      { property: "og:image", content: absoluteUrl(image) },
      { name: "twitter:title", content: title },
      { name: "twitter:description", content: description },
    ],
    links: [{ rel: "canonical", href: url }],
    scripts: jsonLd.map((data) => ({
      type: "application/ld+json",
      // "<" is escaped so article text can never close the script element.
      children: JSON.stringify({ "@context": "https://schema.org", ...data }).replace(/</g, "\\u003c"),
    })),
  };
}

export function breadcrumbLd(items: { name: string; path: string }[]): JsonLd {
  return {
    "@type": "BreadcrumbList",
    itemListElement: items.map((item, i) => ({ "@type": "ListItem", position: i + 1, name: item.name, item: absoluteUrl(item.path) })),
  };
}
