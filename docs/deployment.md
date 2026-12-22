# Deployment & CI/CD Guide

This project uses **TanStack Start** with **Nitro** (`cloudflare-module` preset) via `@lovable.dev/vite-tanstack-config`. Running `bun run build` (or `npm run build`) outputs the Cloudflare Workers bundle and generated Wrangler configuration to `.output/server/wrangler.json` alongside static assets in `.output/public`.

## Automated CI/CD Workflows

| Workflow   | File                           | Triggers                                                       | Jobs & Behavior                                                                                                                                                     |
| ---------- | ------------------------------ | -------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **CI**     | `.github/workflows/ci.yml`     | `push` to `main`, `pull_request`, manual                       | Runs three parallel jobs (`quality`: Prettier + ESLint + TypeScript; `test`: Vitest; `build`: Vite/Nitro + output check) using `.github/actions/setup-node-ci`      |
| **Deploy** | `.github/workflows/deploy.yml` | `push` to `main`, `push` tags `v*`, manual `workflow_dispatch` | Isolated least-privilege jobs: `build-and-package`, `attest-and-release` (`v*` tags only), `deploy-preview` (`preview` env), and `deploy-cloudflare` (`production`) |

### Least-Privilege Release Pipeline

`.github/workflows/deploy.yml` sets top-level `permissions: contents: read` and elevates permissions only where required:

1. **`build-and-package`** (`contents: read`):
   - Installs dependencies via `bun install --frozen-lockfile` and runs `format:check`, `lint`, `typecheck`, `test`, and `build`.
   - Verifies `.output/server/wrangler.json`, `.output/server/index.mjs`, and `.output/public` are generated.
   - Archives `.output` into `cuhksz-timetable-worker-<version>.tar.gz`, generates and verifies `SHA256SUMS.txt`, and uploads both under the commit-scoped artifact name `cuhksz-timetable-worker-<sha>`.
2. **`attest-and-release`** (`contents: write`, `id-token: write`, `attestations: write`; `v*` tags only):
   - Downloads and verifies `SHA256SUMS.txt`.
   - Generates a GitHub build provenance attestation via `actions/attest-build-provenance`.
   - Publishes a GitHub Release containing the `.tar.gz` bundle and `SHA256SUMS.txt`.
3. **`deploy-preview`** (`contents: read`, `deployments: write`; `environment: preview`, manual `workflow_dispatch` only):
   - Downloads the commit-scoped artifact, verifies `SHA256SUMS.txt`, extracts `.output/server`, and uploads an isolated Cloudflare Workers preview version (`wrangler versions upload`).
4. **`deploy-cloudflare`** (`contents: read`, `deployments: write`; `environment: production`):
   - Downloads the commit-scoped artifact, verifies `SHA256SUMS.txt`, extracts `.output/server`, and deploys to Cloudflare Workers via `cloudflare/wrangler-action@v3` while recording a GitHub Deployment.

## Required GitHub Environment Secrets

Configure the following secrets in **GitHub Repository Settings → Environments → `production` (and `preview`) → Environment secrets**:

| Secret                  | Description                                                                                                                               |
| ----------------------- | ----------------------------------------------------------------------------------------------------------------------------------------- |
| `CLOUDFLARE_API_TOKEN`  | Cloudflare API token with permissions to deploy Workers (**Account → Workers Scripts: Edit**).                                            |
| `CLOUDFLARE_ACCOUNT_ID` | Your 32-character Cloudflare Account ID (found in the Cloudflare dashboard under **Workers & Pages → Overview** or in the dashboard URL). |

### Creating `CLOUDFLARE_API_TOKEN`

