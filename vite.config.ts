import { defineConfig } from "vite";
import { tanstackStart } from "@tanstack/react-start/plugin/vite";
import tailwindcss from "@tailwindcss/vite";
import viteReact from "@vitejs/plugin-react";
import { nitro } from "nitro/vite";
import tsconfigPaths from "vite-tsconfig-paths";
import { offlinePwa } from "./build/pwa";
import { kanjiBlog } from "./build/blog-plugin";
import { blogPaths, loadBlog } from "./build/blog";

export default defineConfig(({ mode }) => {
  const pagesBuild = mode === "pages";
  const basePath = (process.env["VITE_BASE_PATH"] ?? (pagesBuild ? "/kanji-dash/" : "/"))
    .replace(/^\/+|\/+$/g, "");
  const base = basePath ? `/${basePath}/` : "/";
  // Every /learn and /kanji page is prerendered to plain HTML for search and AI crawlers.
  const contentPages = blogPaths(loadBlog()).map((path) => ({
    path,
    prerender: { enabled: true, crawlLinks: false },
  }));

  return {
    base,
    server: {
      proxy: { "/api": { target: "http://localhost:3001", changeOrigin: true } },
    },
    plugins: [
      // The GitHub Pages build is the test site: keep it out of search results.
      kanjiBlog({ noindex: pagesBuild }),
      tailwindcss(),
      tanstackStart({
        server: {
          entry: "server",
        },
        srcDirectory: "src",
        prerender: {
          enabled: true,
          autoStaticPathsDiscovery: false,
        },
        pages: [{
          path: "/",
          prerender: {
            outputPath: "/offline",
            autoSubfolderIndex: false,
            crawlLinks: false,
            headers: { "X-TSS_SHELL": "true" },
          },
        }, ...contentPages],
      }),
      viteReact(),
      nitro({
        devProxy: {
          "/api/**": { target: "http://127.0.0.1:3001", changeOrigin: true },
        },
        routeRules: {
          "/sw.js": { headers: { "cache-control": "no-cache" } },
          "/offline.html": { headers: { "cache-control": "no-cache" } },
          "/manifest.webmanifest": { headers: { "cache-control": "no-cache" } },
        },
      }),
      tsconfigPaths(),
      offlinePwa({ staticExport: pagesBuild }),
    ],
  };
});
