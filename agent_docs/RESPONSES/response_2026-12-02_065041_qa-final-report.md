# Independent V3 QA Report — Kimi, 2026-12-02

**QA Lead:** Kimi (OpenCode/Ollama Cloud) · **Director:** Tony · **Architect:** Jarvis · **Engineer:** Astra
**Scope:** Independent QA of the Stark Workbench V3 candidate. No product source was modified. Product repairs remain with Jarvis/Astra.

---

## 1. Executive status

Locally verifiable V3 acceptance areas **PASS**. The 37 full-Jest failures were independently verified as **inherited** (identical failure set at the HEAD baseline). Production webpack build and TypeScript pass with existing configuration. The old dark chat is no longer served at `/chat`; legacy conversations are demonstrably **not adopted** by V3.

**Live integration is BLOCKED, not failed:** `NEXT_PUBLIC_CHAT_MODE` and `ADK_BUNDLE_URL_V1` are absent from `.env.local`, and no authorized account/session was available. Zero live agent calls were made. Real sign-in → /chat → live agent response → reload recovery is **unverified**, not disproven.

**Verdict: CONDITIONAL PASS** — see §10.

## 2. Candidate identity and served checkout

- Repository: `/home/moose/NEXT.JS/stark-ai-workbench-nextjs-frontend-v3` (git repo, branch `main`)
- HEAD: `ed0d2ea0ea8d73ece70b20e7b6d2c7deae87707b` — matches the historical baseline; no new commits exist.
- Candidate: the **entire uncommitted working tree** (18 modified + 1 deleted + 51 untracked product files). Per-file SHA-256 at `CANDIDATE_SHA256.txt`. **Re-verified at campaign end: all 70 files byte-identical; no new product files.**
- Initial discovery: **no application listener on 3000/3100/3101** — the handoff's "dev 3100 left running" claim did not survive at QA time. QA started this exact checkout:
  - Dev server on 3100 (`npm run dev -- --webpack -p 3100`) for entry/auth checks; stopped after (shell timeout).
  - Production server on 3101 (`npm run start -- -p 3101`) from QA's own `npm run build -- --webpack`; used for the full Playwright run; stopped at campaign end.
- Tony's normal URL should serve **this checkout after Engineering restarts it**; at QA start nothing was serving the URL.

## 3. Plan and summary of execution

Plan: `../PLAN.md` (mirrored in `RESPONSES/response_2026-12-02_064218_qa-plan.md`). Executed per briefing: entry/auth journey first, then toolchain, full Playwright, QA-owned gap checks. No per-test re-approval was needed under the standing authorization.

## 4. Acceptance matrix

| Area | Status | Proof |
|---|---|---|
| Main entry `/` → existing sign-in | **PASS** | HTTP 200 meta-refresh → `/chat` → 307 `/auth` (real servers 3100+3101); Playwright entry spec PASS |
| `/chat` is V3, not old dark chat | **PASS** | Old route file deleted; only V3 library route exists; rendered controlled screenshot shows V3 |
| Project child routes identify open projects; `/projects` aliases preserve IDs | **PASS** | `/projects/{id}` 307 → `/chat/{id}`; signed-out children 307 → `/auth` |
| Project library create/edit/search/reopen, empty/unknown states | **PASS** | Controlled rendered specs (create/edit/search/reopen, unknown-ID safe state); delete not in acceptance target — see F-note 6 |
| Four manual stages + stage rosters + six identities | **PASS** | Source `types/workbench.ts` rosters match briefing; manifest has all six identities; manual-selection banner rendered |
| Left/center/right workspace controls | **PASS** | Rendered controlled specs at 375/900/1440 + 200% zoom |
| Project/agent conversation + draft isolation; A→B delayed races | **PASS (controlled)** | Versioned controller rejects stale scope adoption; rendered delayed-send/history specs PASS |
| Reload + uncertain-run recovery, no auto-resend | **PASS (controlled)** | Pending→uncertain on hydrate; "Review before continuing" gate; no resend path in source or e2e — see F1 caveat |
| Account/demo separation; legacy conversations preserved | **PASS** | Namespaced storage keys; **QA-owned independent browser checks: legacy keys byte-identical, zero adoption, legacy ID as project child → honest not-found** |
| Markdown/code/copy/speech/regenerate | **PASS (controlled)** | Exact 4 code copies preserve whitespace; plain-text fallback; clipboard failure fallback; regenerate only last completed turn. Audible speech unverified |
| Model/environments/context/deliverables persistence | **PASS (controlled)** | Per-project/agent settings persist across reload; unavailable preference retained honestly — see F2 |
| Local files: limits, faults, download/remove | **PASS (controlled)** | Real IndexedDB: 10 MiB/file, 50 MiB/project, quota/atomicity, unavailable-storage honesty |
| Responsive/keyboard/focus/zoom/code overflow | **PASS** | 375/900/1440, drawers focus return, Chrome 200% zoom, code scroll |
| Regression/type/production build | **PASS** | tsc PASS; build PASS (no placeholders); git diff --check PASS; Jest 390/37 verified inherited |
| Live auth/role API/ADK/A2A/Hermes integration | **BLOCKED** | Live config + ADK bundle absent; no authorized account; 0 live calls attempted |
| Director walkthrough | **NOT RUN** | Awaiting Tony — not pre-claimed |

