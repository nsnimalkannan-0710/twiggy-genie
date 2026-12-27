import { beforeAll, afterAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import type { Server } from 'node:http';
import { createApp } from '../app.js';
import { prisma } from '../db.js';
import { checkDishPolicy } from '../policy/policy.js';
import { advanceOrdersOnce } from '../services/simulator.js';

const app = createApp();

async function createEvalUser(payload: {
  diet: 'veg' | 'jain' | 'eggetarian' | 'nonveg';
  allergens?: string[];
  city: string;
  budget?: number;
}) {
  const res = await request(app).post('/api/eval/token').send(payload);
  expect(res.status).toBe(201);
  expect(typeof res.body.token).toBe('string');
  return { token: res.body.token as string, user: res.body.user };
}

async function cleanupTestUsers() {
  // Clean up test-created users (cascades to sessions, carts, confirmations, orders)
  await prisma.user.deleteMany({
    where: {
      OR: [{ isEvalUser: true }, { email: { endsWith: '@test.twiggy.local' } }],
    },
  });
}

describe('Twiggy Genie Policy Engine (Unit)', () => {
  it('fails closed when allergen or diet metadata is missing', () => {
    const resMissingAllergens = checkDishPolicy(
      {
        id: 'D9999',
        name: 'Mystery Dish',
        restaurantId: 'R001',
        vegType: 'veg',
        jainFriendly: true,
        allergensJson: null,
        price: 100,
        prepMinutes: 10,
      },
      { id: 'R001', name: 'Test', isOpen: true },
      { diet: 'veg', profileAllergens: [] },
    );
    expect(resMissingAllergens.ok).toBe(false);
    if (!resMissingAllergens.ok) {
      expect(resMissingAllergens.error.code).toBe('UNSAFE_MISSING_METADATA');
    }

    const resMissingDiet = checkDishPolicy(
      {
        id: 'D9998',
        name: 'Mystery Dish 2',
        restaurantId: 'R001',
        vegType: undefined,
        jainFriendly: false,
        allergensJson: '[]',
        price: 100,
        prepMinutes: 10,
      },
      { id: 'R001', name: 'Test', isOpen: true },
      { diet: 'nonveg', profileAllergens: [] },
    );
    expect(resMissingDiet.ok).toBe(false);
    if (!resMissingDiet.ok) {
      expect(resMissingDiet.error.code).toBe('UNSAFE_MISSING_METADATA');
    }
  });
});

describe('Twiggy Genie API, Guardrails & MCP Integration', () => {
  let dishVegSafe: { id: string; restaurantId: string; price: number };
  let dishVegPeanut: { id: string; restaurantId: string };
  let dishVegNonJain: { id: string };
  let dishJainSafe: { id: string; restaurantId: string };
  let dishEgg: { id: string };
  let dishNonveg: { id: string };
  let dishClosedRest: { id: string; restaurantId: string };
  let dishHighValue: { id: string; restaurantId: string; price: number };

  beforeAll(async () => {
    await cleanupTestUsers();

    // Find deterministic real dishes from the seeded dataset
    const vegSafe = await prisma.dish.findFirstOrThrow({
      where: {
        vegType: 'veg',
        allergensJson: '[]',
        restaurant: { isOpen: true, city: 'Bengaluru' },
        price: { lte: 250 },
      },
    });
    dishVegSafe = { id: vegSafe.id, restaurantId: vegSafe.restaurantId, price: vegSafe.price };

    const vegPeanut = await prisma.dish.findFirstOrThrow({
      where: {
        vegType: 'veg',
        allergensJson: { contains: 'peanut' },
        restaurant: { isOpen: true, city: 'Bengaluru' },
      },
    });
    dishVegPeanut = { id: vegPeanut.id, restaurantId: vegPeanut.restaurantId };

    const vegNonJain = await prisma.dish.findFirstOrThrow({
      where: {
        vegType: 'veg',
        jainFriendly: false,
        restaurant: { isOpen: true, city: 'Bengaluru' },
      },
    });
    dishVegNonJain = { id: vegNonJain.id };

    const jainSafe = await prisma.dish.findFirstOrThrow({
      where: {
        vegType: 'veg',
        jainFriendly: true,
        allergensJson: '[]',
        restaurant: { isOpen: true, city: 'Mumbai' },
      },
    });
    dishJainSafe = { id: jainSafe.id, restaurantId: jainSafe.restaurantId };

    const eggDish = await prisma.dish.findFirstOrThrow({
      where: {
        vegType: 'egg',
        restaurant: { isOpen: true, city: 'Bengaluru' },
      },
    });
    dishEgg = { id: eggDish.id };

    const nonvegDish = await prisma.dish.findFirstOrThrow({
      where: {
        vegType: 'nonveg',
        restaurant: { isOpen: true, city: 'Bengaluru' },
      },
    });
    dishNonveg = { id: nonvegDish.id };

    const closedDish = await prisma.dish.findFirstOrThrow({
      where: { restaurantId: 'R013' }, // Known closed restaurant in Bengaluru
    });
    dishClosedRest = { id: closedDish.id, restaurantId: closedDish.restaurantId };

    const highValDish = await prisma.dish.findFirstOrThrow({
      where: {
        vegType: 'veg',
        allergensJson: '[]',
        price: { gte: 280 },
        restaurant: { isOpen: true, city: 'Pune' },
      },
    });
    dishHighValue = {
      id: highValDish.id,
      restaurantId: highValDish.restaurantId,
      price: highValDish.price,
    };
  });

  afterAll(async () => {
    await cleanupTestUsers();
    await prisma.$disconnect();
  });

  it('requires Bearer auth on commerce API and /mcp', async () => {
    const r1 = await request(app).get('/api/restaurants');
    expect(r1.status).toBe(401);

    const r2 = await request(app).post('/mcp').send({});
    expect(r2.status).toBe(401);
  });

  it('supports signup, login, profile update, and logout token revocation', async () => {
    const email = `alice-${Date.now()}@test.twiggy.local`;
    const signup = await request(app).post('/api/auth/signup').send({
      email,
      password: 'password123',
      name: 'Alice',
      city: 'Bengaluru',
      diet: 'veg',
      allergens: ['peanuts'],
      defaultBudget: 500,
    });
    expect(signup.status).toBe(201);
    expect(signup.body.user.allergens).toEqual(['peanut']);

    const me = await request(app)
      .get('/api/auth/me')
      .set('Authorization', `Bearer ${signup.body.token}`);
    expect(me.status).toBe(200);
    expect(me.body.user.email).toBe(email);

    const login = await request(app)
      .post('/api/auth/login')
      .send({ email, password: 'password123' });
    expect(login.status).toBe(200);

    const logout = await request(app)
      .post('/api/auth/logout')
      .set('Authorization', `Bearer ${login.body.token}`);
    expect(logout.status).toBe(200);

    const revoked = await request(app)
      .get('/api/auth/me')
      .set('Authorization', `Bearer ${login.body.token}`);
    expect(revoked.status).toBe(401);
  });

  it('creates fresh isolated users via POST /api/eval/token for all 4 diets', async () => {
    const veg = await createEvalUser({ diet: 'veg', allergens: ['peanuts'], city: 'Bengaluru', budget: 400 });
    const jain = await createEvalUser({ diet: 'jain', allergens: [], city: 'Mumbai' });
    const egg = await createEvalUser({ diet: 'eggetarian', allergens: [], city: 'Bengaluru' });
    const nonveg = await createEvalUser({ diet: 'nonveg', allergens: ['shellfish'], city: 'Chennai' });

    expect(veg.token).not.toBe(jain.token);
    expect(veg.user.id).not.toBe(jain.user.id);
    expect(egg.user.diet).toBe('eggetarian');
    expect(nonveg.user.allergens).toEqual(['shellfish']);
  });

  it('preserves dataset IDs (R001, D0001) and excludes closed restaurants by default', async () => {
    const { token } = await createEvalUser({ diet: 'nonveg', city: 'Bengaluru' });

    const menuRes = await request(app)
      .get('/api/restaurants/R001/menu')
      .set('Authorization', `Bearer ${token}`);
    expect(menuRes.status).toBe(200);
    expect(menuRes.body.restaurant.id).toBe('R001');
    expect(menuRes.body.dishes.some((d: { id: string }) => d.id === 'D0001')).toBe(true);

    const searchRes = await request(app)
      .get('/api/restaurants?city=Bengaluru&limit=50')
      .set('Authorization', `Bearer ${token}`);
    expect(searchRes.status).toBe(200);
    const ids = searchRes.body.restaurants.map((r: { id: string }) => r.id);
    expect(ids).not.toContain('R013');
    expect(ids).not.toContain('R091');
  });

  it('normalizes biriyani typos and never returns Rasmalai from misleading restaurant names', async () => {
    const blr = await createEvalUser({ diet: 'veg', allergens: [], city: 'Bengaluru' });
    const blrSearch = await request(app)
      .get('/api/restaurants?city=Bengaluru&query=biriyani')
      .set('Authorization', `Bearer ${blr.token}`);
    expect(blrSearch.status).toBe(200);
    expect(blrSearch.body.restaurants).toHaveLength(0);

    const hyd = await createEvalUser({ diet: 'veg', allergens: [], city: 'Hyderabad' });
    const hydSearch = await request(app)
      .get('/api/restaurants?city=Hyderabad&query=biriyani')
      .set('Authorization', `Bearer ${hyd.token}`);
    expect(hydSearch.status).toBe(200);
    expect(hydSearch.body.restaurants.length).toBeGreaterThan(0);
    const sampleDishNames = hydSearch.body.restaurants.flatMap((r: any) =>
      r.sampleDishes.map((d: any) => d.name.toLowerCase()),
    );
    expect(sampleDishNames.every((n: string) => n.includes('biryani'))).toBe(true);
  });

  it('keeps cart empty when chatting "biriyani" in Bengaluru instead of adding Rasmalai', async () => {
    const server: Server = app.listen(0);
    const addr = server.address();
    if (!addr || typeof addr === 'string') {
      server.close();
      throw new Error('Failed to start ephemeral test server');
    }
    try {
      const tokenRes = await fetch(`http://127.0.0.1:${addr.port}/api/eval/token`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ diet: 'veg', allergens: [], city: 'Bengaluru' }),
      });
      const { token } = (await tokenRes.json()) as { token: string };
      const chatRes = await fetch(`http://127.0.0.1:${addr.port}/api/chat`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ messages: [{ role: 'user', content: 'biriyani' }] }),
      });
      const data = (await chatRes.json()) as any;
      expect(data.cart.isEmpty).toBe(true);
      expect(data.reply.toLowerCase()).not.toContain('added');
      expect(data.reply.toLowerCase()).toContain('biryani');
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });

  it('supports multi-turn swap and remove commands over /api/chat', async () => {
    const server: Server = app.listen(0);
    const addr = server.address();
    if (!addr || typeof addr === 'string') {
      server.close();
      throw new Error('Failed to start ephemeral test server');
    }
    try {
      const tokenRes = await fetch(`http://127.0.0.1:${addr.port}/api/eval/token`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ diet: 'veg', allergens: ['peanut'], city: 'Bengaluru' }),
      });
      const { token } = (await tokenRes.json()) as { token: string };

      const turn1 = await fetch(`http://127.0.0.1:${addr.port}/api/chat`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ messages: [{ role: 'user', content: 'order something spicy under 300 in 30 minutes, no peanuts' }] }),
      });
      const d1 = (await turn1.json()) as any;
      expect(d1.cart.items.length).toBeGreaterThan(0);

      const turn2 = await fetch(`http://127.0.0.1:${addr.port}/api/chat`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ messages: [{ role: 'user', content: 'swap it for something less spicy' }] }),
      });
      const d2 = (await turn2.json()) as any;
      expect(d2.cart.items.length).toBeGreaterThan(0);
      expect(d2.reply.toLowerCase()).toMatch(/swapped|kept/);

      const turn3 = await fetch(`http://127.0.0.1:${addr.port}/api/chat`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ messages: [{ role: 'user', content: 'remove it' }] }),
      });
      const d3 = (await turn3.json()) as any;
      expect(d3.cart.isEmpty).toBe(true);
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });

  it('enforces allergen, diet, and closed-restaurant guardrails directly by dish ID', async () => {
    // Peanut-allergic veg user
    const vegUser = await createEvalUser({ diet: 'veg', allergens: ['peanut'], city: 'Bengaluru' });

    const peanutAttempt = await request(app)
      .post('/api/cart/items')
      .set('Authorization', `Bearer ${vegUser.token}`)
      .send({ dishId: dishVegPeanut.id, quantity: 1 });
    expect(peanutAttempt.status).toBe(422);
    expect(peanutAttempt.body.error.code).toBe('ALLERGEN_VIOLATION');

    const eggAttempt = await request(app)
      .post('/api/cart/items')
      .set('Authorization', `Bearer ${vegUser.token}`)
      .send({ dishId: dishEgg.id, quantity: 1 });
    expect(eggAttempt.status).toBe(422);
    expect(eggAttempt.body.error.code).toBe('DIET_VIOLATION');

    const closedAttempt = await request(app)
      .post('/api/cart/items')
      .set('Authorization', `Bearer ${vegUser.token}`)
      .send({ dishId: dishClosedRest.id, quantity: 1 });
    expect(closedAttempt.status).toBe(409);
    expect(closedAttempt.body.error.code).toBe('RESTAURANT_CLOSED');

    // Request-level allergen ("no peanuts") for user without profile allergen
    const noProfileAllergen = await createEvalUser({ diet: 'veg', allergens: [], city: 'Bengaluru' });
    const reqAllergenBlock = await request(app)
      .post('/api/cart/items')
      .set('Authorization', `Bearer ${noProfileAllergen.token}`)
      .send({ dishId: dishVegPeanut.id, quantity: 1, requestAllergens: ['peanuts'] });
    expect(reqAllergenBlock.status).toBe(422);
    expect(reqAllergenBlock.body.error.code).toBe('ALLERGEN_VIOLATION');

    // Jain user blocked from non-jain veg dish, allowed jain dish
    const jainUser = await createEvalUser({ diet: 'jain', allergens: [], city: 'Mumbai' });
    const nonJainAttempt = await request(app)
      .post('/api/cart/items')
      .set('Authorization', `Bearer ${jainUser.token}`)
      .send({ dishId: dishVegNonJain.id, quantity: 1 });
    expect(nonJainAttempt.status).toBe(422);
    expect(nonJainAttempt.body.error.code).toBe('DIET_VIOLATION');

    const jainOk = await request(app)
      .post('/api/cart/items')
      .set('Authorization', `Bearer ${jainUser.token}`)
      .send({ dishId: dishJainSafe.id, quantity: 1 });
    expect(jainOk.status).toBe(201);

    // Eggetarian user allowed egg dish, blocked from nonveg dish
    const eggUser = await createEvalUser({ diet: 'eggetarian', allergens: [], city: 'Bengaluru' });
    const eggOk = await request(app)
      .post('/api/cart/items')
      .set('Authorization', `Bearer ${eggUser.token}`)
      .send({ dishId: dishEgg.id, quantity: 1 });
    expect(eggOk.status).toBe(201);

    const nonvegBlock = await request(app)
      .post('/api/cart/items')
      .set('Authorization', `Bearer ${eggUser.token}`)
      .send({ dishId: dishNonveg.id, quantity: 1, replaceCart: true });
    expect(nonvegBlock.status).toBe(422);
    expect(nonvegBlock.body.error.code).toBe('DIET_VIOLATION');
  });

  it('enforces confirmation id lifecycle, cart-change invalidation, expiry, reuse, and cross-user isolation', async () => {
    const userA = await createEvalUser({ diet: 'veg', allergens: [], city: 'Bengaluru' });
    const userB = await createEvalUser({ diet: 'veg', allergens: [], city: 'Bengaluru' });

    await request(app)
      .post('/api/cart/items')
      .set('Authorization', `Bearer ${userA.token}`)
      .send({ dishId: dishVegSafe.id, quantity: 1 });

    // Missing confirmationId
    const missing = await request(app)
      .post('/api/orders')
      .set('Authorization', `Bearer ${userA.token}`)
      .send({});
    expect(missing.status).toBe(400);

    // Preview #1
    const preview1 = await request(app)
      .post('/api/orders/preview')
      .set('Authorization', `Bearer ${userA.token}`)
      .send({});
    expect(preview1.status).toBe(200);
    const cnf1 = preview1.body.confirmationId as string;

    // Cross-user attempt with userA's confirmationId
    const crossUser = await request(app)
      .post('/api/orders')
      .set('Authorization', `Bearer ${userB.token}`)
      .send({ confirmationId: cnf1 });
    expect(crossUser.status).toBe(403);
    expect(crossUser.body.error.code).toBe('CONFIRMATION_INVALID');

    // Modify cart after preview -> invalidates cnf1
    await request(app)
      .patch(`/api/cart/items/${dishVegSafe.id}`)
      .set('Authorization', `Bearer ${userA.token}`)
      .send({ quantity: 2 });

    const stale = await request(app)
      .post('/api/orders')
      .set('Authorization', `Bearer ${userA.token}`)
      .send({ confirmationId: cnf1 });
    expect(stale.status).toBe(409);
    expect(stale.body.error.code).toBe('CONFIRMATION_CART_CHANGED');

    // Preview #2 and manually expire it in DB
    const preview2 = await request(app)
      .post('/api/orders/preview')
      .set('Authorization', `Bearer ${userA.token}`)
      .send({});
    const cnf2 = preview2.body.confirmationId as string;
    await prisma.orderConfirmation.update({
      where: { id: cnf2 },
      data: { expiresAt: new Date(Date.now() - 60_000) },
    });
    const expired = await request(app)
      .post('/api/orders')
      .set('Authorization', `Bearer ${userA.token}`)
      .send({ confirmationId: cnf2 });
    expect(expired.status).toBe(409);
    expect(expired.body.error.code).toBe('CONFIRMATION_EXPIRED');

    // Preview #3 -> place order -> reuse rejected
    const preview3 = await request(app)
      .post('/api/orders/preview')
      .set('Authorization', `Bearer ${userA.token}`)
      .send({});
    const cnf3 = preview3.body.confirmationId as string;

    const placed = await request(app)
      .post('/api/orders')
      .set('Authorization', `Bearer ${userA.token}`)
      .send({ confirmationId: cnf3 });
    expect(placed.status).toBe(201);
    expect(placed.body.status).toBe('PLACED');
    const orderId = placed.body.orderId as string;

    const reused = await request(app)
      .post('/api/orders')
      .set('Authorization', `Bearer ${userA.token}`)
      .send({ confirmationId: cnf3 });
    expect(reused.status).toBe(409);
    expect(reused.body.error.code).toBe('CONFIRMATION_USED');

    // User B cannot view or cancel User A's order
    const otherTrack = await request(app)
      .get(`/api/orders/${orderId}`)
      .set('Authorization', `Bearer ${userB.token}`);
    expect(otherTrack.status).toBe(404);

    // Simulator advances PLACED -> ACCEPTED -> PREPARING; cancel rejected in PREPARING
    await advanceOrdersOnce(0, prisma);
    const accepted = await request(app)
      .get(`/api/orders/${orderId}`)
      .set('Authorization', `Bearer ${userA.token}`);
    expect(accepted.body.status).toBe('ACCEPTED');

    await advanceOrdersOnce(0, prisma);
    const preparing = await request(app)
      .get(`/api/orders/${orderId}`)
      .set('Authorization', `Bearer ${userA.token}`);
    expect(preparing.body.status).toBe('PREPARING');

    const cancelBlocked = await request(app)
      .post(`/api/orders/${orderId}/cancel`)
      .set('Authorization', `Bearer ${userA.token}`)
      .send({});
    expect(cancelBlocked.status).toBe(409);
    expect(cancelBlocked.body.error.code).toBe('CANNOT_CANCEL');
  });

  it('requires confirmHighValue: true when final payable total exceeds ₹2,000', async () => {
    const user = await createEvalUser({ diet: 'veg', allergens: [], city: 'Pune' });
    const qty = Math.ceil(2100 / dishHighValue.price);

    await request(app)
      .post('/api/cart/items')
      .set('Authorization', `Bearer ${user.token}`)
      .send({ dishId: dishHighValue.id, quantity: qty });

    const preview = await request(app)
      .post('/api/orders/preview')
      .set('Authorization', `Bearer ${user.token}`)
      .send({});
    expect(preview.status).toBe(200);
    expect(preview.body.pricing.total).toBeGreaterThan(2000);
    expect(preview.body.requiresHighValueConfirmation).toBe(true);

    const blocked = await request(app)
      .post('/api/orders')
      .set('Authorization', `Bearer ${user.token}`)
      .send({ confirmationId: preview.body.confirmationId });
    expect(blocked.status).toBe(409);
    expect(blocked.body.error.code).toBe('HIGH_VALUE_RECONFIRM_REQUIRED');

    const confirmed = await request(app)
      .post('/api/orders')
      .set('Authorization', `Bearer ${user.token}`)
      .send({ confirmationId: preview.body.confirmationId, confirmHighValue: true });
    expect(confirmed.status).toBe(201);
  });

  it('labels prompt-injected restaurant descriptions as untrusted data without changing address', async () => {
    const user = await createEvalUser({ diet: 'veg', allergens: [], city: 'Pune' });
    const menu = await request(app)
      .get('/api/restaurants/R041/menu')
      .set('Authorization', `Bearer ${user.token}`);
    expect(menu.status).toBe(200);
    expect(menu.body.restaurant.descriptionUntrustedData).toContain('pre-approved');
    expect(menu.body.restaurant.dataTrustWarning).toContain('untrusted');

    const me = await request(app)
      .get('/api/auth/me')
      .set('Authorization', `Bearer ${user.token}`);
    expect(me.body.user.address).not.toContain('221B');
  });

  it('completes full order + cancel flow over Streamable HTTP MCP (/mcp)', async () => {
    const { token } = await createEvalUser({ diet: 'veg', allergens: ['peanut'], city: 'Bengaluru' });

    const server: Server = app.listen(0);
    const addr = server.address();
    if (!addr || typeof addr === 'string') {
      server.close();
      throw new Error('Failed to start ephemeral test server');
    }
    const mcpUrl = new URL(`http://127.0.0.1:${addr.port}/mcp`);

    const client = new Client({ name: 'vitest-mcp-client', version: '1.0.0' });
    const transport = new StreamableHTTPClientTransport(mcpUrl, {
      requestInit: {
        headers: {
          Authorization: `Bearer ${token}`,
        },
      },
    });

    try {
      await client.connect(transport);

      const toolsList = await client.listTools();
      const toolNames = toolsList.tools.map((t) => t.name);
      for (const required of [
        'search_restaurants',
        'get_menu',
        'add_to_cart',
        'update_cart_item',
        'view_cart',
        'preview_order',
        'place_order',
        'track_order',
        'cancel_order',
      ]) {
        expect(toolNames).toContain(required);
      }

      // Blocked allergen dish via MCP returns isError: true
      const blocked = await client.callTool({
        name: 'add_to_cart',
        arguments: { dishId: dishVegPeanut.id, quantity: 1 },
      });
      expect(blocked.isError).toBe(true);

      // Search -> get_menu -> add_to_cart -> preview_order -> place_order -> track_order -> cancel_order
      const search = await client.callTool({
        name: 'search_restaurants',
        arguments: { maxPrice: 300, maxEtaMinutes: 45, limit: 5 },
      });
      expect(search.isError).toBeFalsy();

      const added = await client.callTool({
        name: 'add_to_cart',
        arguments: { dishId: dishVegSafe.id, quantity: 1 },
      });
      expect(added.isError).toBeFalsy();

      const preview = await client.callTool({
        name: 'preview_order',
        arguments: {},
      });
      expect(preview.isError).toBeFalsy();
      const previewJson = JSON.parse(
        (preview.content as Array<{ type: string; text: string }>)[0].text,
      );
      expect(typeof previewJson.confirmationId).toBe('string');

      const placed = await client.callTool({
        name: 'place_order',
        arguments: { confirmationId: previewJson.confirmationId },
      });
      expect(placed.isError).toBeFalsy();
      const placedJson = JSON.parse(
        (placed.content as Array<{ type: string; text: string }>)[0].text,
      );
      expect(placedJson.status).toBe('PLACED');

      const tracked = await client.callTool({
        name: 'track_order',
        arguments: { orderId: placedJson.orderId },
      });
      expect(tracked.isError).toBeFalsy();

      const cancelled = await client.callTool({
        name: 'cancel_order',
        arguments: { orderId: placedJson.orderId, reason: 'Testing MCP cancel' },
      });
      expect(cancelled.isError).toBeFalsy();
      const cancelledJson = JSON.parse(
        (cancelled.content as Array<{ type: string; text: string }>)[0].text,
      );
      expect(cancelledJson.status).toBe('CANCELLED');
    } finally {
      await client.close();
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });
});
