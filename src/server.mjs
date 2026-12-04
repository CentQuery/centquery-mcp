/**
 * CentQuery read-only MCP server (Node.js >= 20, zero dependencies).
 * Discovers CentQuery Direct APIs and Marketplace public catalog and inspects
 * live unsigned HTTP 402 terms without wallets, signing, or payment execution.
 */
import assert from 'node:assert/strict';
import { createInterface } from 'node:readline';
import { stdin, stdout } from 'node:process';

export const DIRECT_PRODUCTS_URL = 'https://centquery.dev/products/index.json';
export const MARKETPLACE_CATALOG_URL = 'https://marketplace.centquery.dev/api/v1/commercial/catalog';
export const GDP_URL = 'https://api.centquery.dev/functions/v1/gdp-paid/release';
export const TREASURY_URL = 'https://api.centquery.dev/functions/v1/us-treasury-paid/release';
export const API_HEALTH_URL = 'https://api.centquery.dev/health';
export const MARKETPLACE_HEALTH_URL = 'https://marketplace.centquery.dev/health';

const MAX_RESPONSE_BYTES = 65_536;
const REQUEST_TIMEOUT_MS = 15_000;

const BASE_MAINNET_EXPECTED = Object.freeze({
  network: 'eip155:8453',
  asset: '0x833589fcd6edb6e08f4c7c32d4f71b54bda02913',
  payTo: '0x136788d7017e61f6ccac338979a2b0aee86ec69a',
});

const GDP_EXPECTED = Object.freeze({ ...BASE_MAINNET_EXPECTED, amount: '10000' });
const TREASURY_EXPECTED = Object.freeze({ ...BASE_MAINNET_EXPECTED, amount: '20000' });

export const TOOLS = Object.freeze([
  {
    name: 'centquery_list_direct_products',
    description: 'Fetch the compact read-only CentQuery Direct APIs product index from centquery.dev.',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
  },
  {
    name: 'centquery_list_marketplace_catalog',
    description: 'Fetch the public read-only CentQuery Marketplace catalog from marketplace.centquery.dev (reports commercial checkout availability honestly).',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
  },
  {
    name: 'centquery_inspect_gdp_offer',
    description: 'Inspect the live unsigned HTTP 402 GDP offer on Base mainnet (0.01 USDC, never signs or pays).',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
  },
  {
    name: 'centquery_inspect_treasury_offer',
    description: 'Inspect the live unsigned HTTP 402 U.S. Treasury offer on Base mainnet (0.02 USDC, never signs or pays).',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
  },
  {
    name: 'centquery_health',
    description: 'Check readiness of api.centquery.dev and marketplace.centquery.dev (/health).',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
  },
]);

/**
 * Perform a bounded, redirect-disabled read-only GET request.
 */
async function safeFetchResponse(url, fetchImpl = fetch, maxBytes = MAX_RESPONSE_BYTES) {
  const res = await fetchImpl(url, {
    method: 'GET',
    redirect: 'error',
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  });
  const text = await readBoundedText(res, maxBytes);
  return { status: res.status, headers: res.headers, text };
}

async function readBoundedText(res, maxBytes) {
  if (!res.body || typeof res.body.getReader !== 'function') {
    const text = await res.text();
    if (Buffer.byteLength(text, 'utf8') > maxBytes) {
      throw new Error('RESPONSE_TOO_LARGE');
    }
    return text;
  }

  const reader = res.body.getReader();
  const chunks = [];
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (value) {
        total += value.byteLength;
        if (total > maxBytes) {
          await reader.cancel().catch(() => {});
          throw new Error('RESPONSE_TOO_LARGE');
        }
        chunks.push(value);
      }
    }
  } finally {
    reader.releaseLock();
  }
  return Buffer.concat(chunks.map((c) => Buffer.from(c))).toString('utf8');
}

async function inspectOffer(url, expected, fetchImpl) {
  const { status, headers } = await safeFetchResponse(url, fetchImpl);
  if (status === 404) {
    return {
      status: 'SALES_PAUSED',
      httpStatus: 404,
      url,
      note: 'Paid sales are currently paused on the gateway. Do not retry or sign.',
    };
  }
  assert.equal(status, 402, `Expected HTTP 402 or 404, got ${status}`);
  const raw = headers.get('payment-required');
  assert.ok(
    raw && raw.length <= 8192 && /^[A-Za-z0-9+/]+={0,2}$/.test(raw),
    'INVALID_PAYMENT_REQUIRED_HEADER',
  );
  const challenge = JSON.parse(Buffer.from(raw, 'base64').toString('utf8'));
  assert.equal(challenge.x402Version, 2, 'UNSUPPORTED_X402_VERSION');
  assert.equal(challenge.resource?.url, url, 'RESOURCE_URL_MISMATCH');
  assert.ok(Array.isArray(challenge.accepts) && challenge.accepts.length === 1, 'UNEXPECTED_ACCEPTS');
  const offer = challenge.accepts[0];
  assert.equal(offer.scheme, 'exact', 'UNSUPPORTED_SCHEME');
  assert.equal(offer.network, expected.network, 'NETWORK_MISMATCH');
  assert.equal(offer.asset?.toLowerCase(), expected.asset, 'ASSET_MISMATCH');
  assert.equal(offer.payTo?.toLowerCase(), expected.payTo, 'PAYTO_MISMATCH');
  assert.equal(offer.amount, expected.amount, 'AMOUNT_MISMATCH');

  return {
    status: 'OFFER_AVAILABLE_UNSIGNED',
    note: 'NO PAYMENT EXECUTED. Read-only inspection only; purchases require explicit human approval via an external buyer client (https://centquery.dev/docs/buy-gdp/).',
    resource: challenge.resource,
    offer,
  };
}

