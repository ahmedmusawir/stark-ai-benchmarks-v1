# Workbench authentication modes

The default mode uses the existing Supabase page and API role checks. Lab Mode is a single-operator development option. It grants anyone who can use the local listener access to the same Workbench operator and real agent tools. Use it on a trusted VM. Do not expose the port through a tunnel or reverse proxy.

## Run locally

Use the installed Node 26 runtime with built-in SQLite. Set these entries in the Git-ignored `.env.local` for Web Factory.

```dotenv
STARK_LAB_MODE=true
NEXT_PUBLIC_CHAT_MODE=live
NEXT_PUBLIC_HERMES_ARCHITECT=true
HERMES_WORKFORCE_ENABLED=true
HERMES_ARCHITECT_ENV_FILE=/home/moose/.hermes-v1/profiles/web_architect_agent/.env
HERMES_DESIGNER_ENV_FILE=/home/moose/.hermes-v1/profiles/web_designer_agent/.env
HERMES_DEVELOPER_ENV_FILE=/home/moose/.hermes-v1/profiles/web_developer_agent/.env
HERMES_QA_ENV_FILE=/home/moose/.hermes-v1/profiles/web_qa_agent/.env
HERMES_DEVOPS_ENV_FILE=/home/moose/.hermes-v1/profiles/web_devops_agent/.env
```

Run `npm run dev -- --port 3000` and open [the project library](http://localhost:3000/chat). The development script binds to 127.0.0.1. Use the same browser profile and hostname each time. Select a stage or use All agents. The workflow bar can be collapsed with Enter or Space. Its preference is stored in this browser separately for each account and mode. The LAB MODE badge identifies the local operator. All five Web Factory profiles send real requests through Next.js, including when a response takes time. The offline demo remains separate.

The server reads the selected profile's HTTP credential at request time. Keep each file outside the repository and never make its path or contents a public environment variable. Hermes manages its own model credentials. No Supabase settings are required for the local operator. Lab Mode does not authorize ADK, instructions, account management or administration. The server switch `HERMES_WORKFORCE_ENABLED` connects the five allowlisted roles in `src/config/workforce.ts`. An absent credential disables the affected role. Reload after reconfiguration. No other role is used as a substitute. Turning off the workforce switch retains the original Architect-only option when its public flag is enabled.

| Stage | Roles |
|---|---|
| Prepare | Architect, Designer |
| Build | Architect, Developer |
| Verify | Architect, QA Lead, Developer |
| Deploy | Architect, DevOps, QA Lead |

The database migrates the original Architect mapping transactionally on first use. Schema version 2 stores the single owner of each project in `projects` and a unique conversation per project and profile in `conversations`. Session IDs, submissions and idempotency data stay intact. Back up existing SQLite data outside Git before migration. The database cannot be downgraded by changing a mode switch.

## Restore account authentication

1. Stop the dev process. Set `STARK_LAB_MODE=false` or remove it. Check the launching shell for overrides.
2. Supply the application's own approved Supabase URL and publishable client key as documented in [the environment template](../.env.example). Restore other provider settings only for services in use. No administrator key is required for Workbench chat.
3. Restart Next.js. In a fresh signed-out browser, verify that `/chat` leads to `/auth` and a JSON POST to `/api/agent/hermes` returns 401. Sign in with an authorized account for normal use. Rebuild when changing public settings.

Build and production startup reject an enabled lab switch. Never enable it in a deployed environment. A browser cannot select Lab Mode via cookies, headers, query strings or a client flag.

## Reuse the policy

- Keep `config/stark-lab.js`, the startup check in `next.config.js`, and the loopback dev command together. The pinned Next.js 16 runtime supplies `__NEXT_PRIVATE_ORIGIN`. The check fails closed on a missing or wildcard listener address. Revalidate this internal Next.js detail when upgrading.
- `src/config/workbenchAccess.ts` owns the stable local UUID, host and origin checks and exact route allowlist. The proxy, Workbench layout and Hermes handler consult the same policy. Keep route-specific normal authentication and role checks. Never grant the operator an administrative role or change the general Supabase helper to admit it.
- Pass the server-selected mode and user ID to the Workbench provider. The browser uses this for presentation and local storage. The server independently checks identity and conversation ownership on every request.
- Use separate origins or browser storage namespaces and private `WORKBENCH_DATA_DIR` directories when running Web Factory, App Factory Toolbench and Stark AI Benchmarks side by side. Assign each application a distinct fixed operator UUID at setup, then keep it stable. Adjust its route allowlist to fit the application. The other repositories have not been changed.
- SQLite defaults to `~/.local/share/stark-webfactory/workbench.sqlite`. It stores the operator, project, local thread, upstream session, submissions, private idempotency values, run IDs, text and outcomes. Preserve it together with browser-local projects. Lab and Supabase users have separate namespaces and ownership. Re-enabling the same operator restores its projects in the same browser.
- Run `npm test -- --runInBand src/__tests__/workbench/labMode.test.ts src/__tests__/api/hermes.test.ts src/__tests__/workbench/hermesChat.test.ts` for the focused policy and conversation checks. Use the existing authentication smoke suite only against a normally configured, signed-out server.
