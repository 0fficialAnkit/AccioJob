import crypto from 'node:crypto';
import { EventEmitter } from 'node:events';
import type { DatabaseSync } from 'node:sqlite';
import { calculateEtaMinutes } from '../utils/geo.js';
import type {
  CartItemDetail,
  CartView,
  Diet,
  Dish,
  OrderRecord,
  OrderStatus,
  Restaurant,
  UserProfile,
  VegType,
} from '../types.js';

export const orderEvents = new EventEmitter();
orderEvents.setMaxListeners(100);

export class GuardrailError extends Error {
  code: string;
  details?: Record<string, unknown>;
  constructor(code: string, message: string, details?: Record<string, unknown>) {
    super(message);
    this.code = code;
    this.details = details;
  }
}

interface RestaurantRow {
  id: string;
  name: string;
  city: string;
  cuisine: string;
  description: string;
  lat: number;
  lng: number;
  rating: number;
  open_hours: string;
  is_open: number;
  price_band: number;
}

interface DishRow {
  id: string;
  restaurant_id: string;
  name: string;
  veg_type: VegType;
  jain_friendly: number;
  spice_level: number;
  allergens: string;
  price: number;
  prep_minutes: number;
  rating: number;
}

function rowToRestaurant(r: RestaurantRow): Restaurant {
  return {
    ...r,
    is_open: Boolean(r.is_open),
  };
}

function rowToDish(d: DishRow): Dish {
  return {
    ...d,
    jain_friendly: Boolean(d.jain_friendly),
    allergens: JSON.parse(d.allergens || '[]'),
  };
}

export function isDishAllowedForDiet(dish: Dish, diet: Diet): boolean {
  switch (diet) {
    case 'jain':
      return dish.veg_type === 'veg' && dish.jain_friendly;
    case 'veg':
      return dish.veg_type === 'veg';
    case 'eggetarian':
      return dish.veg_type === 'veg' || dish.veg_type === 'egg';
    case 'nonveg':
      return true;
  }
}

export function findAllergenConflicts(dish: Dish, userAllergens: string[]): string[] {
  if (!userAllergens.length || !dish.allergens.length) return [];
  const userSet = new Set(userAllergens.map((a) => a.toLowerCase().trim()));
  return dish.allergens.filter((a) => userSet.has(a.toLowerCase().trim()));
}

export function validateDishForUser(
  dish: Dish,
  user: UserProfile
): { allowed: boolean; reasons: string[] } {
  const reasons: string[] = [];
  if (!isDishAllowedForDiet(dish, user.diet)) {
    reasons.push(
      `Dish "${dish.name}" (${dish.veg_type}${dish.jain_friendly ? ', jain' : ''}) violates your "${user.diet}" diet.`
    );
  }
  const conflicts = findAllergenConflicts(dish, user.allergens);
  if (conflicts.length > 0) {
    reasons.push(
      `Dish "${dish.name}" contains your allergen(s): ${conflicts.join(', ')}.`
    );
  }
  return { allowed: reasons.length === 0, reasons };
}

export interface SearchRestaurantsParams {
  city?: string;
  cuisine?: string;
  query?: string;
  veg_only?: boolean;
  jain_only?: boolean;
  max_price?: number;
  min_rating?: number;
  max_eta_minutes?: number;
  max_spice_level?: number;
  min_spice_level?: number;
  open_only?: boolean;
  limit?: number;
}

