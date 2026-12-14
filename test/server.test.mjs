import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import {
  API_HEALTH_URL,
  DIRECT_PRODUCTS_URL,
  GDP_URL,
  MARKETPLACE_CATALOG_URL,
  MARKETPLACE_HEALTH_URL,
  TOOLS,
  TREASURY_URL,
  createRequestHandler,
  runTool,
} from '../src/server.mjs';

function makeResponse({ status = 200, body = '', headers = {} }) {
  const headerMap = new Map(Object.entries(headers).map(([k, v]) => [k.toLowerCase(), v]));
  return {
    status,
    headers: {
      get(name) {
        return headerMap.get(name.toLowerCase()) ?? null;
      },
    },
    async text() {
      return typeof body === 'string' ? body : JSON.stringify(body);
    },
  };
}

function encodeChallenge(url, amount, overrides = {}) {
  const payload = {
    x402Version: 2,
    resource: { url },
    accepts: [
      {
        scheme: 'exact',
        network: 'eip155:8453',
        asset: '0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913',
        payTo: '0x136788d7017e61f6ccac338979a2b0aee86ec69a',
        amount,
        ...overrides,
      },
    ],
  };
  return Buffer.from(JSON.stringify(payload), 'utf8').toString('base64');
}

test('static security: zero dependencies, no install scripts, no signing or execution primitives', () => {
  const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
  assert.deepEqual(pkg.dependencies, {});
  assert.equal(pkg.mcpName, 'dev.centquery/mcp');
  for (const hook of ['preinstall', 'install', 'postinstall']) {
    assert.equal(pkg.scripts?.[hook], undefined, `forbidden script ${hook}`);
  }

  for (const rel of ['../src/server.mjs', '../bin/centquery-mcp.mjs']) {
    const src = readFileSync(new URL(rel, import.meta.url), 'utf8');
    assert.doesNotMatch(src, /PRIVATE_KEY|PAYMENT-SIGNATURE|child_process|\beval\s*\(|new Function/i, rel);
  }
});

test('stdio binary handles initialize, ping, tools/list, and invalid inputs offline', () => {
  const binPath = new URL('../bin/centquery-mcp.mjs', import.meta.url).pathname;
  const input = [
    JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'initialize' }),
    JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' }),
    JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'ping' }),
    JSON.stringify({ jsonrpc: '2.0', id: 3, method: 'tools/list' }),
    JSON.stringify({ jsonrpc: '2.0', id: 4, method: 'unknown/method' }),
    '{not-json',
  ].join('\n') + '\n';

  const res = spawnSync(process.execPath, [binPath], { input, encoding: 'utf8', timeout: 15_000 });
  assert.equal(res.status, 0, res.stderr);

  const lines = res.stdout.trim().split('\n').map((l) => JSON.parse(l));
  assert.equal(lines.length, 5);
  assert.equal(lines[0].result.serverInfo.name, 'centquery-mcp');
  const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
  const manifest = JSON.parse(readFileSync(new URL('../server.json', import.meta.url), 'utf8'));
  assert.equal(lines[0].result.serverInfo.version, pkg.version);
  assert.equal(manifest.version, pkg.version);
  assert.equal(manifest.packages[0].version, pkg.version);
  assert.deepEqual(lines[1].result, {});
  assert.deepEqual(lines[2].result.tools.map((t) => t.name), [
    'centquery_list_direct_products',
    'centquery_list_marketplace_catalog',
    'centquery_inspect_gdp_offer',
    'centquery_inspect_treasury_offer',
    'centquery_health',
  ]);
  assert.equal(lines[3].error.code, -32601);
  assert.equal(lines[4].error.code, -32700);
});

test('centquery_list_direct_products fetches compact index with redirect:error', async () => {
  const seen = [];
  const fakeFetch = async (url, opts) => {
    seen.push({ url, opts });
    return makeResponse({ status: 200, body: { v: 1, rows: [['gdp'], ['treasury']] } });
  };
  const out = await runTool('centquery_list_direct_products', fakeFetch);
  assert.equal(seen.length, 1);
  assert.equal(seen[0].url, DIRECT_PRODUCTS_URL);
  assert.equal(seen[0].opts.method, 'GET');
  assert.equal(seen[0].opts.redirect, 'error');
  assert.equal(out.source, 'direct_apis');
  assert.equal(out.data.rows.length, 2);
});