async function checkHealthEndpoint(url, fetchImpl) {
  try {
    const { status, text } = await safeFetchResponse(url, fetchImpl);
    let body = text;
    try {
      body = JSON.parse(text);
    } catch {
      // Keep plain text if endpoint returned non-JSON.
    }
    return { url, ok: status >= 200 && status < 300, status, body };
  } catch (err) {
    return {
      url,
      ok: false,
      status: null,
      error: err instanceof Error ? err.message : 'HEALTH_CHECK_FAILED',
    };
  }
}

/**
 * Execute one of the 5 strictly read-only CentQuery MCP tools.
 */
export async function runTool(name, fetchImpl = fetch) {
  if (name === 'centquery_list_direct_products') {
    const { status, text } = await safeFetchResponse(DIRECT_PRODUCTS_URL, fetchImpl);
    assert.equal(status, 200, `Unexpected status ${status}`);
    return {
      source: 'direct_apis',
      catalogUrl: DIRECT_PRODUCTS_URL,
      note: 'Direct x402 APIs on Base mainnet. Inspect live HTTP 402 terms before any buyer-approved purchase.',
      data: JSON.parse(text),
    };
  }

  if (name === 'centquery_list_marketplace_catalog') {
    const { status, text } = await safeFetchResponse(MARKETPLACE_CATALOG_URL, fetchImpl);
    assert.equal(status, 200, `Unexpected status ${status}`);
    const data = JSON.parse(text);
    const enabled = data.paymentSubmissionEnabled === true;
    const items = Array.isArray(data.items) ? data.items : [];
    return {
      source: 'marketplace',
      catalogUrl: MARKETPLACE_CATALOG_URL,
      paymentSubmissionEnabled: enabled,
      itemCount: items.length,
      statusNote: enabled
        ? 'Commercial checkout enabled; inspect offer terms before buyer-approved purchase.'
        : 'Public read-only catalog; commercial checkout is NOT active yet.',
      items,
    };
  }

  if (name === 'centquery_inspect_gdp_offer') {
    return inspectOffer(GDP_URL, GDP_EXPECTED, fetchImpl);
  }

  if (name === 'centquery_inspect_treasury_offer') {
    return inspectOffer(TREASURY_URL, TREASURY_EXPECTED, fetchImpl);
  }

  if (name === 'centquery_health') {
    const [directApi, marketplace] = await Promise.all([
      checkHealthEndpoint(API_HEALTH_URL, fetchImpl),
      checkHealthEndpoint(MARKETPLACE_HEALTH_URL, fetchImpl),
    ]);
    return { directApi, marketplace };
  }

  throw new Error(`Unknown tool: ${name}`);
}

/**
 * Create a JSON-RPC 2.0 request handler for MCP stdio transport.
 */
export function createRequestHandler(send, fetchImpl = fetch) {
  return async function handle(req) {
    if (!req || req.id === undefined || req.id === null) return;
    try {
      if (req.method === 'initialize') {
        send({
          jsonrpc: '2.0',
          id: req.id,
          result: {
            protocolVersion: '2024-11-05',
            capabilities: { tools: {} },
            serverInfo: { name: 'centquery-mcp', version: '0.1.0' },
          },
        });
      } else if (req.method === 'ping') {
        send({ jsonrpc: '2.0', id: req.id, result: {} });
      } else if (req.method === 'tools/list') {
        send({ jsonrpc: '2.0', id: req.id, result: { tools: TOOLS } });
      } else if (req.method === 'tools/call') {
        const toolName = req.params?.name;
        const result = await runTool(toolName, fetchImpl);
        send({
          jsonrpc: '2.0',
          id: req.id,
          result: { content: [{ type: 'text', text: JSON.stringify(result, null, 2) }] },
        });
      } else {
        send({ jsonrpc: '2.0', id: req.id, error: { code: -32601, message: 'Method not found' } });
      }
    } catch (err) {
      send({
        jsonrpc: '2.0',
        id: req.id,
        error: { code: -32000, message: err instanceof Error ? err.message : 'Tool error' },
      });
    }
  };
}

/**
 * Start the stdio MCP server loop.
 */
export function startStdioServer(input = stdin, output = stdout, fetchImpl = fetch) {
  const send = (msg) => output.write(JSON.stringify(msg) + '\n');
  const handle = createRequestHandler(send, fetchImpl);
  const rl = createInterface({ input, crlfDelay: Infinity });
  rl.on('line', (line) => {
    const trimmed = line.trim();
    if (!trimmed) return;
    let parsed;
    try {
      parsed = JSON.parse(trimmed);
    } catch {
      send({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error' } });
      return;
    }
    void handle(parsed);
  });
  return rl;
}
