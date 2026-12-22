# Deployment & CI/CD Guide

This project uses **TanStack Start** with **Nitro** (`cloudflare-module` preset) via `@lovable.dev/vite-tanstack-config`. Running `bun run build` (or `npm run build`) outputs the Cloudflare Workers bundle and generated Wrangler configuration to `.output/server/wrangler.json` alongside static assets in `.output/public`.

## Automated CI/CD Workflows

| Workflow   | File                           | Triggers                                                       | What it runs                                                                                                                               |
| ---------- | ------------------------------ | -------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------ |
| **CI**     | `.github/workflows/ci.yml`     | `push` to `main`, `pull_request`                               | `format:check`, `lint`, `typecheck`, `test`, `build`                                                                                       |
| **Deploy** | `.github/workflows/deploy.yml` | `push` to `main`, `push` tags `v*`, manual `workflow_dispatch` | Three isolated jobs: `build-and-package`, `attest-and-release` (`v*` tags only), and `deploy-cloudflare` (`production` GitHub Environment) |

### Least-Privilege Release Pipeline

`.github/workflows/deploy.yml` sets top-level `permissions: contents: read` and elevates permissions only where required:

1. **`build-and-package`** (`contents: read`):
   - Installs dependencies via `bun install --frozen-lockfile` and runs `bun run build`.
   - Verifies `.output/server/wrangler.json` is generated.
   - Archives `.output` into `cuhksz-timetable-worker-<version>.tar.gz`, generates and verifies `SHA256SUMS.txt`, and uploads both under the commit-scoped artifact name `cuhksz-timetable-worker-<sha>`.
2. **`attest-and-release`** (`contents: write`, `id-token: write`, `attestations: write`; `v*` tags only):
   - Downloads and verifies `SHA256SUMS.txt`.
   - Generates a GitHub build provenance attestation via `actions/attest-build-provenance`.
   - Publishes a GitHub Release containing the `.tar.gz` bundle and `SHA256SUMS.txt`.
3. **`deploy-cloudflare`** (`contents: read`, `deployments: write`; `environment: production`):
   - Downloads the commit-scoped artifact, verifies `SHA256SUMS.txt`, extracts `.output/server`, and deploys to Cloudflare Workers via `cloudflare/wrangler-action@v3` while recording a GitHub Deployment.

## Required GitHub Environment Secrets

Configure the following secrets in **GitHub Repository Settings → Environments → `production` → Environment secrets**:

| Secret                  | Description                                                                                                                               |
| ----------------------- | ----------------------------------------------------------------------------------------------------------------------------------------- |
| `CLOUDFLARE_API_TOKEN`  | Cloudflare API token with permissions to deploy Workers (**Account → Workers Scripts: Edit**).                                            |
| `CLOUDFLARE_ACCOUNT_ID` | Your 32-character Cloudflare Account ID (found in the Cloudflare dashboard under **Workers & Pages → Overview** or in the dashboard URL). |

### Creating `CLOUDFLARE_API_TOKEN`

1. Open the [Cloudflare Dashboard API Tokens page](https://dash.cloudflare.com/profile/api-tokens).
2. Click **Create Token** and select the **Edit Cloudflare Workers** template (or create a custom token with **Account → Workers Scripts: Edit**).
3. Restrict the token to the target account and save the generated token as the `CLOUDFLARE_API_TOKEN` secret in the `production` GitHub Environment.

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

## Local Pre-Commit Guardrails

The repository includes a lightweight Git pre-commit hook at `.githooks/pre-commit` that checks staged files with Prettier and ESLint (`--max-warnings=0`) before each commit.

- Running `npm install` or `bun install` automatically configures `core.hooksPath` via the `prepare` script.
- To enable it manually at any time:

```bash
npm run prepare
```

- To run all local quality checks before pushing:

```bash
npm run check
```
