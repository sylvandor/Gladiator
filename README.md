# Gladiator

JavaScript clone of the Avalon Hill *Gladiator* board game. The app is a static browser page built with Vite. There is no backend.

Rules baseline: 1981 Avalon Hill rules plus the official errata. A paraphrased technical spec lives in `docs/rules-spec.md`.

## Requirements

- Node.js 22
- Yarn 1 (`yarn.lock` is committed)

## Commands

Install dependencies:

```bash
yarn install
```

Start the development server:

```bash
yarn dev
```

Build the production site into `dist/`:

```bash
yarn build
```

Preview a production build:

```bash
yarn preview
```

Run the Vitest suite:

```bash
yarn test
```

Netlify publishes `dist/` using the commands in `netlify.toml`.
