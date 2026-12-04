# CentQuery Engineering Protocol (`centquery-mcp`)

All agents working in this repository must follow CentQuery's three-pillar protocol:

1. **TIME** — deliver the smallest working vertical slice quickly.
2. **COMMERCIAL VALUE** — maximize real buyer/agent discovery and distribution.
3. **SECURITY** — enforce controls proportional to risk without relaxing critical boundaries.

## Mandatory Session Protocol

Before starting work:
1. Read `AGENTS.md` and `PROJECT_CONTEXT.md` in full.
2. Verify `git status` and `git log -n 3` before making changes.

During implementation:
- Keep `@centquery/mcp` **strictly read-only**: zero runtime dependencies, zero install scripts, zero wallets, zero private keys, zero signing, zero payment execution.
- Only call allowlisted `*.centquery.dev` read-only GET endpoints with `redirect: 'error'`, timeouts, and bounded response sizes.
- Never misreport disabled Marketplace checkout as active.
- Test the actual packed npm artifact (`npm pack`) before publishing.

Before ending every session:
- Update `PROJECT_CONTEXT.md` with exact changes, test results (clearly separating offline/mocked vs. live read-only), blockers, and next steps.
