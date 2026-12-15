import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import {
  ANALYTICS_CATALOG_URL,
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
    'centquery_list_analytics_tools',
    'centquery_get_tool_contract',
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
  assert.equal(TOOLS.length, 7);
});


test('protocol negotiation exposes only supported metadata and keeps legacy JSON text', async () => {
  for (const [requested, expected] of [
    ['2024-11-05', '2024-11-05'],
    ['2025-03-26', '2025-03-26'],
    ['2025-06-18', '2025-06-18'],
    ['2025-11-25', '2025-06-18'],
  ]) {
    const replies = [];
    const handle = createRequestHandler((m) => replies.push(m), async () =>
      makeResponse({ body: { v: 1, rows: [] } }));
    await handle({ id: 1, method: 'initialize', params: { protocolVersion: requested } });
    await handle({ id: 2, method: 'tools/list' });
    await handle({ id: 3, method: 'tools/call', params: { name: 'centquery_list_direct_products', arguments: {} } });
    assert.equal(replies[0].result.protocolVersion, expected);
    for (const tool of replies[1].result.tools) {
      assert.equal('annotations' in tool, expected !== '2024-11-05');
      assert.equal('outputSchema' in tool, expected === '2025-06-18');
      if (tool.annotations) {
        assert.equal(tool.annotations.readOnlyHint, true);
        assert.equal(tool.annotations.openWorldHint, true);
        assert.equal(tool.annotations.destructiveHint, false);
        assert.equal(tool.annotations.idempotentHint, true);
      }
    }
    const result = replies[2].result;
    const parsed = JSON.parse(result.content[0].text);
    assert.deepEqual(parsed.data, { v: 1, rows: [] });
    if (expected === '2025-06-18') assert.deepEqual(result.structuredContent, parsed);
    else assert.equal('structuredContent' in result, false);
  }
});

// Check the deliberately small JSON Schema subset used by this server against
// representative returned values, without adding a runtime or test dependency.
function matches(schema, value) {
  if ('const' in schema && !Object.is(schema.const, value)) return false;
  if (schema.enum && !schema.enum.includes(value)) return false;
  const types = { object: value !== null && typeof value === 'object' && !Array.isArray(value),
    array: Array.isArray(value), string: typeof value === 'string',
    boolean: typeof value === 'boolean', integer: Number.isInteger(value), null: value === null };
  if (schema.type && ![schema.type].flat().some((type) => types[type])) return false;
  if ('minimum' in schema && value < schema.minimum) return false;
  if (schema.required && !schema.required.every((k) => Object.hasOwn(value, k))) return false;
  if (schema.properties && !Object.entries(schema.properties).every(([k, sub]) =>
    !Object.hasOwn(value, k) || matches(sub, value[k]))) return false;
  if (schema.additionalProperties === false && !Object.keys(value).every((k) =>
    Object.hasOwn(schema.properties, k))) return false;
  if (schema.items && !value.every((item) => matches(schema.items, item))) return false;
  if (schema.oneOf && schema.oneOf.filter((sub) => matches(sub, value)).length !== 1) return false;
  if (schema.anyOf && !schema.anyOf.some((sub) => matches(sub, value))) return false;
  if (schema.not && matches(schema.not, value)) return false;
  return true;
}