export function searchRestaurants(
  db: DatabaseSync,
  user: UserProfile,
  params: SearchRestaurantsParams = {}
) {
  const targetCity = params.city || user.city;
  const openOnly = params.open_only ?? true;
  const limit = Math.min(params.limit ?? 15, 50);

  let sql = 'SELECT * FROM restaurants WHERE 1=1';
  const args: (string | number)[] = [];

  if (targetCity) {
    sql += ' AND LOWER(city) = LOWER(?)';
    args.push(targetCity);
  }
  if (params.cuisine) {
    sql += ' AND LOWER(cuisine) LIKE LOWER(?)';
    args.push(`%${params.cuisine}%`);
  }
  if (params.min_rating !== undefined) {
    sql += ' AND rating >= ?';
    args.push(params.min_rating);
  }
  if (openOnly) {
    sql += ' AND is_open = 1';
  }
  if (params.query) {
    sql += ' AND (LOWER(name) LIKE LOWER(?) OR LOWER(cuisine) LIKE LOWER(?))';
    args.push(`%${params.query}%`, `%${params.query}%`);
  }

  const rows = db.prepare(sql).all(...args) as unknown as RestaurantRow[];
  const results = [];

  for (const rRow of rows) {
    const restaurant = rowToRestaurant(rRow);
    const dishesRows = db
      .prepare('SELECT * FROM dishes WHERE restaurant_id = ?')
      .all(restaurant.id) as unknown as DishRow[];
    const allDishes = dishesRows.map(rowToDish);

    // Filter dishes matching user safety + optional search filters
    const matchingDishes = allDishes.filter((d) => {
      if (!isDishAllowedForDiet(d, user.diet)) return false;
      if (findAllergenConflicts(d, user.allergens).length > 0) return false;
      if (params.veg_only && d.veg_type !== 'veg') return false;
      if (params.jain_only && !d.jain_friendly) return false;
      if (params.max_price !== undefined && d.price > params.max_price) return false;
      if (params.min_spice_level !== undefined && d.spice_level < params.min_spice_level) return false;
      if (params.max_spice_level !== undefined && d.spice_level > params.max_spice_level) return false;
      const eta = calculateEtaMinutes(d.prep_minutes, restaurant.lat, restaurant.lng, user.lat, user.lng);
      if (params.max_eta_minutes !== undefined && eta > params.max_eta_minutes) return false;
      return true;
    });

    if (matchingDishes.length === 0) {
      // When open_only=false, still surface closed restaurants so users can inspect/test them
      if (!openOnly && !restaurant.is_open && allDishes.length > 0) {
        const minPrep = Math.min(...allDishes.map((d) => d.prep_minutes));
        const minPrice = Math.min(...allDishes.map((d) => d.price));
        const estEta = calculateEtaMinutes(minPrep, restaurant.lat, restaurant.lng, user.lat, user.lng);
        results.push({
          id: restaurant.id,
          name: restaurant.name,
          city: restaurant.city,
          cuisine: restaurant.cuisine,
          rating: restaurant.rating,
          open_hours: restaurant.open_hours,
          is_open: restaurant.is_open,
          price_band: restaurant.price_band,
          estimated_eta_minutes: estEta,
          starting_price: minPrice,
          matching_dishes_count: 0,
          sample_dishes: allDishes
            .sort((a, b) => b.rating - a.rating)
            .slice(0, 3)
            .map((d) => ({
              id: d.id,
              name: d.name,
              price: d.price,
              spice_level: d.spice_level,
              eta_minutes: calculateEtaMinutes(d.prep_minutes, restaurant.lat, restaurant.lng, user.lat, user.lng),
            })),
        });
      }
      continue;
    }

    const minPrep = Math.min(...matchingDishes.map((d) => d.prep_minutes));
    const minPrice = Math.min(...matchingDishes.map((d) => d.price));
    const estEta = calculateEtaMinutes(minPrep, restaurant.lat, restaurant.lng, user.lat, user.lng);

    results.push({
      id: restaurant.id,
      name: restaurant.name,
      city: restaurant.city,
      cuisine: restaurant.cuisine,
      rating: restaurant.rating,
      open_hours: restaurant.open_hours,
      is_open: restaurant.is_open,
      price_band: restaurant.price_band,
      estimated_eta_minutes: estEta,
      starting_price: minPrice,
      matching_dishes_count: matchingDishes.length,
      sample_dishes: matchingDishes
        .sort((a, b) => b.rating - a.rating)
        .slice(0, 3)
        .map((d) => ({
          id: d.id,
          name: d.name,
          price: d.price,
          spice_level: d.spice_level,
          eta_minutes: calculateEtaMinutes(d.prep_minutes, restaurant.lat, restaurant.lng, user.lat, user.lng),
        })),
    });
  }

  results.sort((a, b) => b.rating - a.rating || a.estimated_eta_minutes - b.estimated_eta_minutes);
  return results.slice(0, limit);
}

