import crypto from 'node:crypto';
import { Router } from 'express';
import { z } from 'zod';
import { getDb } from '../db/schema.js';
import { requireAuth, type AuthenticatedRequest } from '../middleware/auth.js';
import {
  createEvalUser,
  loginUser,
  signupUser,
  updateUserProfile,
} from '../services/authService.js';
import {
  addToCart,
  cancelOrder,
  clearCart,
  getOrder,
  getRestaurantMenu,
  GuardrailError,
  listUserOrders,
  orderEvents,
  placeOrder,
  previewOrder,
  searchRestaurants,
  updateCartItemQuantity,
  viewCart,
} from '../services/commerceService.js';
import { advanceOrderOnce } from '../services/orderSimulator.js';
import type { OrderRecord } from '../types.js';

export const apiRouter = Router();

const evalTokenSchema = z.object({
  diet: z.enum(['veg', 'jain', 'eggetarian', 'nonveg']).default('veg'),
  allergens: z.array(z.string()).default([]),
  city: z.string().default('Bengaluru'),
  budget: z.number().positive().default(500),
  address: z.string().optional(),
  name: z.string().optional(),
});

// Required contract: POST /api/eval/token
apiRouter.post('/eval/token', (req, res) => {
  const parsed = evalTokenSchema.safeParse(req.body ?? {});
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid profile payload', details: parsed.error.flatten() });
    return;
  }
  const db = getDb();
  const { token, user } = createEvalUser(db, parsed.data);
  res.status(201).json({ token, user_id: user.id, profile: user });
});

const signupSchema = z.object({
  email: z.string().email(),
  password: z.string().min(6),
  name: z.string().optional(),
  city: z.string().optional(),
  address: z.string().optional(),
  diet: z.enum(['veg', 'jain', 'eggetarian', 'nonveg']).optional(),
  allergens: z.array(z.string()).optional(),
  budget: z.number().positive().optional(),
});

apiRouter.post('/auth/signup', (req, res) => {
  const parsed = signupSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid signup data', details: parsed.error.flatten() });
    return;
  }
  try {
    const db = getDb();
    const result = signupUser(db, parsed.data);
    res.status(201).json(result);
  } catch (err) {
    if (err instanceof Error && err.message === 'EMAIL_EXISTS') {
      res.status(409).json({ error: 'Email already registered' });
      return;
    }
    res.status(500).json({ error: 'Signup failed' });
  }
});

const loginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(1),
});

apiRouter.post('/auth/login', (req, res) => {
  const parsed = loginSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid login payload' });
    return;
  }
  try {
    const db = getDb();
    const result = loginUser(db, parsed.data.email, parsed.data.password);
    res.json(result);
  } catch {
    res.status(401).json({ error: 'Invalid email or password' });
  }
});

apiRouter.get('/profile', requireAuth, (req: AuthenticatedRequest, res) => {
  res.json({ user: req.user });
});

const profileUpdateSchema = z.object({
  name: z.string().min(1).optional(),
  city: z.string().min(1).optional(),
  address: z.string().min(1).optional(),
  diet: z.enum(['veg', 'jain', 'eggetarian', 'nonveg']).optional(),
  allergens: z.array(z.string()).optional(),
  budget: z.number().positive().optional(),
});

apiRouter.put('/profile', requireAuth, (req: AuthenticatedRequest, res) => {
  const parsed = profileUpdateSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid profile update', details: parsed.error.flatten() });
    return;
  }
  const db = getDb();
  const user = updateUserProfile(db, req.user!.id, parsed.data);
  res.json({ user });
});

// Commerce endpoints
apiRouter.get('/restaurants', requireAuth, (req: AuthenticatedRequest, res) => {
  const db = getDb();
  const q = req.query;
  const results = searchRestaurants(db, req.user!, {
    city: typeof q.city === 'string' ? q.city : undefined,
    cuisine: typeof q.cuisine === 'string' ? q.cuisine : undefined,
    query: typeof q.query === 'string' ? q.query : undefined,
    veg_only: q.veg_only === 'true',
    jain_only: q.jain_only === 'true',
    max_price: q.max_price ? Number(q.max_price) : undefined,
    min_rating: q.min_rating ? Number(q.min_rating) : undefined,
    max_eta_minutes: q.max_eta_minutes ? Number(q.max_eta_minutes) : undefined,
    min_spice_level: q.min_spice_level ? Number(q.min_spice_level) : undefined,
    max_spice_level: q.max_spice_level ? Number(q.max_spice_level) : undefined,
    open_only: q.open_only !== 'false',
    limit: q.limit ? Number(q.limit) : 20,
  });
  res.json({ restaurants: results });
});

