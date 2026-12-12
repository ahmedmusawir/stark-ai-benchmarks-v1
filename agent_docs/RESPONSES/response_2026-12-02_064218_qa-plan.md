# Independent V3 QA Plan — 2026-12-02

**QA Lead:** Kimi  
**Authority:** Director briefing in this session; compact QA records explicitly authorized.  
**Execution approval:** The briefing authorizes the full local campaign on a stable candidate without per-test approval. Product repairs remain with Jarvis/Astra.

## Candidate and stability

- Repository: `/home/moose/NEXT.JS/stark-ai-workbench-nextjs-frontend-v3`
- Branch/HEAD: `main` @ `ed0d2ea0ea8d73ece70b20e7b6d2c7deae87707b`
- Candidate: the complete modified/uncommitted working tree, not a committed release.
- Latest observed engineering product/handoff write: 2026-12-02 05:37:58 UTC. No product writes observed during initial discovery; candidate hashes will be checked again at the end. Any changed file invalidates affected results.
- Initial listeners: no application listener on 3000, 3100, or 3101. Therefore no running checkout could initially be certified as Tony's served app.
- Configuration by name only: Supabase public configuration is present/nonempty; `NEXT_PUBLIC_CHAT_MODE` and `ADK_BUNDLE_URL_V1` are absent. No credentials were read into reports.
- QA session records and generated test output are excluded from the product candidate.

## Execution plan

1. Freeze candidate identity and per-file SHA-256 inventory; inspect current handoff, source, scripts, and test design.
2. Start this exact checkout on an explicit local port. Test `/` → existing `/auth` when signed out, protected `/chat` children, `/projects` aliases, and unauthorized API behavior before assessing workspace polish.
3. Run the actual toolchain: TypeScript, full Jest, production webpack build with existing configuration, and `git diff --check`. Do not suppress failures, weaken assertions, add retries, or upgrade dependencies.
4. Independently classify full-Jest failures by running the archived HEAD baseline separately in a disposable directory with the same locked dependencies. Keep baseline and candidate totals distinct.
5. Run the existing Playwright suite against the actual built application where possible. Separate real rendered-app checks from controlled auth/HTTP fixtures. Record every initial failure and retest separately.
6. Add only QA-owned independent helpers for material coverage gaps. Exercise project/agent/draft isolation, delayed A→B races, uncertain reload without resend, settings/models/files persistence, exact copies, denied clipboard/storage, limits, keyboard/focus, responsive widths, zoom, and code overflow.
7. Attempt live integration only if the configured existing workforce and an authorized account are available. Use one benign prompt, no repository/build/deploy/cloud instructions, and record call count/effects. Missing configuration or account access remains BLOCKED, never simulated success.
8. Re-hash the candidate, consolidate acceptance matrix/findings/totals, request a short Director walkthrough, and issue a verdict bounded by independent evidence.

## Initial acceptance matrix

| Area | Initial status | Planned proof |
|---|---|---|
| Main entry and existing sign-in | NOT RUN | Real browser from `/`, signed out |
| `/chat` is V3; project child routes and `/projects` aliases | NOT RUN | Real production routing plus rendered V3 |
| Project library CRUD/search/reopen/empty/unknown states | NOT RUN | Rendered browser and isolated state checks |
| Four manual stages and exact stage rosters/six identities | NOT RUN | Rendered browser plus source/config |
| Left/center/right workspace and settings controls | NOT RUN | Rendered desktop/mobile browser |
| Project/agent conversation and draft isolation; delayed races | NOT RUN | Delayed controlled browser scenarios; no Hermes claim |
| Reload/history recovery and no uncertain-run auto-resend | NOT RUN | Browser request counts and persistence |
| Account/demo/live separation and legacy-conversation preservation | NOT RUN | Namespaced browser/storage/API checks |
| Markdown/code/actions/copy/speech/regenerate | NOT RUN | Independent literal clipboard and UI checks |
| Models/environments/context/deliverables persistence | NOT RUN | Browser reload/project/agent isolation |
| Local files, 10 MiB/50 MiB limits, failures/download/remove | NOT RUN | Browser IndexedDB and fault injection |
| Responsive/keyboard/focus/readability/overflow | NOT RUN | 375/intermediate/desktop/zoom browser |
| Regression/type/production build | NOT RUN | Actual scripts and baseline comparison |
| Existing auth/role/API/ADK/A2A/Hermes live integration | BLOCKED | Live mode and ADK configuration absent; no authorized session supplied |
| Director walkthrough | NOT RUN | Tony must perform/report it |

## QA write scope

QA records: `agent_docs/QA_V3_2026-12-02/` and timestamped mirrors in `agent_docs/RESPONSES/`. Disposable output: `/tmp/opencode/stark-v3-qa-*`. No product source, dependency manifests, auth state, stored Tony data, git history, deployment, or cloud resource will be modified.

## Risks

- Engineering-authored tests can share implementation assumptions; passing them is not independent acceptance.
- Controlled fixtures cannot prove Supabase auth, upstream connectivity, ADK/A2A/Hermes behavior, or server-side memory isolation.
- Build success and offline demo success do not prove the authenticated main-app journey.
- Audible speech output cannot be established by DOM/state assertions alone.
