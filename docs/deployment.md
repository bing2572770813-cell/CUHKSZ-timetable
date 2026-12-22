# Deployment & CI/CD Guide

This project uses **TanStack Start** with **Nitro** (`cloudflare-module` preset) via `@lovable.dev/vite-tanstack-config`. Running `npm run build` outputs the Cloudflare Workers bundle and generated Wrangler configuration to `.output/server/wrangler.json` alongside static assets in `.output/public`.

## Automated CI/CD Workflows

| Workflow   | File                           | Triggers                                     | What it runs                                                                                                  |
| ---------- | ------------------------------ | -------------------------------------------- | ------------------------------------------------------------------------------------------------------------- |
| **CI**     | `.github/workflows/ci.yml`     | `push` to `main`, `pull_request`             | `format:check`, `lint`, `typecheck`, `test`, `build`                                                          |
| **Deploy** | `.github/workflows/deploy.yml` | `push` to `main`, manual `workflow_dispatch` | Runs all CI checks + build (`verify` job), then deploys `.output/server` to Cloudflare Workers (`deploy` job) |

The `deploy` job depends on `verify`, so deployments are always gated on formatting, linting, typechecking, unit/component tests, and a clean production build.

## Required GitHub Repository Secrets

Configure the following secrets in **GitHub Repository Settings → Secrets and variables → Actions**:

| Secret                  | Description                                                                                                                               |
| ----------------------- | ----------------------------------------------------------------------------------------------------------------------------------------- |
| `CLOUDFLARE_API_TOKEN`  | Cloudflare API token with permissions to deploy Workers (**Account → Workers Scripts: Edit**).                                            |
| `CLOUDFLARE_ACCOUNT_ID` | Your 32-character Cloudflare Account ID (found in the Cloudflare dashboard under **Workers & Pages → Overview** or in the dashboard URL). |

### Creating `CLOUDFLARE_API_TOKEN`

1. Open the [Cloudflare Dashboard API Tokens page](https://dash.cloudflare.com/profile/api-tokens).
2. Click **Create Token** and select the **Edit Cloudflare Workers** template (or create a custom token with **Account → Workers Scripts: Edit**).
3. Restrict the token to the target account and save the generated token as the `CLOUDFLARE_API_TOKEN` secret in GitHub.

## Manual Local Deployment

To build and deploy locally with Wrangler:

```bash
npm ci
npm run check
npm run build
npx wrangler --cwd .output/server deploy
```

You can also use `bun install && bun run build` followed by `npx wrangler --cwd .output/server deploy`.

## Local Pre-Commit Guardrails

The repository uses Husky (`.husky/pre-commit`) and `lint-staged` to check staged files with Prettier (`prettier --check --ignore-unknown`) and ESLint (`eslint --max-warnings=0 --no-warn-ignored`) before each commit.

- Running `npm install` automatically installs the Husky Git hooks via the `prepare` script.
- To install or re-enable the hooks manually at any time:

```bash
npm run prepare
```

- To run all local quality checks before pushing:

```bash
npm run check
```