apiRouter.get('/restaurants/:id/menu', requireAuth, (req: AuthenticatedRequest, res) => {
  try {
    const db = getDb();
    const id = String(req.params.id);
    const menu = getRestaurantMenu(db, req.user!, id, {
      safe_only: req.query.safe_only === 'true',
    });
    res.json(menu);
  } catch (err) {
    if (err instanceof GuardrailError) {
      res.status(404).json({ error: err.message, code: err.code });
      return;
    }
    res.status(500).json({ error: 'Failed to load menu' });
  }
});

apiRouter.get('/cart', requireAuth, (req: AuthenticatedRequest, res) => {
  const db = getDb();
  res.json(viewCart(db, req.user!));
});

apiRouter.post('/cart/items', requireAuth, (req: AuthenticatedRequest, res) => {
  const schema = z.object({
    dish_id: z.string().min(1),
    quantity: z.number().int().min(1).max(50).default(1),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid cart item payload' });
    return;
  }
  try {
    const db = getDb();
    const cart = addToCart(db, req.user!, parsed.data.dish_id, parsed.data.quantity);
    res.json(cart);
  } catch (err) {
    if (err instanceof GuardrailError) {
      res.status(400).json({ error: err.message, code: err.code, details: err.details });
      return;
    }
    res.status(500).json({ error: 'Failed to add to cart' });
  }
});

apiRouter.patch('/cart/items/:dishId', requireAuth, (req: AuthenticatedRequest, res) => {
  const schema = z.object({ quantity: z.number().int().min(0).max(50) });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid quantity' });
    return;
  }
  const db = getDb();
  const cart = updateCartItemQuantity(db, req.user!, String(req.params.dishId), parsed.data.quantity);
  res.json(cart);
});

apiRouter.delete('/cart', requireAuth, (req: AuthenticatedRequest, res) => {
  const db = getDb();
  clearCart(db, req.user!.id);
  res.json(viewCart(db, req.user!));
});

apiRouter.post('/orders/preview', requireAuth, (req: AuthenticatedRequest, res) => {
  try {
    const db = getDb();
    res.json(previewOrder(db, req.user!));
  } catch (err) {
    if (err instanceof GuardrailError) {
      res.status(400).json({ error: err.message, code: err.code });
      return;
    }
    res.status(500).json({ error: 'Preview failed' });
  }
});

apiRouter.post('/orders', requireAuth, (req: AuthenticatedRequest, res) => {
  const schema = z.object({
    confirmation_id: z.string().min(1),
    confirm_high_value: z.boolean().optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'confirmation_id is required' });
    return;
  }
  try {
    const db = getDb();
    const order = placeOrder(
      db,
      req.user!,
      parsed.data.confirmation_id,
      Boolean(parsed.data.confirm_high_value)
    );
    res.status(201).json({ order });
  } catch (err) {
    if (err instanceof GuardrailError) {
      res.status(400).json({ error: err.message, code: err.code });
      return;
    }
    res.status(500).json({ error: 'Order failed' });
  }
});

apiRouter.get('/orders', requireAuth, (req: AuthenticatedRequest, res) => {
  const db = getDb();
  res.json({ orders: listUserOrders(db, req.user!.id) });
});

// SSE endpoint for live order tracking (G3)
apiRouter.get('/orders/stream', requireAuth, (req: AuthenticatedRequest, res) => {
  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('Connection', 'keep-alive');
  res.flushHeaders();

  const userId = req.user!.id;
  const db = getDb();
  const initialOrders = listUserOrders(db, userId, 5);
  res.write(`event: snapshot\ndata: ${JSON.stringify(initialOrders)}\n\n`);

  const onUpdate = (order: OrderRecord) => {
    if (order.user_id === userId) {
      res.write(`event: order_update\ndata: ${JSON.stringify(order)}\n\n`);
    }
  };

  orderEvents.on('order_update', onUpdate);
  const keepAlive = setInterval(() => {
    res.write(': keepalive\n\n');
  }, 15000);

  req.on('close', () => {
    clearInterval(keepAlive);
    orderEvents.off('order_update', onUpdate);
  });
});

apiRouter.get('/orders/:id', requireAuth, (req: AuthenticatedRequest, res) => {
  const db = getDb();
  const order = getOrder(db, req.user!.id, String(req.params.id));
  if (!order) {
    res.status(404).json({ error: 'Order not found' });
    return;
  }
  res.json({ order });
});

