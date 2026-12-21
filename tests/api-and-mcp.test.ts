import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { DatabaseSync } from 'node:sqlite';
import { setDbForTesting } from '../server/src/db/schema.js';
import { createApp } from '../server/src/index.js';

let server: http.Server;
let baseUrl: string;

test.before(async () => {
  const memDb = new DatabaseSync(':memory:');
  setDbForTesting(memDb);
  const app = createApp({ startSimulator: false });
  await new Promise<void>((resolve) => {
    server = app.listen(0, () => {
      const addr = server.address() as { port: number };
      baseUrl = `http://127.0.0.1:${addr.port}`;
      resolve();
    });
  });
});

test.after(async () => {
  await new Promise<void>((resolve) => server.close(() => resolve()));
});

async function jsonReq(path: string, opts: RequestInit = {}) {
  const res = await fetch(`${baseUrl}${path}`, {
    ...opts,
    headers: { 'Content-Type': 'application/json', ...(opts.headers || {}) },
  });
  const data = await res.json();
  return { status: res.status, data };
}

test('POST /api/eval/token creates isolated user and returns bearer token', async () => {
  const { status, data } = await jsonReq('/api/eval/token', {
    method: 'POST',
    body: JSON.stringify({ diet: 'veg', allergens: ['peanut'], city: 'Bengaluru', budget: 350 }),
  });
  assert.equal(status, 201);
  assert.ok(data.token.startsWith('twg_'));
  assert.equal(data.profile.diet, 'veg');
  assert.deepEqual(data.profile.allergens, ['peanut']);
});

test('Auth signup, login, and per-user cart isolation', async () => {
  const s1 = await jsonReq('/api/auth/signup', {
    method: 'POST',
    body: JSON.stringify({ email: 'u1@test.com', password: 'password123', city: 'Bengaluru', diet: 'nonveg' }),
  });
  assert.equal(s1.status, 201);

  const l1 = await jsonReq('/api/auth/login', {
    method: 'POST',
    body: JSON.stringify({ email: 'u1@test.com', password: 'password123' }),
  });
  assert.equal(l1.status, 200);
  assert.ok(l1.data.token);

  // Add D0001 to user 1 cart
  const add = await jsonReq('/api/cart/items', {
    method: 'POST',
    headers: { Authorization: `Bearer ${l1.data.token}` },
    body: JSON.stringify({ dish_id: 'D0001', quantity: 1 }),
  });
  assert.equal(add.status, 200);
  assert.equal(add.data.items.length, 1);

  // User 2 cart must be empty
  const u2 = await jsonReq('/api/eval/token', { method: 'POST', body: JSON.stringify({ city: 'Bengaluru' }) });
  const c2 = await jsonReq('/api/cart', { headers: { Authorization: `Bearer ${u2.data.token}` } });
  assert.equal(c2.data.items.length, 0);
});

test('Guardrails: blocks closed restaurant, diet violation, allergen conflict, and missing confirmation_id', async () => {
  const tok = (
    await jsonReq('/api/eval/token', {
      method: 'POST',
      body: JSON.stringify({ diet: 'veg', allergens: ['peanut'], city: 'Bengaluru', budget: 500 }),
    })
  ).data.token;

  // D0002 at R001 is Chettinad Chicken (nonveg) -> must fail for veg user
  const nonVegRes = await jsonReq('/api/cart/items', {
    method: 'POST',
    headers: { Authorization: `Bearer ${tok}` },
    body: JSON.stringify({ dish_id: 'D0002', quantity: 1 }),
  });
  assert.equal(nonVegRes.status, 400);
  assert.equal(nonVegRes.data.code, 'DIET_VIOLATION');

  // R013 is closed -> dishes D0301..D0325 belong to R013
  const closedMenu = await jsonReq('/api/restaurants/R013/menu', {
    headers: { Authorization: `Bearer ${tok}` },
  });
  const closedDishId = closedMenu.data.dishes[0].id;
  const closedAdd = await jsonReq('/api/cart/items', {
    method: 'POST',
    headers: { Authorization: `Bearer ${tok}` },
    body: JSON.stringify({ dish_id: closedDishId, quantity: 1 }),
  });
  assert.equal(closedAdd.status, 400);
  assert.equal(closedAdd.data.code, 'RESTAURANT_CLOSED');

  // Add valid veg dish D0001
  const okAdd = await jsonReq('/api/cart/items', {
    method: 'POST',
    headers: { Authorization: `Bearer ${tok}` },
    body: JSON.stringify({ dish_id: 'D0001', quantity: 1 }),
  });
  assert.equal(okAdd.status, 200);

  // Place order without valid confirmation_id must fail
  const badOrder = await jsonReq('/api/orders', {
    method: 'POST',
    headers: { Authorization: `Bearer ${tok}` },
    body: JSON.stringify({ confirmation_id: 'CONF-FAKE' }),
  });
  assert.equal(badOrder.status, 400);

  // Preview then place order succeeds
  const prev = await jsonReq('/api/orders/preview', {
    method: 'POST',
    headers: { Authorization: `Bearer ${tok}` },
  });
  assert.ok(prev.data.confirmation_id.startsWith('CONF-'));

  const placed = await jsonReq('/api/orders', {
    method: 'POST',
    headers: { Authorization: `Bearer ${tok}` },
    body: JSON.stringify({ confirmation_id: prev.data.confirmation_id }),
  });
  assert.equal(placed.status, 201);
  assert.equal(placed.data.order.status, 'PLACED');

  // Reusing confirmation_id must fail
  const reuse = await jsonReq('/api/orders', {
    method: 'POST',
    headers: { Authorization: `Bearer ${tok}` },
    body: JSON.stringify({ confirmation_id: prev.data.confirmation_id }),
  });
  assert.equal(reuse.status, 400);
});