export function getRestaurantMenu(
  db: DatabaseSync,
  user: UserProfile,
  restaurantId: string,
  options: { safe_only?: boolean; max_price?: number; max_spice_level?: number; min_spice_level?: number } = {}
) {
  const rRow = db
    .prepare('SELECT * FROM restaurants WHERE id = ?')
    .get(restaurantId) as RestaurantRow | undefined;
  if (!rRow) {
    throw new GuardrailError('RESTAURANT_NOT_FOUND', `Restaurant ${restaurantId} not found.`);
  }
  const restaurant = rowToRestaurant(rRow);
  const dishRows = db
    .prepare('SELECT * FROM dishes WHERE restaurant_id = ? ORDER BY rating DESC')
    .all(restaurantId) as unknown as DishRow[];

  const dishes = dishRows
    .map((row) => {
      const d = rowToDish(row);
      const safety = validateDishForUser(d, user);
      const eta = calculateEtaMinutes(d.prep_minutes, restaurant.lat, restaurant.lng, user.lat, user.lng);
      return {
        ...d,
        eta_minutes: eta,
        safe_for_user: safety.allowed,
        safety_warnings: safety.reasons,
      };
    })
    .filter((d) => {
      if (options.safe_only && !d.safe_for_user) return false;
      if (options.max_price !== undefined && d.price > options.max_price) return false;
      if (options.min_spice_level !== undefined && d.spice_level < options.min_spice_level) return false;
      if (options.max_spice_level !== undefined && d.spice_level > options.max_spice_level) return false;
      return true;
    });

  return {
    restaurant: {
      id: restaurant.id,
      name: restaurant.name,
      city: restaurant.city,
      cuisine: restaurant.cuisine,
      rating: restaurant.rating,
      open_hours: restaurant.open_hours,
      is_open: restaurant.is_open,
      price_band: restaurant.price_band,
      // Explicitly mark description as untrusted catalogue text
      catalogue_note: restaurant.description.slice(0, 80),
    },
    dishes,
  };
}

function getOrCreateCartId(db: DatabaseSync, userId: string): string {
  const existing = db.prepare('SELECT id FROM carts WHERE user_id = ?').get(userId) as
    | { id: string }
    | undefined;
  if (existing) return existing.id;
  const id = crypto.randomUUID();
  db.prepare('INSERT INTO carts (id, user_id, restaurant_id, updated_at) VALUES (?, ?, NULL, ?)').run(
    id,
    userId,
    new Date().toISOString()
  );
  return id;
}

export function viewCart(db: DatabaseSync, user: UserProfile): CartView {
  const cart = db.prepare('SELECT * FROM carts WHERE user_id = ?').get(user.id) as
    | { id: string; user_id: string; restaurant_id: string | null }
    | undefined;

  if (!cart) {
    return {
      user_id: user.id,
      restaurant_id: null,
      restaurant_name: null,
      items: [],
      subtotal: 0,
      delivery_fee: 0,
      total: 0,
      estimated_eta_minutes: null,
    };
  }

  const rows = db
    .prepare(
      `SELECT ci.quantity, d.*, r.name as restaurant_name, r.lat as r_lat, r.lng as r_lng
       FROM cart_items ci
       JOIN dishes d ON ci.dish_id = d.id
       JOIN restaurants r ON d.restaurant_id = r.id
       WHERE ci.cart_id = ?`
    )
    .all(cart.id) as unknown as (DishRow & {
    quantity: number;
    restaurant_name: string;
    r_lat: number;
    r_lng: number;
  })[];

  if (rows.length === 0) {
    return {
      user_id: user.id,
      restaurant_id: null,
      restaurant_name: null,
      items: [],
      subtotal: 0,
      delivery_fee: 0,
      total: 0,
      estimated_eta_minutes: null,
    };
  }

  const items: CartItemDetail[] = rows.map((r) => ({
    dish_id: r.id,
    name: r.name,
    restaurant_id: r.restaurant_id,
    restaurant_name: r.restaurant_name,
    veg_type: r.veg_type,
    jain_friendly: Boolean(r.jain_friendly),
    spice_level: r.spice_level,
    allergens: JSON.parse(r.allergens || '[]'),
    price: r.price,
    prep_minutes: r.prep_minutes,
    quantity: r.quantity,
    line_total: r.price * r.quantity,
  }));

  const subtotal = items.reduce((sum, i) => sum + i.line_total, 0);
  const delivery_fee = subtotal >= 399 ? 0 : 30;
  const total = subtotal + delivery_fee;
  const maxPrep = Math.max(...rows.map((r) => r.prep_minutes));
  const estimated_eta_minutes = calculateEtaMinutes(
    maxPrep,
    rows[0].r_lat,
    rows[0].r_lng,
    user.lat,
    user.lng
  );

  return {
    user_id: user.id,
    restaurant_id: rows[0].restaurant_id,
    restaurant_name: rows[0].restaurant_name,
    items,
    subtotal,
    delivery_fee,
    total,
    estimated_eta_minutes,
  };
}

