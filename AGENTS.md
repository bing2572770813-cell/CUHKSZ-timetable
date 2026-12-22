<!-- LOVABLE:BEGIN -->

> [!IMPORTANT]
> This project is connected to [Lovable](https://lovable.dev). Avoid rewriting
> published git history — force pushing, or rebasing/amending/squashing commits
> that are already pushed — as it rewrites history on Lovable's side and the
> user will likely lose their project history.
>
> Commits you push to the connected branch sync back to Lovable and show up in
> the editor, so keep the branch in a working state.

## What Lovable manages

Rules outside this block are the project's own. Change the pieces below in
Lovable, not by hand. With the [Lovable MCP](https://mcp.lovable.dev)
connected, `send_message` asks Lovable to do it; otherwise ask the user to
use the editor.

- **Database.** Do not add or edit `supabase/migrations/` or `drizzle/`.
  Ask Lovable to change the schema.
- **Generated files.** Do not edit a file whose header says it is automatically
  generated.
- **AI gateway.** Keep model calls on Lovable's gateway, and keep
  `LOVABLE_API_KEY` out of browser code.
- **Connectors.** Lovable provides native connectors. `list_connectors` shows
  which are enabled; `add_connector` only returns the dashboard link. When a
  connector is enabled, calls go through the connector gateway and need
  `LOVABLE_API_KEY`. When Lovable does not provide one, users can bring their
  own key and store it in Secrets.
- **Secrets.** Lovable manages them. Do not put secret values in the repo.

<!-- LOVABLE:END -->

## Project rules

- Timetable logic (course data, conflict and exclusion checks, side-by-side layout, link encoding) lives as pure functions in `src/lib/schedule/`, with tests in `src/test/schedule.test.ts`; components only render. Why: the rules stay testable without a browser.
- The timetable is read from the URL query once on load, kept in React state in `src/routes/index.tsx`, and mirrored back to the URL with a debounced `replace` navigation. Why: inputs stay responsive and history is not flooded.
- Anything that must survive a shared link goes through `encodeState`/`decodeState` in `src/lib/schedule/url-state.ts`; decoding drops unknown or invalid values instead of throwing. Why: old or hand-edited links must still open.
- Course block colors are user data (hex, applied with inline styles); every other color uses the tokens in `src/styles.css`. Why: users pick block colors freely.
- Before committing or opening a PR, run `npm run check` (runs `format:check`, `lint` with `--max-warnings=0`, `typecheck`, `test`, and `build`) to mirror `.github/workflows/ci.yml`. Enable the local pre-commit hook via `npm run prepare` (`.githooks/pre-commit`). Why: catches formatting, lint, type, test, and Cloudflare Workers build regressions before CI.
- Before cutting a release or changing deployment config, verify the production Cloudflare Worker bundle locally with `bun install --frozen-lockfile && bun run build`, confirm `.output/server/wrangler.json` exists, and validate archive integrity with `tar -czf /tmp/cuhksz-timetable-worker-local.tar.gz .output && (cd /tmp && sha256sum cuhksz-timetable-worker-local.tar.gz > SHA256SUMS.txt && sha256sum -c SHA256SUMS.txt)`. Why: this mirrors the `build-and-package` job in `.github/workflows/deploy.yml` and catches packaging or Nitro output regressions early.