apiRouter.post('/orders/:id/advance', requireAuth, (req: AuthenticatedRequest, res) => {
  const db = getDb();
  const order = advanceOrderOnce(db, String(req.params.id), req.user!.id);
  if (!order) {
    res.status(404).json({ error: 'Order not found' });
    return;
  }
  res.json({ order });
});

apiRouter.post('/orders/:id/cancel', requireAuth, (req: AuthenticatedRequest, res) => {
  try {
    const db = getDb();
    const order = cancelOrder(db, req.user!.id, String(req.params.id));
    res.json({ order });
  } catch (err) {
    if (err instanceof GuardrailError) {
      res.status(400).json({ error: err.message, code: err.code });
      return;
    }
    res.status(500).json({ error: 'Cancel failed' });
  }
});

// Bonus: Group orders with shared link
apiRouter.post('/group-orders', requireAuth, (req: AuthenticatedRequest, res) => {
  const schema = z.object({
    title: z.string().min(1).default('Team Lunch'),
    restaurant_id: z.string().optional(),
  });
  const parsed = schema.safeParse(req.body ?? {});
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid group order payload' });
    return;
  }
  const db = getDb();
  const id = `GRP-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
  const now = new Date().toISOString();
  db.prepare(
    `INSERT INTO group_orders (id, host_user_id, restaurant_id, title, status, created_at)
     VALUES (?, ?, ?, ?, 'OPEN', ?)`
  ).run(id, req.user!.id, parsed.data.restaurant_id ?? null, parsed.data.title, now);
  res.status(201).json({ id, title: parsed.data.title, restaurant_id: parsed.data.restaurant_id ?? null });
});

apiRouter.get('/group-orders/:id', (req, res) => {
  const db = getDb();
  const group = db
    .prepare('SELECT * FROM group_orders WHERE id = ?')
    .get(String(req.params.id)) as
    | { id: string; host_user_id: string; restaurant_id: string | null; title: string; status: string; created_at: string }
    | undefined;
  if (!group) {
    res.status(404).json({ error: 'Group order not found' });
    return;
  }
  const items = db
    .prepare(
      `SELECT goi.id, goi.participant_name, goi.dish_id, goi.quantity, d.name as dish_name, d.price, d.veg_type, d.restaurant_id, r.name as restaurant_name
       FROM group_order_items goi
       JOIN dishes d ON goi.dish_id = d.id
       JOIN restaurants r ON d.restaurant_id = r.id
       WHERE goi.group_id = ?`
    )
    .all(group.id);
  res.json({ group, items });
});

apiRouter.post('/group-orders/:id/items', (req, res) => {
  const schema = z.object({
    participant_name: z.string().min(1),
    dish_id: z.string().min(1),
    quantity: z.number().int().min(1).max(20).default(1),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid group item payload' });
    return;
  }
  const db = getDb();
  const group = db
    .prepare('SELECT id, restaurant_id FROM group_orders WHERE id = ?')
    .get(String(req.params.id)) as { id: string; restaurant_id: string | null } | undefined;
  if (!group) {
    res.status(404).json({ error: 'Group order not found' });
    return;
  }
  const dish = db
    .prepare('SELECT id, restaurant_id FROM dishes WHERE id = ?')
    .get(parsed.data.dish_id) as { id: string; restaurant_id: string } | undefined;
  if (!dish) {
    res.status(404).json({ error: 'Dish not found' });
    return;
  }
  if (!group.restaurant_id) {
    db.prepare('UPDATE group_orders SET restaurant_id = ? WHERE id = ?').run(
      dish.restaurant_id,
      group.id
    );
  }
  db.prepare(
    `INSERT INTO group_order_items (id, group_id, participant_name, dish_id, quantity, created_at)
     VALUES (?, ?, ?, ?, ?, ?)`
  ).run(
    crypto.randomUUID(),
    group.id,
    parsed.data.participant_name,
    dish.id,
    parsed.data.quantity,
    new Date().toISOString()
  );
  res.status(201).json({ ok: true });
});

apiRouter.post('/group-orders/:id/import-to-cart', requireAuth, (req: AuthenticatedRequest, res) => {
  const db = getDb();
  const items = db
    .prepare('SELECT dish_id, quantity FROM group_order_items WHERE group_id = ?')
    .all(String(req.params.id)) as Array<{ dish_id: string; quantity: number }>;
  const errors: string[] = [];
  for (const item of items) {
    try {
      addToCart(db, req.user!, item.dish_id, item.quantity);
    } catch (err) {
      errors.push(err instanceof Error ? err.message : 'Skipped item');
    }
  }
  res.json({ cart: viewCart(db, req.user!), skipped_warnings: errors });
});