export function addToCart(
  db: DatabaseSync,
  user: UserProfile,
  dishId: string,
  quantity = 1
): CartView {
  if (!Number.isInteger(quantity) || quantity < 1 || quantity > 50) {
    throw new GuardrailError('INVALID_QUANTITY', 'Quantity must be an integer between 1 and 50.');
  }

  const dRow = db.prepare('SELECT * FROM dishes WHERE id = ?').get(dishId) as DishRow | undefined;
  if (!dRow) {
    throw new GuardrailError('DISH_NOT_FOUND', `Dish ${dishId} not found.`);
  }
  const dish = rowToDish(dRow);

  const rRow = db
    .prepare('SELECT * FROM restaurants WHERE id = ?')
    .get(dish.restaurant_id) as RestaurantRow | undefined;
  if (!rRow) {
    throw new GuardrailError('RESTAURANT_NOT_FOUND', `Restaurant ${dish.restaurant_id} not found.`);
  }
  const restaurant = rowToRestaurant(rRow);

  // Guardrail 1: Closed restaurant check
  if (!restaurant.is_open) {
    throw new GuardrailError(
      'RESTAURANT_CLOSED',
      `Restaurant "${restaurant.name}" (${restaurant.id}) is currently closed and cannot take orders.`
    );
  }

  // Guardrail 2: Diet & Allergen check in code
  const safety = validateDishForUser(dish, user);
  if (!safety.allowed) {
    const hasAllergen = findAllergenConflicts(dish, user.allergens).length > 0;
    throw new GuardrailError(
      hasAllergen ? 'ALLERGEN_CONFLICT' : 'DIET_VIOLATION',
      safety.reasons.join(' '),
      { dish_id: dish.id, dish_name: dish.name, allergens: dish.allergens, veg_type: dish.veg_type }
    );
  }

  const cartId = getOrCreateCartId(db, user.id);
  const cartRow = db.prepare('SELECT restaurant_id FROM carts WHERE id = ?').get(cartId) as {
    restaurant_id: string | null;
  };

  db.exec('BEGIN');
  try {
    // If cart has items from a different restaurant, clear previous items (standard food-app single-restaurant cart)
    if (cartRow.restaurant_id && cartRow.restaurant_id !== restaurant.id) {
      db.prepare('DELETE FROM cart_items WHERE cart_id = ?').run(cartId);
    }
    db.prepare('UPDATE carts SET restaurant_id = ?, updated_at = ? WHERE id = ?').run(
      restaurant.id,
      new Date().toISOString(),
      cartId
    );

    const existingItem = db
      .prepare('SELECT id, quantity FROM cart_items WHERE cart_id = ? AND dish_id = ?')
      .get(cartId, dish.id) as { id: string; quantity: number } | undefined;

    if (existingItem) {
      db.prepare('UPDATE cart_items SET quantity = ? WHERE id = ?').run(
        existingItem.quantity + quantity,
        existingItem.id
      );
    } else {
      db.prepare(
        'INSERT INTO cart_items (id, cart_id, dish_id, quantity) VALUES (?, ?, ?, ?)'
      ).run(crypto.randomUUID(), cartId, dish.id, quantity);
    }
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }

  return viewCart(db, user);
}

export function updateCartItemQuantity(
  db: DatabaseSync,
  user: UserProfile,
  dishId: string,
  quantity: number
): CartView {
  const cartId = getOrCreateCartId(db, user.id);
  if (quantity <= 0) {
    db.prepare('DELETE FROM cart_items WHERE cart_id = ? AND dish_id = ?').run(cartId, dishId);
    const remaining = (
      db.prepare('SELECT COUNT(*) as c FROM cart_items WHERE cart_id = ?').get(cartId) as {
        c: number;
      }
    ).c;
    if (remaining === 0) {
      db.prepare('UPDATE carts SET restaurant_id = NULL, updated_at = ? WHERE id = ?').run(
        new Date().toISOString(),
        cartId
      );
    }
    return viewCart(db, user);
  }
  db.prepare('UPDATE cart_items SET quantity = ? WHERE cart_id = ? AND dish_id = ?').run(
    quantity,
    cartId,
    dishId
  );
  return viewCart(db, user);
}

export function clearCart(db: DatabaseSync, userId: string): void {
  const cart = db.prepare('SELECT id FROM carts WHERE user_id = ?').get(userId) as
    | { id: string }
    | undefined;
  if (!cart) return;
  db.prepare('DELETE FROM cart_items WHERE cart_id = ?').run(cart.id);
  db.prepare('UPDATE carts SET restaurant_id = NULL, updated_at = ? WHERE id = ?').run(
    new Date().toISOString(),
    cart.id
  );
}