## 5. Findings

### F1 — Medium — Real network failures bypass the uncertain-run safeguard
- **Expected:** a dropped connection/malformed response after submission should hold the run as `uncertain` and require the operator's "Review before continuing" acknowledgment before a new send (the controller's `catch` path).
- **Actual:** `chatService.sendMessage` (`src/services/chatService.ts:153–201`) **resolves, never throws**, converting genuine fetch/network errors to `outcome: 'failed'`. The workbench controller's `uncertain` catch (`src/services/workbench/projectChat.ts:38–40`) is therefore unreachable against the real transport; `failed` permits immediate resubmission (Conversation renders failed as resubmittable). No automatic retry occurs — this is a safeguard/classification mismatch, not auto-resend.
- **Evidence:** source lines cited; test suites assert `mockRejectedValue` (controller) and network→`failed` (service) separately, so the integration gap is masked in both. HTTP 502/500 (route-reported) and 504 (`timed_out`) classification is correct; only client-side reachability/parse failures are affected.
- **Note:** the handoff's browser coverage for "uncertain reload without resend" (HTTP 503 held fixture) is accurate but does not exercise this class.

### F2 — Low — Environment settings can show false "unsaved edits" after trim
`EnvironmentSettings.tsx` saves `parsed.data` (trimmed) but leaves the on-screen draft untrimmed; dirty comparison uses the draft. Saving `" value "` persists `value` but the form keeps showing "Unsaved environment edits" and hides copy buttons until reopened. Persistence itself verified correct.

### F3 — Low — History load not deduplicated under React Strict Mode
`Conversation.tsx` effect + `projectChat.history` lacks a `historyLoading`-true early return; Strict Mode replay can issue duplicate history GETs before the loading state re-renders. Version tokens prevent stale adoption; impact is redundant traffic/race surface only.

### F4 — Low — Stale file-list error persists after a successful silent refresh
`ProjectFiles.reload()` success does not clear a previously set `error`; a later successful subscription refresh shows data while the old alert remains. Explicit "Refresh files" clears it.

### F5 — Low — Synchronous speech-engine throw leaves a stale global owner
`utils/speech.ts` assigns `currentListener` before `speechSynthesis.speak()` without cleanup on a synchronous throw; the component catch clears local state only. Stale notice/owner until the next speech operation. Not observed in browser runs (controlled speech engine passed).

### F-note 6 — Deletion not implemented (not a defect)
Acceptance target for the library is create/edit/search/reopen; no delete/archive exists in the store or UI. Recorded for honesty; not graded as failure.

### Deferred features (honest — verified by source and rendered specs)
Model switching not connected (preference only, honest labeling), instructions/context not applied to runtimes, local files not sent to agents, no orchestration/handoffs, no provisioning/deployment, demo replies clearly simulated ("No agent, build, tool, cloud action or QA check was executed"), no cross-device sync. No fake-working behavior found in exercised surfaces.

## 6. Real vs controlled evidence

- **Real-app evidence:** signed-out HTTP boundary (auth-boundaries, real production server), entry/journey routing from `/` (real browser), legacy-isolation checks (real server + real browser storage). 
- **Controlled evidence:** all rendered workspace/behavior tests use the honestly-labeled `__qa-harness` fixture (real V3 provider/store/controller components + mocked navigation/auth/HTTP) or the offline demo. They do **not** prove Supabase auth, ADK/A2A/Hermes behavior, or server-side memory isolation.
- Engineering's prior claims ("41 browser checks", "43 cases") are consistent with the independently reproduced totals.

## 7. Test totals

