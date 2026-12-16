# Infinite Canvas Documentation

A documentation site built with Next.js and Fumadocs, deployed in standalone mode, offering documentation navigation, full-text search, and Markdown / LLM content.

## Local Development

Start the documentation site from the repository root.

```bash
pnpm install --frozen-lockfile
pnpm dev:docs
```

Production build and start:

```bash
pnpm --dir apps/docs build
pnpm --dir apps/docs start
```

On Vercel, set the project's Root Directory to `apps/docs`. For Docker, see [Docker Deployment](content/docs/overview/docker.mdx).

## Content and Routing

- `index.md`: documentation index.
- `content/docs/`: MDX content and category `meta.json` files; filenames have no language suffix.
- `src/app/(home)/`: home page.
- `src/app/docs/`: documentation pages, all served under `/docs/...`.
- `src/app/api/search/`: search index, using the same tokenizer as the pages.
- `/llms.txt`, `/llms-full.txt`, `/llms.mdx/docs/.../content.md`: index and content for LLM consumption.
- `src/lib/source.ts`, `source.config.ts`: documentation content loading and MDX configuration.
