import { defineConfig } from "astro/config";
import remarkGfm from "remark-gfm";

export default defineConfig({
  site: "https://grzegorznowak.github.io",
  base: "/chunkhound.autodoc/",
  devToolbar: { enabled: false },
  markdown: {
    remarkPlugins: [remarkGfm],
    shikiConfig: {
      theme: "github-light",
    },
  },
});