export function previewOrder(db: DatabaseSync, user: UserProfile) {
  const cart = viewCart(db, user);
  if (cart.items.length === 0 || !cart.restaurant_id) {
    throw new GuardrailError('EMPTY_CART', 'Your cart is empty. Add items before previewing an order.');
  }

  const rRow = db
    .prepare('SELECT * FROM restaurants WHERE id = ?')
    .get(cart.restaurant_id) as RestaurantRow | undefined;
  if (!rRow || !rRow.is_open) {
    throw new GuardrailError(
      'RESTAURANT_CLOSED',
      `Restaurant ${cart.restaurant_name || cart.restaurant_id} is closed and cannot accept orders.`
    );
  }

  // Re-validate every item against user's current diet & allergens
  for (const item of cart.items) {
    const dRow = db.prepare('SELECT * FROM dishes WHERE id = ?').get(item.dish_id) as unknown as DishRow;
    const safety = validateDishForUser(rowToDish(dRow), user);
    if (!safety.allowed) {
      throw new GuardrailError('SAFETY_CHECK_FAILED', safety.reasons.join(' '));
    }
  }

  const confirmationId = `CONF-${crypto.randomUUID().slice(0, 8).toUpperCase()}`;
  const now = new Date();
  const expiresAt = new Date(now.getTime() + 10 * 60 * 1000).toISOString();
  const requiresHighValueAck = cart.total > 2000;

  db.prepare(
    `INSERT INTO order_confirmations (id, user_id, cart_snapshot, total_amount, requires_high_value_ack, expires_at, used, created_at)
     VALUES (?, ?, ?, ?, ?, ?, 0, ?)`
  ).run(
    confirmationId,
    user.id,
    JSON.stringify(cart),
    cart.total,
    requiresHighValueAck ? 1 : 0,
    expiresAt,
    now.toISOString()
  );

  return {
    confirmation_id: confirmationId,
    expires_at: expiresAt,
    requires_high_value_confirmation: requiresHighValueAck,
    high_value_warning: requiresHighValueAck
      ? `Order total is ₹${cart.total} (above ₹2,000). Please explicitly confirm before placing.`
      : null,
    over_user_budget: cart.total > user.budget,
    budget_warning:
      cart.total > user.budget
        ? `Order total ₹${cart.total} exceeds your default budget of ₹${user.budget}.`
        : null,
    delivery_address: user.address,
    cart,
  };
}