test('centquery_list_marketplace_catalog reports read-only vs enabled checkout honestly', async () => {
  const disabled = await runTool('centquery_list_marketplace_catalog', async (url) => {
    assert.equal(url, MARKETPLACE_CATALOG_URL);
    return makeResponse({ status: 200, body: { items: [], paymentSubmissionEnabled: false } });
  });
  assert.equal(disabled.paymentSubmissionEnabled, false);
  assert.match(disabled.statusNote, /NOT active yet/);

  const enabled = await runTool('centquery_list_marketplace_catalog', async () =>
    makeResponse({ status: 200, body: { items: [{ id: 'offer-1' }], paymentSubmissionEnabled: true } }),
  );
  assert.equal(enabled.paymentSubmissionEnabled, true);
  assert.equal(enabled.itemCount, 1);
  assert.match(enabled.statusNote, /Commercial checkout enabled/);
});

test('inspect tools verify valid 402, handle 404 SALES_PAUSED, and reject tampered terms', async () => {
  const gdpOk = await runTool('centquery_inspect_gdp_offer', async (url) => {
    assert.equal(url, GDP_URL);
    return makeResponse({ status: 402, headers: { 'payment-required': encodeChallenge(GDP_URL, '10000') } });
  });
  assert.equal(gdpOk.status, 'OFFER_AVAILABLE_UNSIGNED');
  assert.equal(gdpOk.offer.amount, '10000');

  const treasuryPaused = await runTool('centquery_inspect_treasury_offer', async (url) => {
    assert.equal(url, TREASURY_URL);
    return makeResponse({ status: 404, body: { error: 'Paused' } });
  });
  assert.equal(treasuryPaused.status, 'SALES_PAUSED');
  assert.equal(treasuryPaused.httpStatus, 404);

  await assert.rejects(
    runTool('centquery_inspect_gdp_offer', async () =>
      makeResponse({
        status: 402,
        headers: { 'payment-required': encodeChallenge(GDP_URL, '10000', { payTo: '0x000000000000000000000000000000000000dead' }) },
      }),
    ),
    /PAYTO_MISMATCH/,
  );

  await assert.rejects(
    runTool('centquery_inspect_treasury_offer', async () =>
      makeResponse({
        status: 402,
        headers: { 'payment-required': encodeChallenge(TREASURY_URL, '99999') },
      }),
    ),
    /AMOUNT_MISMATCH/,
  );
});

test('centquery_health checks both hosts and handles partial failure gracefully', async () => {
  const out = await runTool('centquery_health', async (url) => {
    if (url === API_HEALTH_URL) return makeResponse({ status: 200, body: { status: 'configured' } });
    if (url === MARKETPLACE_HEALTH_URL) throw new Error('ECONNREFUSED');
    throw new Error('Unexpected URL');
  });
  assert.equal(out.directApi.ok, true);
  assert.equal(out.directApi.status, 200);
  assert.equal(out.marketplace.ok, false);
  assert.equal(out.marketplace.error, 'ECONNREFUSED');
});

test('oversized response (>64 KiB) fails closed with RESPONSE_TOO_LARGE', async () => {
  const huge = 'x'.repeat(65_537);
  await assert.rejects(
    runTool('centquery_list_direct_products', async () => makeResponse({ status: 200, body: huge })),
    /RESPONSE_TOO_LARGE/,
  );
});

test('createRequestHandler returns tool error for unknown tool', async () => {
  const replies = [];
  const handle = createRequestHandler((m) => replies.push(m));
  await handle({ jsonrpc: '2.0', id: 9, method: 'tools/call', params: { name: 'nonexistent' } });
  assert.equal(replies.length, 1);
  assert.equal(replies[0].error.code, -32000);
  assert.match(replies[0].error.message, /Unknown tool/);
  assert.equal(TOOLS.length, 5);
});
