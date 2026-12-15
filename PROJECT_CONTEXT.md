# CentQuery MCP — Project Context / Source of Truth

Last updated: 2026-12-14. Public repository (`CentQuery/centquery-mcp`).

## 1. Purpose & Ownership

- **Package:** `@centquery/mcp` (`mcpName: dev.centquery/mcp`, published version `0.1.2`).
- **Workstream lead:** Vasco (distribution, website, docs, MCP, npm, agent directories, buyer acquisition), running in parallel with Tomás (Marketplace commercial beta). Both are equal co-founders; workstreams are coordination only, not permission boundaries. Either founder may independently authorize work under AGENTS.md.
- **Scope:** Strictly read-only stdio MCP server for discovering CentQuery Direct APIs (`centquery.dev`, `api.centquery.dev`) and the public Marketplace catalog (`marketplace.centquery.dev`). No wallets, no signing, no payments, no new cloud infrastructure, $0 cost.

## 2. Current Implementation (published `v0.1.2`; same five read-only tools)

- `bin/centquery-mcp.mjs` — CLI entrypoint (`centquery-mcp`).
- `src/server.mjs` — Zero-dependency MCP server exposing 5 read-only tools:
  1. `centquery_list_direct_products` (`https://centquery.dev/products/index.json`)
  2. `centquery_list_marketplace_catalog` (`https://marketplace.centquery.dev/api/v1/commercial/catalog`)
  3. `centquery_inspect_gdp_offer` (`https://api.centquery.dev/functions/v1/gdp-paid/release`)
  4. `centquery_inspect_treasury_offer` (`https://api.centquery.dev/functions/v1/us-treasury-paid/release`)
  5. `centquery_health` (`https://api.centquery.dev/health` + `https://marketplace.centquery.dev/health`)
- `server.json` — Official MCP Registry manifest (`dev.centquery/mcp`).
- `test/server.test.mjs` — Offline security, stdio JSON-RPC, and mocked HTTP/fail-closed unit tests.

## 3. Verified State (2026-12-04)

### Offline / Mocked Verification
- `npm test` (`test/server.test.mjs`): **8/8 PASS** (static security checks, zero deps, zero install scripts, no signing primitives, stdio JSON-RPC `initialize`/`ping`/`tools/list`/error paths, mocked `fetch` for all 5 tools, tampered `402` rejection, `404 SALES_PAUSED`, `>64 KiB` fail-closed `RESPONSE_TOO_LARGE`).
- `npm pack` verification: produced `centquery-mcp-0.1.0.tgz` (`5.6 kB` packed / `15.1 kB` unpacked) containing **only 6 files**: `LICENSE`, `package.json`, `server.json`, `README.md`, `bin/centquery-mcp.mjs`, `src/server.mjs`. Extracted tarball binary executed `initialize` and `tools/list` cleanly.