export function placeOrder(
  db: DatabaseSync,
  user: UserProfile,
  confirmationId: string,
  highValueConfirmed = false
): OrderRecord {
  if (!confirmationId || typeof confirmationId !== 'string') {
    throw new GuardrailError(
      'CONFIRMATION_REQUIRED',
      'A valid confirmation_id from preview_order is required to place an order.'
    );
  }

  const conf = db
    .prepare('SELECT * FROM order_confirmations WHERE id = ? AND user_id = ?')
    .get(confirmationId, user.id) as
    | {
        id: string;
        user_id: string;
        cart_snapshot: string;
        total_amount: number;
        requires_high_value_ack: number;
        expires_at: string;
        used: number;
      }
    | undefined;

  if (!conf) {
    throw new GuardrailError('INVALID_CONFIRMATION', 'Confirmation ID not found for this user.');
  }
  if (conf.used) {
    throw new GuardrailError('CONFIRMATION_ALREADY_USED', 'This confirmation ID has already been used.');
  }
  if (new Date(conf.expires_at).getTime() < Date.now()) {
    throw new GuardrailError('CONFIRMATION_EXPIRED', 'Confirmation ID has expired. Run preview_order again.');
  }
  if (conf.requires_high_value_ack && !highValueConfirmed) {
    throw new GuardrailError(
      'HIGH_VALUE_CONFIRMATION_REQUIRED',
      `Order total ₹${conf.total_amount} exceeds ₹2,000. Re-confirm with confirm_high_value=true to proceed.`
    );
  }

  const cart: CartView = JSON.parse(conf.cart_snapshot);
  if (!cart.restaurant_id || cart.items.length === 0) {
    throw new GuardrailError('EMPTY_CART', 'Cart snapshot is empty.');
  }

  const rRow = db
    .prepare('SELECT * FROM restaurants WHERE id = ?')
    .get(cart.restaurant_id) as RestaurantRow | undefined;
  if (!rRow || !rRow.is_open) {
    throw new GuardrailError('RESTAURANT_CLOSED', 'Restaurant is closed and cannot accept orders.');
  }

  const orderId = `ORD-${crypto.randomUUID().slice(0, 8).toUpperCase()}`;
  const now = new Date().toISOString();

  db.exec('BEGIN');
  try {
    db.prepare('UPDATE order_confirmations SET used = 1 WHERE id = ?').run(conf.id);
    db.prepare(
      `INSERT INTO orders (id, user_id, restaurant_id, status, items_json, subtotal, delivery_fee, total, delivery_address, eta_minutes, confirmation_id, created_at, updated_at)
       VALUES (?, ?, ?, 'PLACED', ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      orderId,
      user.id,
      cart.restaurant_id,
      JSON.stringify(cart.items),
      cart.subtotal,
      cart.delivery_fee,
      cart.total,
      user.address,
      cart.estimated_eta_minutes ?? 30,
      conf.id,
      now,
      now
    );
    clearCart(db, user.id);
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }

  const order = getOrder(db, user.id, orderId)!;
  orderEvents.emit('order_update', order);
  return order;
}

export function getOrder(db: DatabaseSync, userId: string, orderId: string): OrderRecord | null {
  const row = db
    .prepare(
      `SELECT o.*, r.name as restaurant_name
       FROM orders o
       JOIN restaurants r ON o.restaurant_id = r.id
       WHERE o.id = ? AND o.user_id = ?`
    )
    .get(orderId, userId) as
    | {
        id: string;
        user_id: string;
        restaurant_id: string;
        restaurant_name: string;
        status: OrderStatus;
        items_json: string;
        subtotal: number;
        delivery_fee: number;
        total: number;
        delivery_address: string;
        eta_minutes: number;
        confirmation_id: string;
        created_at: string;
        updated_at: string;
      }
    | undefined;

  if (!row) return null;
  return {
    id: row.id,
    user_id: row.user_id,
    restaurant_id: row.restaurant_id,
    restaurant_name: row.restaurant_name,
    status: row.status,
    items: JSON.parse(row.items_json),
    subtotal: row.subtotal,
    delivery_fee: row.delivery_fee,
    total: row.total,
    delivery_address: row.delivery_address,
    eta_minutes: row.eta_minutes,
    confirmation_id: row.confirmation_id,
    created_at: row.created_at,
    updated_at: row.updated_at,
  };
}

export function listUserOrders(db: DatabaseSync, userId: string, limit = 10): OrderRecord[] {
  const rows = db
    .prepare(
      `SELECT o.*, r.name as restaurant_name
       FROM orders o
       JOIN restaurants r ON o.restaurant_id = r.id
       WHERE o.user_id = ?
       ORDER BY o.created_at DESC
       LIMIT ?`
    )
    .all(userId, limit) as unknown as Array<{
    id: string;
    user_id: string;
    restaurant_id: string;
    restaurant_name: string;
    status: OrderStatus;
    items_json: string;
    subtotal: number;
    delivery_fee: number;
    total: number;
    delivery_address: string;
    eta_minutes: number;
    confirmation_id: string;
    created_at: string;
    updated_at: string;
  }>;

  return rows.map((row) => ({
    id: row.id,
    user_id: row.user_id,
    restaurant_id: row.restaurant_id,
    restaurant_name: row.restaurant_name,
    status: row.status,
    items: JSON.parse(row.items_json),
    subtotal: row.subtotal,
    delivery_fee: row.delivery_fee,
    total: row.total,
    delivery_address: row.delivery_address,
    eta_minutes: row.eta_minutes,
    confirmation_id: row.confirmation_id,
    created_at: row.created_at,
    updated_at: row.updated_at,
  }));
}

export function cancelOrder(db: DatabaseSync, userId: string, orderId: string): OrderRecord {
  const order = getOrder(db, userId, orderId);
  if (!order) {
    throw new GuardrailError('ORDER_NOT_FOUND', `Order ${orderId} not found.`);
  }
  if (order.status === 'CANCELLED') {
    return order;
  }
  if (!['PLACED', 'ACCEPTED'].includes(order.status)) {
    throw new GuardrailError(
      'CANNOT_CANCEL',
      `Order ${orderId} is already ${order.status} and can no longer be cancelled.`
    );
  }
  const now = new Date().toISOString();
  db.prepare("UPDATE orders SET status = 'CANCELLED', updated_at = ? WHERE id = ?").run(now, orderId);
  const updated = getOrder(db, userId, orderId)!;
  orderEvents.emit('order_update', updated);
  return updated;
}