test('modern tool outputs match advertised schemas including pause and partial health failures', async () => {
  const cases = [
    ['centquery_list_direct_products', async () => makeResponse({ body: { v: 1, rows: [] } })],
    ['centquery_list_marketplace_catalog', async () => makeResponse({ body: { items: [{ id: 'listing' }], paymentSubmissionEnabled: true } })],
    ['centquery_list_marketplace_catalog', async () => makeResponse({ body: { items: [], paymentSubmissionEnabled: false } })],
    ['centquery_inspect_gdp_offer', async () => makeResponse({ status: 402, headers: { 'payment-required': encodeChallenge(GDP_URL, '10000') } })],
    ['centquery_inspect_treasury_offer', async () => makeResponse({ status: 402, headers: { 'payment-required': encodeChallenge(TREASURY_URL, '20000') } })],
    ['centquery_inspect_gdp_offer', async () => makeResponse({ status: 404 })],
    ['centquery_inspect_treasury_offer', async () => makeResponse({ status: 404 })],
    ['centquery_health', async (url) => {
      if (url === API_HEALTH_URL) return makeResponse({ status: 200, body: { ready: true } });
      throw new Error('ECONNREFUSED');
    }],
    ['centquery_health', async () => makeResponse({ status: 503, body: 'unavailable' })],
  ];
  for (const [name, fetchImpl] of cases) {
    const replies = [];
    const handle = createRequestHandler((m) => replies.push(m), fetchImpl);
    await handle({ id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18' } });
    await handle({ id: 2, method: 'tools/list' });
    await handle({ id: 3, method: 'tools/call', params: { name, arguments: {} } });
    const schema = replies[1].result.tools.find((tool) => tool.name === name).outputSchema;
    const result = replies[2].result;
    assert.equal(result.isError, undefined, name);
    assert.deepEqual(result.structuredContent, JSON.parse(result.content[0].text), name);
    assert.ok(matches(schema, result.structuredContent), name);
    assert.equal(matches(schema, {}), false, name);
  }
});

test('rejects invalid arguments before any HTTP request and reports modern tool execution errors', async () => {
  let calls = 0;
  const replies = [];
  const handle = createRequestHandler((m) => replies.push(m), async () => {
    calls++;
    throw new Error('NETWORK_FAILURE');
  });
  await handle({ id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18' } });
  for (const args of [{ url: 'https://example.com' }, null, [], 'invalid']) {
    await handle({ id: 2, method: 'tools/call', params: { name: 'centquery_list_direct_products', arguments: args } });
    assert.equal(replies.at(-1).error.code, -32602);
  }
  assert.equal(calls, 0);
  await handle({ id: 3, method: 'tools/call', params: { name: 'centquery_list_direct_products', arguments: {} } });
  assert.equal(calls, 1);
  assert.equal(replies.at(-1).result.isError, true);
  assert.equal(replies.at(-1).result.structuredContent, undefined);
  assert.match(replies.at(-1).result.content[0].text, /NETWORK_FAILURE/);
});


const analyticsSlugs = ['dataset-profiler', 'data-quality-inspector', 'time-series-analytics',
  'economic-comparator', 'cross-dataset-intelligence', 'forecasting'];
function analyticsEntry(slug, amount = '5000') {
  const dir = '/tools/' + slug + '/v1/';
  return { id: 'tool-' + slug + '-v1', title: slug, description: 'Analytics', tool_version: '1.0.0',
    method: 'POST', url: 'https://api.centquery.dev/functions/v1/tools/' + slug + '/v1',
    price: { amount_atomic: amount, currency: 'USDC', network: 'eip155:8453' },
    contracts: { openapi: dir + 'openapi.json', input_schema: dir + 'input.schema.json',
      output_schema: dir + 'output.schema.json', buyer_guide: dir + 'buyer.json' } };
}
const analyticsFixture = (tools = analyticsSlugs.map((s, i) => analyticsEntry(s, i < 4 ? '5000' : '10000'))) =>
  ({ schema_version: 'centquery.tools.catalog.v1', tools });

test('analytics catalog discovers six tools and future published entries using only bounded GET', async () => {
  for (const body of [analyticsFixture(), analyticsFixture([]), analyticsFixture([analyticsEntry('future-tool')])]) {
    const result = await runTool('centquery_list_analytics_tools', async (url, opts) => {
      assert.equal(url, ANALYTICS_CATALOG_URL);
      assert.equal(opts.method, 'GET');
      assert.equal(opts.redirect, 'error');
      assert.ok(opts.signal instanceof AbortSignal);
      assert.equal(opts.body, undefined);
      assert.equal(opts.headers, undefined);
      return makeResponse({ body });
    });
    assert.equal(result.itemCount, body.tools.length);
    assert.deepEqual(result.tools, body.tools);
    assert.ok(matches(TOOLS.find(t => t.name === 'centquery_list_analytics_tools').outputSchema, result));
  }
});

test('analytics contract fetches four exact contract types from a fixed origin', async () => {
  const entry = analyticsEntry('forecasting', '10000');
  const docs = {
    openapi: { openapi: '3.1.0', paths: { [new URL(entry.url).pathname]: { post: {} } } },
    input_schema: { $ref: '#/$defs/input', $defs: { input: {} } },
    output_schema: { $ref: '#/$defs/output', $defs: { output: {} } },
    buyer_guide: { schema_version: 'centquery.tools.buyer.v1', id: entry.id, preview: false, execution_listed: true },
  };
  for (const [contract, document] of Object.entries(docs)) {
    const seen = [];
    const result = await runTool('centquery_get_tool_contract', async (url, opts) => {
      seen.push(url);
      assert.equal(opts.method, 'GET');
      assert.equal(opts.redirect, 'error');
      assert.equal(opts.body, undefined);
      assert.equal(opts.headers, undefined);
      return makeResponse({ body: url === ANALYTICS_CATALOG_URL ? analyticsFixture([entry]) : document });
    }, { tool_id: entry.id, contract });
    assert.deepEqual(seen, [ANALYTICS_CATALOG_URL, 'https://api.centquery.dev' + entry.contracts[contract]]);
    assert.deepEqual(result.document, document);
    assert.ok(matches(TOOLS.find(t => t.name === 'centquery_get_tool_contract').outputSchema, result));
  }
});

test('analytics rejects arbitrary URLs, traversal, missing and additional arguments before HTTP', async () => {
  let calls = 0;
  const replies = [];
  const handle = createRequestHandler(m => replies.push(m), async () => { calls++; throw Error('unexpected'); });
  const valid = { tool_id: 'tool-forecasting-v1', contract: 'input_schema' };
  for (const args of [undefined, null, {}, [], {...valid, url: 'https://example.com'},
    {...valid, tool_id: 'tool-../forecasting-v1'}, {...valid, tool_id: 'https://example.com'}, {...valid, tool_id: 'tool-forecasting-v1\n'},
    {...valid, tool_id: 'tool-' + 'a'.repeat(100) + '-v1'}, {...valid, contract: '__proto__'},
    {...valid, contract: '../buyer.json'}]) {
    await handle({ id: 1, method: 'tools/call', params: { name: 'centquery_get_tool_contract', arguments: args } });
    assert.equal(replies.at(-1).error.code, -32602);
  }
  assert.equal(calls, 0);
  await assert.rejects(runTool('centquery_get_tool_contract', async () => { calls++; }, {}), /INVALID_ARGUMENTS/);
  assert.equal(calls, 0);
});

test('analytics fails closed on tampered routes, duplicate IDs, malformed metadata, unavailable and oversized documents', async () => {
  const entry = analyticsEntry('forecasting');
  for (const body of [
    {}, analyticsFixture([entry, entry]),
    analyticsFixture([{...entry, url: 'https://example.com'}]),
    analyticsFixture([{...entry, contracts: {...entry.contracts, input_schema: '//example.com/a'}}]),
    analyticsFixture([{...entry, price: {amount_atomic: 1}}]),
  ]) {
    await assert.rejects(runTool('centquery_list_analytics_tools', async () => makeResponse({body})));
  }
  const args = {tool_id: entry.id, contract: 'input_schema'};
  let calls = 0;
  await assert.rejects(runTool('centquery_get_tool_contract', async () => {
    calls++; return makeResponse({body: analyticsFixture([])});
  }, args), /TOOL_NOT_PUBLISHED/);
  assert.equal(calls, 1);
  for (const res of [
    {status: 404}, {body: 'not JSON'}, {body: []},
    {body: {$ref: '#/$defs/output', $defs: {}}},
    {body: 'x'.repeat(65_537)},
  ]) {
    await assert.rejects(runTool('centquery_get_tool_contract', async url =>
      makeResponse(url === ANALYTICS_CATALOG_URL ? {body: analyticsFixture([entry])} : res), args));
  }
});

test('analytics MCP contract preserves text/structured compatibility across protocols', async () => {
  const entry = analyticsEntry('forecasting');
  for (const protocolVersion of ['2024-11-05', '2025-03-26', '2025-06-18']) {
    const replies = [];
    const handle = createRequestHandler(m => replies.push(m), async url => makeResponse({
      body: url === ANALYTICS_CATALOG_URL ? analyticsFixture([entry]) :
        {$ref: '#/$defs/input', $defs: {input: {}}},
    }));
    await handle({id: 1, method: 'initialize', params: {protocolVersion}});
    await handle({id: 2, method: 'tools/list'});
    await handle({id: 3, method: 'tools/call', params: {
      name: 'centquery_get_tool_contract', arguments: {tool_id: entry.id, contract: 'input_schema'},
    }});
    const tool = replies[1].result.tools.find(t => t.name === 'centquery_get_tool_contract');
    assert.deepEqual(tool.inputSchema.required, ['tool_id', 'contract']);
    const result = replies[2].result;
    assert.equal(result.isError, undefined);
    const parsed = JSON.parse(result.content[0].text);
    assert.equal(parsed.toolId, entry.id);
    if (protocolVersion === '2025-06-18') {
      assert.deepEqual(result.structuredContent, parsed);
      assert.ok(matches(tool.outputSchema, parsed));
    } else assert.equal('structuredContent' in result, false);
  }
});
