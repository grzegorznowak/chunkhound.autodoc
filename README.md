# AutoDoc - chunkhound

Generated docs site built from AutoDoc output.

## Local preview

```bash
npm install
npm run dev
```

## Publishing (GitHub Pages)

This repo is configured to deploy via GitHub Actions to GitHub Pages on push to `main`.

- Astro config: `astro.config.mjs` sets `site` and `base` for the project pages URL.
- Repo settings: in GitHub, set Pages → Source = “GitHub Actions”.

## Updating the content

Regenerate AutoDoc in the ChunkHound repo, then sync the generated directory into this repo
(excluding `node_modules/` and `dist/`) and push.