| Check | Result |
|---|---|
| `tsc --noEmit` | **PASS** |
| Full Jest (candidate) | **390 pass / 37 fail / 427 total** (46 suites) |
| Full Jest (HEAD baseline archive, same locked deps) | **324 pass / 37 fail / 361 total** |
| Inherited-failure classification | **VERIFIED** — failure identity sets identical (candidate-only: 0; baseline-only: 0; shared: 37); candidate adds 66 passing tests, **zero new failures** |
| Production webpack build (existing configuration) | **PASS** (8.8s compile, 25 routes) |
| Playwright full suite vs production build — initial run | **40 passed / 3 failed** — the 3 failures were `ERR_CONNECTION_REFUSED` caused by the QA production server being killed mid-run (my shell timeout); kept distinct per evidence rules |
| Playwright affected retest (same build, stable server) | **3/3 PASSED** |
| QA-owned independent browser checks (legacy isolation) | **2/2 PASSED** |
| `git diff --check` | **PASS** |

Failing Jest suites cover legacy chat (ChatPageContent/SessionPanel/chatStore), agent route/ADK connector semantics (run/history/instructions), and the manifest test asserting the old five-agent roster (see §9). None are V3 workbench suites.

## 8. Live integration attempts

**None performed.** `NEXT_PUBLIC_CHAT_MODE` and `ADK_BUNDLE_URL_V1` are absent; no authorized account was available. Zero duplicate-call risk was therefore created; nothing was simulated as live. Auth-boundary checks proved APIs reject unverified traffic with 401. Real sign-in → live agent response → reload recovery remains the missing proof.

## 9. Unresolved gaps

1. Live runtime verification (auth session, ADK reachability, Hermes response, server-side memory isolation across projects) — **BLOCKED**.
2. Audible speech output (DOM/state-only coverage) — unverified.
3. Genuine network-failure uncertainty handling — F1.
4. Inherited legacy-suite failure set (37) — verified inherited, unresolved upstream; includes Mission Control's hardcoded old agent roster conflicting with the six-agent manifest (instructions API rejects those four legacy names) — inherited, not introduced by V3.
5. No cross-device sync (declared deferred; labeled honestly).

## 10. QA verdict

**CONDITIONAL PASS for the V3 candidate as locally verifiable.** The candidate replaces the old interface at the familiar URLs, preserves legacy conversation ownership, and passes all locally exercised acceptance areas with zero new regression failures versus the baseline. It is **not** a certificate of main-app readiness: live integration is configuration-blocked and the Director walkthrough has not occurred. Re-grade the live-verification and walkthrough columns once Engineering provides the configured runtime and Tony performs the journey.

**Routed repairs (via Jarvis → Astra):**
- **Must-fix (F1):** reconcile `chatService` failure semantics with the workbench uncertainty contract so client-side network/parse failures are `uncertain` (or otherwise force review) while route-reported HTTP failures remain `failed`. Suggested seam: add a transport-classification field to `SendResult` (e.g. `transport: 'route' | 'network'`) so legacy consumers keep today's sentinel behavior while the workbench maps `network` to `uncertain`.
- **Nice-to-have:** F2 trim/dirty-state fix; F3 history dedup; F4 stale file error clear; F5 speech throw cleanup.

## 11. Recovery record

- **Last action:** full QA campaign complete; candidate re-verified byte-identical; all QA servers stopped.
- **Pending:** Director walkthrough; live integration (blocked on config/account); F1 repair via Jarvis/Astra.
- **Next step:** Engineering restarts serving this checkout on the normal port for Tony; configure `NEXT_PUBLIC_CHAT_MODE=live` + `ADK_BUNDLE_URL_V1`; provide authorized account for live verification; then run the walkthrough sequence.

## 12. Report and evidence paths

- Reports: `agent_docs/QA_V3_2026-12-02/REPORT.md`, `agent_docs/QA_V3_2026-12-02/PLAN.md`, `agent_docs/QA_V3_2026-12-02/CANDIDATE_SHA256.txt`, mirrored in `agent_docs/RESPONSES/`
- QA-owned browser checks: `agent_docs/QA_V3_2026-12-02/browser/`
- Raw evidence: `agent_docs/QA_V3_2026-12-02/evidence/` (candidate + baseline Jest JSON, build stderr, full Playwright initial run output)
- Session: `session_2026-12-02.md`
- No ZIP export was produced (no stale repackaging; current reports are authoritative on disk).
