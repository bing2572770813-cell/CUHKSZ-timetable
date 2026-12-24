# Deployment & CI/CD Guide

This project uses **TanStack Start** with **Nitro** (`cloudflare-module` preset) via `@lovable.dev/vite-tanstack-config`. Running `npm run build` outputs the Cloudflare Workers bundle and generated Wrangler configuration to `.output/server/wrangler.json` alongside static assets in `.output/public`.

## Automated CI/CD Workflows

| Workflow   | File                           | Triggers                                     | Jobs & Behavior                                                                                                                                                                                                      |
| ---------- | ------------------------------ | -------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **CI**     | `.github/workflows/ci.yml`     | `push` to `main`, `pull_request`, manual     | Runs four parallel jobs (`quality`: Prettier + ESLint + TypeScript; `test`: Vitest; `build`: Vite/Nitro + output check; `e2e`: Playwright E2E & WCAG 2.2 accessibility) with PR run cancellation                     |
| **Deploy** | `.github/workflows/deploy.yml` | `push` to `main`, manual `workflow_dispatch` | Runs full `verify` gate (format, lint, typecheck, test, build + SHA-256 checksums for all `.output` files), verifies checksums and file-count parity, then deploys to Cloudflare Workers (`preview` or `production`) |

Both workflows share `.github/actions/setup-node-ci` (which reads Node.js version from `.nvmrc` and caches `npm` dependencies) and enforce least-privilege `contents: read` permissions.

## Required GitHub Repository Secrets

Configure the following secrets in **GitHub Repository Settings → Secrets and variables → Actions** (or per-environment in **Settings → Environments** for `preview` and `production`):

| Secret                  | Description                                                                                                                               |
| ----------------------- | ----------------------------------------------------------------------------------------------------------------------------------------- |
| `CLOUDFLARE_API_TOKEN`  | Cloudflare API token with permissions to deploy Workers (**Account → Workers Scripts: Edit**).                                            |
| `CLOUDFLARE_ACCOUNT_ID` | Your 32-character Cloudflare Account ID (found in the Cloudflare dashboard under **Workers & Pages → Overview** or in the dashboard URL). |

### Creating `CLOUDFLARE_API_TOKEN`

1. Open the [Cloudflare Dashboard API Tokens page](https://dash.cloudflare.com/profile/api-tokens).
2. Click **Create Token** and select the **Edit Cloudflare Workers** template (or create a custom token with **Account → Workers Scripts: Edit**).
3. Restrict the token to the target account and save the generated token as `CLOUDFLARE_API_TOKEN` in GitHub Actions secrets.

### Optional: GitHub Environments (`preview` & `production`)

`.github/workflows/deploy.yml` targets two GitHub Environments:

- **`preview`** — used for on-demand preview version uploads (`wrangler versions upload`).
- **`production`** — used for live production deployments (`wrangler deploy`) on pushes to `main` or manual production dispatches.

In **GitHub Repository Settings → Environments**, you can optionally add **Required reviewers** or **Deployment branches** (e.g. restricting `production` to `main`) for extra release safety.

## Preview & Production Deployments

### Automated Production Deploy (Push to `main`)

Every push to `main` automatically runs the `verify` job (`format:check`, `lint`, `typecheck`, `test`, `build`), generates and verifies SHA-256 checksums and file-count parity for all files under `.output` (including `.output/server` and `.output/public`), and deploys `.output/server` to Cloudflare Workers via `wrangler deploy`. Concurrent production deploys are serialized (`cancel-in-progress: false`).

### On-Demand Preview or Production Deploy (`workflow_dispatch`)

1. Open the **Actions** tab in GitHub and select **Deploy to Cloudflare Workers**.
2. Click **Run workflow** and choose the branch to deploy.
3. Select **environment**:
   - **`preview`** (default): runs `wrangler versions upload` to publish an isolated Cloudflare Workers Preview URL without affecting production traffic. Optionally supply `preview_alias` (lowercase letters, digits, hyphens) to get a stable preview subdomain.
   - **`production`**: runs `wrangler deploy` to promote the build live.

### Manual Local Deployment

```bash
npm ci
npm run check                                           # format:check + lint + typecheck + test + build
npx wrangler --cwd .output/server versions upload       # preview deploy (isolated URL)
npx wrangler --cwd .output/server deploy                # production deploy
```

You can also use `bun install && bun run build` followed by the same `npx wrangler --cwd .output/server ...` commands.

### Rolling Back a Deployment

To revert to a previously deployed Cloudflare Workers version:

```bash
npx wrangler --cwd .output/server rollback
```

Alternatively, re-run **Deploy to Cloudflare Workers** (`production`) against a known-good commit or revert the commit on `main`.

## Local Developer Workflow & Pre-Commit Guardrails

The repository includes a lightweight, zero-dependency Git pre-commit hook at `.githooks/pre-commit` that checks staged files with Prettier and ESLint (`--max-warnings=0`) before each commit.

- Running `npm install` automatically activates the hook via `npm run prepare` (`git config core.hooksPath .githooks`).
- To activate manually at any time:

```bash
npm run prepare
```

- Available quality scripts in `package.json`:

| Script                 | Command                                              | Purpose                                           |
| ---------------------- | ---------------------------------------------------- | ------------------------------------------------- |
| `npm run format`       | `prettier --write .`                                 | Auto-format all repository files                  |
| `npm run format:check` | `prettier --check .`                                 | Verify formatting without modifying files         |
| `npm run lint`         | `eslint . --max-warnings=0`                          | Run ESLint with zero-warning tolerance            |
| `npm run lint:fix`     | `eslint . --fix --max-warnings=0`                    | Auto-fix lint issues where possible               |
| `npm run typecheck`    | `tsc --noEmit && tsc -p tsconfig.e2e.json --noEmit`  | Run strict TypeScript typechecking (app + E2E)    |
| `npm run test`         | `vitest run`                                         | Run all unit & component tests once               |
| `npm run test:e2e`     | `playwright test`                                    | Run Playwright E2E & WCAG 2.2 accessibility tests |
| `npm run check`        | `format:check && lint && typecheck && test && build` | Mirror non-E2E CI checks locally in one pass      |
