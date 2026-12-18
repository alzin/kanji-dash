import { createHash } from "node:crypto";
import { mkdir, readdir, readFile, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import type { Plugin } from "vite";

async function listAssets(directory: string, prefix = ""): Promise<string[]> {
  const entries = await readdir(directory, { withFileTypes: true });
  const assets = await Promise.all(entries.map(async (entry) => {
    if (entry.name.startsWith(".")) return [];
    const path = `${prefix}${entry.name}`;
    if (entry.isDirectory()) return listAssets(resolve(directory, entry.name), `${path}/`);
    // Article and kanji pages are read online; keeping them out of the precache keeps installs small.
    if (/^(?:learn|kanji)\//.test(path) || path === "sitemap.xml" || path === "llms.txt") return [];
    if (path === "sw.js" || !/\.(?:html|js|css|png|webp|svg|ico|webmanifest|woff2?)$/.test(path)) return [];
    return [path];
  }));
  return assets.flat().sort();
}

export function offlinePwa({ staticExport = false }: { staticExport?: boolean } = {}): Plugin {
  return {
    name: "kanji-dash:offline-pwa",
    apply: "build",
    enforce: "post",
    buildApp: {
      order: "post",
      async handler(builder) {
        const client = builder.environments["client"];
        const server = builder.environments["nitro"];
        if (!client || !server) throw new Error("PWA build requires the client and Nitro environments.");
        const base = builder.config.base;
        if (!base.startsWith("/") || !base.endsWith("/")) {
          throw new Error("The PWA requires an origin-relative base path with a trailing slash.");
        }

        const publicDirectory = resolve(client.config.root, client.config.build.outDir);
        if (staticExport) {
          const shell = await readFile(resolve(publicDirectory, "offline.html"));
          const pages = ["index.html", "404.html", ...["camp", "map", "practice", "collection", "run", "world"]
            .map((route) => `${route}/index.html`)];
          await Promise.all(pages.map(async (page) => {
            const target = resolve(publicDirectory, page);
            await mkdir(dirname(target), { recursive: true });
            await writeFile(target, shell);
          }));
          await writeFile(resolve(publicDirectory, ".nojekyll"), "");
        }
        const assets = await listAssets(publicDirectory);
        if (!assets.includes("offline.html")) throw new Error("PWA offline shell was not prerendered.");

        const workerTemplate = await readFile(resolve(builder.config.root, "pwa/sw.js"), "utf8");
        const hash = createHash("sha256").update(workerTemplate);
        for (const asset of assets) {
          hash.update(asset).update(await readFile(resolve(publicDirectory, asset)));
        }
        const version = hash.digest("hex").slice(0, 20);
        const worker = workerTemplate
          .replace("__CACHE_VERSION__", JSON.stringify(version))
          .replace("__PRECACHE_URLS__", JSON.stringify(assets.map((asset) => `${base}${asset}`)));
        await writeFile(resolve(publicDirectory, "sw.js"), worker);

        await builder.build(server);
        builder.config.logger.info(`PWA: precached ${assets.length} files (build ${version}).`);
      },
    },
  };
}