1. Open the [Cloudflare Dashboard API Tokens page](https://dash.cloudflare.com/profile/api-tokens).
2. Click **Create Token** and select the **Edit Cloudflare Workers** template (or create a custom token with **Account → Workers Scripts: Edit**).
3. Restrict the token to the target account and save the generated token as the `CLOUDFLARE_API_TOKEN` secret in the `production` (and `preview`) GitHub Environment.

### GitHub Environments (`preview` & `production`)

`.github/workflows/deploy.yml` targets two GitHub Environments:

- **`preview`** — used for on-demand preview version uploads (`wrangler versions upload`).
- **`production`** — used for live production deployments (`wrangler deploy`) on pushes to `main`, `v*` tags, or manual production dispatches.

In **GitHub Repository Settings → Environments**, you can optionally add **Required reviewers** or **Deployment branches** (e.g. restricting `production` to `main` and `v*` tags) for extra release safety.

## Preview & Production Deployments

### Automated Production Deploy (Push to `main` or `v*` Tag)

Every push to `main` or a `v*` tag automatically runs `build-and-package`, verifies archive SHA-256 checksums, publishes a signed GitHub Release on `v*` tags, and deploys `.output/server` to Cloudflare Workers. Concurrent deploys per environment are serialized (`cancel-in-progress: false`).

### On-Demand Preview or Production Deploy (`workflow_dispatch`)

1. Open the **Actions** tab in GitHub and select **Deploy to Cloudflare Workers**.
2. Click **Run workflow** and optionally specify a `ref` (branch, tag, or commit SHA).
3. Select **environment**:
   - **`preview`** (default): runs `wrangler versions upload` to publish an isolated Cloudflare Workers Preview URL without affecting production traffic. Optionally supply `preview_alias` (lowercase letters, digits, hyphens) to get a stable preview subdomain.
   - **`production`**: runs `wrangler deploy` to promote the verified bundle live.

## Local Release Build & Checksum Verification

Production deployments should go through GitHub Actions (`push` to `main`, `v*` tag, or `workflow_dispatch`). To verify the exact build and checksum steps locally before pushing:

```bash
bun install --frozen-lockfile
bun run build
test -f .output/server/wrangler.json
tar -czf /tmp/cuhksz-timetable-worker-local.tar.gz .output
(cd /tmp && sha256sum cuhksz-timetable-worker-local.tar.gz > SHA256SUMS.txt && sha256sum -c SHA256SUMS.txt)
```

For local Wrangler inspection or emergency troubleshooting, `package.json` pins `wrangler` in `devDependencies` and exposes `bun run deploy` (`wrangler --cwd .output/server deploy`).

### Rolling Back a Deployment

To revert to a previously deployed Cloudflare Workers version:

```bash
npx wrangler --cwd .output/server rollback
```

Alternatively, re-run **Deploy to Cloudflare Workers** (`production`) against a known-good commit `ref` or revert the commit on `main`.

## Local Developer Workflow & Pre-Commit Guardrails

The repository includes a lightweight, zero-dependency Git pre-commit hook at `.githooks/pre-commit` that checks staged files with Prettier and ESLint (`--max-warnings=0`) before each commit.

- Running `npm install` or `bun install` automatically activates the hook via `prepare` (`git config core.hooksPath .githooks`).
- To activate manually at any time:

```bash
npm run prepare
```

- Available quality scripts in `package.json`:

| Script                 | Command                                              | Purpose                                   |
| ---------------------- | ---------------------------------------------------- | ----------------------------------------- |
| `npm run format`       | `prettier --write .`                                 | Auto-format all repository files          |
| `npm run format:check` | `prettier --check .`                                 | Verify formatting without modifying files |
| `npm run lint`         | `eslint . --max-warnings=0`                          | Run ESLint with zero-warning tolerance    |
| `npm run lint:fix`     | `eslint . --fix --max-warnings=0`                    | Auto-fix lint issues where possible       |
| `npm run typecheck`    | `tsc --noEmit`                                       | Run strict TypeScript typechecking        |
| `npm run test`         | `vitest run`                                         | Run all unit & component tests once       |
| `npm run check`        | `format:check && lint && typecheck && test && build` | Mirror full CI checks locally in one pass |
