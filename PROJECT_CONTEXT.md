# CentQuery MCP — Project Context / Source of Truth

Last updated: 2026-12-04. Public repository (`CentQuery/centquery-mcp`).

## 1. Purpose & Ownership

- **Package:** `@centquery/mcp` (`mcpName: dev.centquery/mcp`, version `0.1.0`).
- **Owner:** Vasco (distribution, website, docs, MCP, npm, agent directories, buyer acquisition), running in parallel with Tomás (Marketplace commercial beta in `CentQuery/centquery-marketplace`).
- **Scope:** Strictly read-only stdio MCP server for discovering CentQuery Direct APIs (`centquery.dev`, `api.centquery.dev`) and the public Marketplace catalog (`marketplace.centquery.dev`). No wallets, no signing, no payments, no new cloud infrastructure, $0 cost.

## 2. Current Implementation (`v0.1.0`)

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
  - **x402scan:** Verified and refreshed at `https://www.x402scan.com/server/f8be98e6-3689-40cc-af7f-5f183c8ed214`. Server description updated to GDP + Treasury, but `api.centquery.dev` OpenAPI discovery currently registers 1 resource (`GET /functions/v1/gdp-paid/release`) and warns to add `info.contact.email`.
- **Not yet run:**
  - Live `centquery_inspect_gdp_offer` / `centquery_inspect_treasury_offer` calls.

## 4. Next Distribution Steps

1. **60s demo & outreach campaign:** Target 50 external MCP installs, 10 user conversations, 5 external buyers, 2 repeat buyers (€0 budget).
2. **Coordinate with Tomás (`api.centquery.dev`):**
   - Check why `api.centquery.dev` OpenAPI discovery only exposes `gdp-paid/release` (missing `us-treasury-paid/release`) and add `info.contact.email` so x402scan verifies ownership and indexes both endpoints.
   - Add `extensions.bazaar` (`declareDiscoveryExtension()`) in `402` responses for Coinbase Bazaar indexing.
3. **Website sync (`CentQuery/CentQuery` branch `feat/site-marketplace-bridge-ux`):** Ready for Tomás to review/merge (`#mcp-setup` and `#agents` updated to `npx -y @centquery/mcp@0.1.0`).
4. *(Optional)* Claim `https://glama.ai/mcp/servers/CentQuery/centquery-mcp` on Glama.