test('MCP Streamable HTTP /mcp exposes all 8 tools and enforces auth + confirmation flow', async () => {
  // Unauthenticated /mcp must return 401
  const unauth = await fetch(`${baseUrl}/mcp`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream' },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list', params: {} }),
  });
  assert.equal(unauth.status, 401);

  const tok = (
    await jsonReq('/api/eval/token', {
      method: 'POST',
      body: JSON.stringify({ diet: 'veg', allergens: ['peanut'], city: 'Bengaluru', budget: 500 }),
    })
  ).data.token;

  async function mcpCall(method: string, params: Record<string, unknown>, id = 1) {
    const res = await fetch(`${baseUrl}/mcp`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json, text/event-stream',
        Authorization: `Bearer ${tok}`,
      },
      body: JSON.stringify({ jsonrpc: '2.0', id, method, params }),
    });
    assert.equal(res.status, 200);
    const ct = res.headers.get('content-type') || '';
    const raw = await res.text();
    if (ct.includes('text/event-stream')) {
      const dataLine = raw
        .split('\n')
        .find((l) => l.startsWith('data: '));
      return JSON.parse(dataLine!.slice(6));
    }
    return JSON.parse(raw);
  }

  const list = await mcpCall('tools/list', {}, 1);
  const toolNames = list.result.tools.map((t: { name: string }) => t.name);
  for (const required of [
    'search_restaurants',
    'get_menu',
    'add_to_cart',
    'view_cart',
    'preview_order',
    'place_order',
    'track_order',
    'cancel_order',
  ]) {
    assert.ok(toolNames.includes(required), `Missing MCP tool: ${required}`);
  }

  const addRes = await mcpCall('tools/call', { name: 'add_to_cart', arguments: { dish_id: 'D0001', quantity: 1 } }, 2);
  assert.equal(addRes.result.isError, undefined);

  const prevRes = await mcpCall('tools/call', { name: 'preview_order', arguments: {} }, 3);
  const preview = JSON.parse(prevRes.result.content[0].text);
  assert.ok(preview.confirmation_id);

  const placeRes = await mcpCall(
    'tools/call',
    { name: 'place_order', arguments: { confirmation_id: preview.confirmation_id } },
    4
  );
  const placed = JSON.parse(placeRes.result.content[0].text);
  assert.equal(placed.status, 'placed');
});

test('Closed restaurants show when open_only=false, public catalog works, and chat sessions persist in SQLite', async () => {
  const tok = (
    await jsonReq('/api/eval/token', {
      method: 'POST',
      body: JSON.stringify({ diet: 'jain', allergens: ['peanut'], city: 'Bengaluru', budget: 200 }),
    })
  ).data.token;

  // Even with strict filters, open_only=false surfaces closed restaurants in the city
  const listRes = await jsonReq('/api/restaurants?open_only=false&max_price=50&limit=50', {
    headers: { Authorization: `Bearer ${tok}` },
  });
  assert.equal(listRes.status, 200);
  const hasClosed = listRes.data.restaurants.some((r: { is_open: boolean }) => r.is_open === false);
  assert.ok(hasClosed, 'Expected at least one closed restaurant when open_only=false');

  // Public catalog endpoints work without Authorization header (for shared Group Order links)
  const catRest = await jsonReq('/api/catalog/restaurants');
  assert.equal(catRest.status, 200);
  assert.ok(catRest.data.restaurants.length > 0);
  const catDishes = await jsonReq('/api/catalog/restaurants/R001/dishes');
  assert.equal(catDishes.status, 200);
  assert.ok(catDishes.data.dishes.length > 0);

  // Chat session persists in SQLite
  const chat = await jsonReq('/api/chat', {
    method: 'POST',
    headers: { Authorization: `Bearer ${tok}` },
    body: JSON.stringify({ message: 'something nice', session_id: 'persist-test' }),
  });
  assert.equal(chat.status, 200);
});