### Live Read-Only Smoke Check (NO wallets, NO signing, NO payments)
- `centquery_list_direct_products` → `200 OK` from `https://centquery.dev/products/index.json`.
- `centquery_list_marketplace_catalog` → `200 OK` from `https://marketplace.centquery.dev/api/v1/commercial/catalog` (`paymentSubmissionEnabled: false`, `itemCount: 0`).
- `centquery_health` → `200 OK` on both `api.centquery.dev/health` and `marketplace.centquery.dev/health`.
- **Live npm & Official MCP Registry verification (2026-12-05):**
  - `npm publish --access public` for `@centquery/mcp@0.1.0` succeeded (`shasum 735d25becc30c56dfea87e0feee4decae40f1664`), `https://registry.npmjs.org/@centquery%2Fmcp/0.1.0` returned `HTTP 200`.
  - Executed `npx -y @centquery/mcp@0.1.0` live with `initialize` + `tools/list`: returned `serverInfo.name = "centquery-mcp"` and all 5 read-only tools.
  - Added single `TXT` record (`ccd7cbcca29b43b8314b55ad916a75a2`, `v=MCPv1; k=ed25519; p=tU5caF+569VC8god1T6erEukOfd26aG/ilpqZaJiDhg=`) on `centquery.dev` in Cloudflare (zone `eee2d446e7945822d4ab8ef30e8711e2`); all 3 pre-existing TXT records (`google-site-verification`, `zoho-verification`, `v=spf1`) preserved untouched.
  - Published `dev.centquery/mcp` version `0.1.0` to `https://registry.modelcontextprotocol.io` via `mcp-publisher login dns` + `mcp-publisher publish`.
  - Ed25519 signing key stored locally outside Git at `~/.config/centquery-mcp-registry/dev.centquery.ed25519.pem` (`0o600`) and backed up to the CentQuery Bitwarden organization (2026-12-05).
  - **Glama:** Verified live at `https://glama.ai/mcp/servers/CentQuery/centquery-mcp` (all 5 tools + `npx -y @centquery/mcp@0.1.0`; currently unclaimed).
  - **x402scan:** Verified and refreshed on 2026-12-06 at `https://www.x402scan.com/server/f8be98e6-3689-40cc-af7f-5f183c8ed214` after PR #154 deployment. Now indexes **2 of 2 resources**: `GET /functions/v1/gdp-paid/release` (`$0.01`) and `GET /functions/v1/us-treasury-paid/release` (`$0.02`).
  - **Gateway OpenAPI & Bazaar audit (`CentQuery/CentQuery` PR #154, merged into `feat/treasury-commercial-data-qa-20261126`):**
    - PR #154 (`https://github.com/CentQuery/CentQuery/pull/154`) marked ready, merged (`41764ed`), and deployed to Cloudflare Worker `centquery-gateway-lab` on 2026-12-06:
      - New version ID: `064e627e-6f96-4f0c-a312-595bdc7db0b7` (10/10 bindings preserved: 7 `secret_text` + 3 `ratelimit`), deployment ID `011cb903-ba66-45d3-912a-2ae5ce06bc20` (rollback target: `59fc246d-958f-4f82-a739-fcdfbbbc49aa`).
    - Unsigned HTTP smoke checks on `https://api.centquery.dev` (zero signing/payments): `/health` `200`, `/.well-known/x402` `200` (both resources), `/openapi.json` `200` (GDP `0.01`, Treasury `0.02`, `founders@centquery.dev`), unsigned GDP `402`, unsigned Treasury `402`.
    - Audited `supabase/functions/gdp-paid/handler.ts` and `supabase/functions/_shared/paid-release/handler.ts`: both **already** register `bazaarResourceServerExtension` and `declareDiscoveryExtension()` from `@x402/extensions/bazaar` (Bazaar kept separate).
  - **Live ecosystem & `centquery.dev` <-> `marketplace.centquery.dev` bridge (2026-12-07):**
    - `https://marketplace.centquery.dev/health` verified live (`HTTP 200`, `mode: "commercial_candidate"`, `paymentSubmissionConfigured: true`, `pilotOnly: false`, release `b51d78ef82c131c7ee0dba8bb15c282a5ef8a2a7`).
    - `https://marketplace.centquery.dev/api/v1/commercial/catalog` verified live (`paymentSubmissionEnabled: true`, 1 dataset listed: *Historical Monthly Top 10 Equity Rankings (2009–2024)*, `0.05 USDC`, CSV, Base mainnet, `platformBps: 500`).
    - `https://api.centquery.dev/.well-known/x402` now advertises 4 live Direct API resources: `gdp-paid/release`, `us-treasury-paid/release`, `eurostat-olives-paid/release`, and `eurostat-olive-climate-paid/release`.
    - Merged `CentQuery/CentQuery` PR #158 (`feat/site-marketplace-bridge-ux` -> `feat/centquery-site-mvp`): added `Marketplace ↗` nav link across all 11 HTML pages, `#marketplace` commercial beta section (95/5 split, Base mainnet), `#agents` + `/docs/#mcp-setup` for `npx -y @centquery/mcp@0.1.0`, and static terminal switcher.
    - Merged `CentQuery/CentQuery` PR #159 (`feat/site-full-audit-fixes` -> `feat/centquery-site-mvp`) & deployed `https://736ae973.centquery-site.pages.dev` (`centquery.dev`):
      - Added missing 4th pricing card (Eurostat × NASA Olive Climate `0.02 USDC`) and updated all stale 2/3 product counts to 4 across `/`, `/pricing/`, `/docs/`, `/docs/buy-gdp/`.
      - Fixed mobile 375px header nav (all 5 links visible) & horizontal overflow, standardized canonical 5-link header, `.header-action`, canonical footer nav, and internal (`→`) vs external (`↗`) arrows across all 11 HTML pages.
      - Fixed product detail single-column hero layout, pointed primary product CTAs to `/docs/buy-gdp/` (keeping `Inspect live 402 (free)` secondary), fixed Treasury `2026` year display in `/products/`, and fixed `/data/` button hierarchy (42/42 tests PASS, 31 allowlisted assets built).
- **Not yet run:**
  - Live `centquery_inspect_gdp_offer` / `centquery_inspect_treasury_offer` calls.

## Current documentation and release handoff (2026-12-14)

- PR #1 (main `ef81ccd557147ac27352c414d04370dd1a93578f`) corrected the obsolete checkout-disabled README. The MCP remains read-only, with commercial wallet authentication, orders, x402 authorization and recovery documented as separate API operations. Marketplace source reviewed at `73f04a5e5a9208590eda5fe7b55e592b555033e5`; no new live payment or login tests.
- PR #2 merged into main `d370d64c5a34ac04088f5113ba735d51e4c0b0e8`, exact tree `4e59888cd76123219bcd6fb5ddc0e89f088de988` matching validated candidate `541f4cf91dc3ecd2559ad2640df10b8346c198d3`. Patch aligns version metadata and README; no tool behavior, permissions or dependency changes.
- Local operator evidence: Node 22.23.0, npm 10.9.8; 8/8 offline tests passed, exact six-file npm pack allowlist and extracted stdio initialize/tools/list passed. Tarball SHA-256 `295b14c259e4e04c83717951cd424f8ec4189d7738475a6556ffb598ed6c9521`. npm publish succeeded with 2FA; public npm view returned 0.1.1 and local-vs-remote SHA-512 comparison passed. SHA-512 integrity `sha512-TPppoeKkfxyoMHBNY2wbJottUgiJ4fizYfO0jzVnjiQ5L8OYsXOR4IkK9OuYM9oPQPGrRpTkOQfwNWSj+wpUNw==`.
- Official publisher validated packaged server.json, existing DNS identity authenticated, and operator terminal confirmed successful publication of `dev.centquery/mcp@0.1.1` to the official registry. No DNS changes or new credentials. No private key recorded here.
- Public registry readback and Glama refresh are not independently confirmed: direct web requests unavailable in this session. Next verify public registry response, installed npm smoke and Glama listing/version; then audit directory scoring criteria. No payment, deployment or infrastructure change. Prior v0.1.0 results above are historical.

- Glama ownership setup: add root `glama.json` with verified GitHub administrator `Tomashcv` following the organization claim dialog. Vasco's GitHub handle must be independently confirmed before adding it. Claim completion and repository sync remain unverified. No package or runtime changes.

## Glama evaluation and 0.1.2 candidate (2026-12-14)

- Operator evidence: verified author, updated listing, synchronized repository, successful Glama build `01a2763d-0680-71eb-9e69-927b8ae904b1` at commit `ef3d7832bf6baa94e3d35f01111c04fec8c339f3` (16.7 seconds, Node 24, 8/8 offline tests, initialize and tools/list with all five tools). First Glama release 0.1.1 published; Discovery Score 33% to 67%; TDQS average 3.5/5, Marketplace 3.1, Health 3.2, Direct Products 3.4, GDP 3.6, Treasury 4.2. These are operator screenshots, not independent tool-call verification. Remaining usage/related-server signals and maintenance rating B are not artificially manipulated.
- Candidate 0.1.2: improved tool descriptions and usage routing; read-only/open-world annotations; response schemas and matching structuredContent for MCP 2025-06-18; negotiation preserves text-only 2024-11-05 clients and annotations for 2025-03-26. Invalid arguments rejected before fetch. Modern execution errors returned with isError; existing legacy error behavior retained. Existing HTTP allowlist, response/time bounds, pinned x402 checks, five tools and zero runtime dependencies unchanged. No external API or payment mutations. Upstream variable payload fields deliberately remain flexible rather than inventing a contract.
- New offline tests cover negotiation, actual response/schema parity, partial health, paused offers, errors and invalid inputs. Candidate tests and pack have not yet been executed; verify on local host, then Glama build and actual TDQS reevaluation before claiming improvement. No npm/registry/Glama 0.1.2 release performed. Published baseline remains 0.1.1. Goal >=4.5/5 is aspirational, not a measured result.

## 0.1.2 release results and 0.1.3 security release candidate (2026-12-14)

- PR #5 merged to main f2363e3ddb4aa4bb5419ec82c3ec8d4368f2c5de, exact validated tree 54b6f6271aecfe104710f5059bc4c254732b41c5. Operator evidence: 11/11 offline tests, six-file pack and extracted negotiation smoke for all three protocol versions, SHA-256 609cfe6e902f02613237a58675109b879a107b1478ecce0228fcfea6e15bcc0d. npm public readback integrity matched; official registry publication confirmed by operator. Glama 0.1.2 release screenshots: 92% Discovery, 4.7/5 TDQS, all five A, active usage. VerifyMCP 66/100, tool coverage/safety 100, supply chain 50 (malware scan unavailable), provenance 45 (no attestation), schema 85, stability 30, capabilities 60. No evidence of malware detection. No paid boost.
- Operator live package smoke: 5/5 tool responses; seven Marketplace listings, checkout enabled, GDP/Treasury returned SALES_PAUSED initially. Subsequent operator HTTP probe confirms all four Core offers HTTP 402 after Core reopen; no signed payment or settlement verified. No changes to Core or Marketplace in this task.
- Operator npm screenshot shows OIDC trusted publisher pending validation, CentQuery/centquery-mcp, publish.yml, npm-release, both direct and staged permissions. Deadline 2026-12-16 22:47 UTC. Recommend restricting to stage-only and main-only GitHub environment; operator must verify settings. No long-lived npm token.
- Candidate 0.1.3 adds SECURITY.md and CHANGELOG.md to package, offline CI (Node 20/22/24), main-only manual staging workflow using pinned official Actions and npm 11.15.0, packed-artifact allowlist and stdio compatibility check. Requires explicit npm 2FA approval after staging. No changes to tool definitions or implementation except server version; no dependencies, signing, wallet or payment behavior changes. Candidate not tested, merged, staged or published. GitHub environment and private vulnerability reporting require operator configuration. Confirm actual provenance after approval; do not claim a score improvement or retroactive attestation for 0.1.2.

## 4. Next Distribution Steps

1. **60s demo & outreach campaign:** Target 50 external MCP installs, 10 user conversations, 5 external buyers, 2 repeat buyers (€0 budget). Track metrics using existing endpoints (`https://api.npmjs.org/downloads/point/last-week/@centquery/mcp`, x402scan server page, and existing gateway/Supabase buyer counts — no new dashboard).
2. **Core follow-up (`CentQuery/CentQuery`):**
   - `feat/site-marketplace-bridge-ux` merged via PR #158 into `feat/centquery-site-mvp`.
   - Bazaar remains separate (already wired in Edge Function handlers; triggers automatically after a settled CDP Facilitator payment).
3. *(Optional)* Claim `https://glama.ai/mcp/servers/CentQuery/centquery-mcp` on Glama.

## 5. Governance handoff (2026-12-05)

- Equal co-founder authority recorded in `AGENTS.md`. Vasco may authorize and carry out production discovery changes without obtaining Tomás's additional approval. Technical checks, existing read-only MCP scope, and safeguards remain unchanged.
- PR #154 remains a separate code change; this governance update does not attest to an independent code review or deployment. No payment, DNS or cloud changes were performed for this governance update.

## Analytics discovery 0.1.4 candidate (2026-12-15)

- Core six-offer release completed (Core context commit 0dfce52): four Data + six Tools live; exact production API/Pages/custom-domain catalog and 24 contracts parity verified by operator. No additional real payment or authenticated recovery evidence for new offers.
- Candidate adds two read-only MCP functions: list live published analytics catalog and retrieve one of four contract documents by published ID and contract kind. Catalog and fixed path validation prevent arbitrary URL fetches; all requests are GET, redirect-disabled, 15s timeout and 64 KiB per response. No user dataset upload, POST, payment, wallet, signing or dependencies. Preserve five existing functions and protocol negotiation. Update package/manifest/runtime to 0.1.4, docs, changelog, and packed release workflow expected count to seven. Add tests for six/current/future/empty catalog, all contract kinds, rejected paths and invalid arguments, upstream failure and legacy/structured compatibility.
- Candidate tests, actual npm pack, live smoke, CI, merge, npm publication, official registry and Glama refresh pending. Repository main 0.1.3 source is not proof of npm publication; verify current public version before staging 0.1.4. No private operational data, credentials or paid actions required.

- 2026-12-15: operator validated 0.1.4 candidate `bbf7dfa198e46c1f217a0dc0eb1c9c040c6f50bd` on Node 22.23.0/npm 10.9.8: 16/16 offline tests, 8-file npm pack allowlist, extracted stdio negotiation on all three supported protocols, live GET discovery of six published Analytics APIs and 8/8 contracts for Cross-Dataset Intelligence/Forecasting. Tarball 11.9 kB, SHA-256 `ad6192c79f22e6a12b9441f73a7095816c3e8031ea9d02e88816b4d3e953da07`, npm shasum `8b4b0ac7db1e842e203642c1b167f35d9fff63ca`; local evidence retained by operator. Independently verified GitHub Actions run 49575888482 successful on Node 20/22/24 and PR #7 clean. Squash merged `2ad1f14cfd9628aa41a3bcabd9fb4e8a6bcc7f50`; tree `df28c3179320aa094e95fb3ec14f305988598f08` exactly equals tested candidate. No payment, npm staging/publication, official registry or Glama update yet. Next use existing main-only Stage npm release workflow for 0.1.4, approve via npm 2FA, verify public artifact integrity and live stdio smoke, publish packaged server.json to official MCP registry and sync Glama. Context-only follow-up is outside npm pack allowlist; verify release bytes before distribution.

- 2026-12-15: operator completed npm 0.1.4 staged release via GitHub Actions trusted automation. Initial workflow input `v0.1.4` rejected; corrected version succeeded. Staged archive SHA-1 `5d81cbd379af13e57142a51502e983b087d8dda0`; differs from local npm 10 pack but operator compared all eight extracted files byte-for-byte, identical. Approved through npm personal authentication/2FA; initial public read returned 404, subsequent prefer-online read confirmed latest 0.1.4, same SHA-1, eight files, integrity `sha512-hgJcmYong3fYa2CGdO0X+yLhZqOAiV1VgCi/KSmKuVYewbAVT/vPffUetnTERxFVIngA982fCt+qoAQJINCw7g==`, registry signature and SLSA v1 provenance attestation metadata present (not independently cryptographically verified). Public archive downloaded and SHA-1 verified. Operator used existing mcp-publisher and existing DNS Ed25519 identity; successful login and publication of `dev.centquery/mcp@0.1.4` to official registry confirmed by CLI. No DNS changes, secrets recorded, new payments or runtime modifications. Pending public registry readback, public installed-package smoke, Glama sync/release and score verification; then commercial distribution and directory coverage audit. No need to republish npm or official registry unless evidence of a separate issue. Local evidence retained by operator.

- 2026-12-15 15:56 UTC: operator public readback from official MCP Registry confirmed `dev.centquery/mcp@0.1.4` active and isLatest=true, published 15:55:21.947585 UTC, npm package/version and stdio transport correct. Public `npx --yes @centquery/mcp@0.1.4` initialize and tools/list smoke verified version and all seven function names. This is public installation/discovery metadata verification, not a new live tools/call or paid execution test. No new payments. npm and official registry distribution complete; Glama sync/release and score checks remain pending, followed by x402 directory coverage and commercial outreach. No additional code release required for this step.

- 2026-12-15: operator pinned Glama build to validated main merge `2ad1f14cfd9628aa41a3bcabd9fb4e8a6bcc7f50`, reported successful build (test page `01a27a70-db01-7a1c-9894-2aacf15e8e08`) and subsequently reported release complete. Glama public version and new scores not independently verified. Next commercial distribution: check existing x402scan service before adding missing resources; submit custom-domain Core service to x402 List if not listed, with valid unsigned POST examples for analytics probes where supported; submit npm stdio MCP to Awesome MCP Servers free tier, let PulseMCP ingest official Registry; audit Bazaar discovery metadata before any payment. No new code, paid promotion, settlement, or external directory submission performed in this step.
