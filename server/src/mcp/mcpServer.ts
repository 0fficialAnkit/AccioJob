import type { Request, Response } from 'express';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import { z } from 'zod';
import { getDb } from '../db/schema.js';
import { extractBearerToken } from '../middleware/auth.js';
import { getUserByToken } from '../services/authService.js';
import {
  addToCart,
  cancelOrder,
  getOrder,
  getRestaurantMenu,
  GuardrailError,
  listUserOrders,
  placeOrder,
  previewOrder,
  searchRestaurants,
  viewCart,
} from '../services/commerceService.js';
import type { UserProfile } from '../types.js';

function formatResult(data: unknown) {
  return {
    content: [{ type: 'text' as const, text: JSON.stringify(data, null, 2) }],
    structuredContent:
      typeof data === 'object' && data !== null && !Array.isArray(data)
        ? (data as Record<string, unknown>)
        : { result: data },
  };
}

function formatError(err: unknown) {
  if (err instanceof GuardrailError) {
    return {
      isError: true,
      content: [
        {
          type: 'text' as const,
          text: JSON.stringify({ error: err.code, message: err.message, details: err.details ?? null }),
        },
      ],
    };
  }
  const msg = err instanceof Error ? err.message : 'Unknown error';
  return {
    isError: true,
    content: [{ type: 'text' as const, text: JSON.stringify({ error: 'INTERNAL_ERROR', message: msg }) }],
  };
}

export function createTwiggyMcpServer(user: UserProfile): McpServer {
  const db = getDb();
  const server = new McpServer({
    name: 'twiggy-genie-mcp',
    version: '1.0.0',
  });

  server.registerTool(
    'search_restaurants',
    {
      title: 'Search Restaurants',
      description:
        'Search open restaurants in a city with optional filters for cuisine, veg/jain, max price, min rating, spice level, and delivery ETA.',
      inputSchema: {
        city: z.string().optional().describe('City name (defaults to user profile city)'),
        cuisine: z.string().optional().describe('Cuisine filter, e.g. South Indian, Biryani, Chinese'),
        query: z.string().optional().describe('Search text matching restaurant name or cuisine'),
        veg_only: z.boolean().optional().describe('Only include vegetarian dishes'),
        jain_only: z.boolean().optional().describe('Only include Jain-friendly dishes'),
        max_price: z.number().optional().describe('Maximum dish price in INR'),
        min_rating: z.number().optional().describe('Minimum restaurant rating (1-5)'),
        max_eta_minutes: z.number().optional().describe('Maximum delivery ETA in minutes'),
        min_spice_level: z.number().min(1).max(5).optional().describe('Minimum spice level (1-5)'),
        max_spice_level: z.number().min(1).max(5).optional().describe('Maximum spice level (1-5)'),
        open_only: z.boolean().optional().describe('Exclude closed restaurants (default true)'),
        limit: z.number().int().min(1).max(50).optional().describe('Max results to return'),
      },
    },
    async (args) => {
      try {
        const restaurants = searchRestaurants(db, user, args);
        return formatResult({ city: args.city || user.city, count: restaurants.length, restaurants });
      } catch (err) {
        return formatError(err);
      }
    }
  );

  server.registerTool(
    'get_menu',
    {
      title: 'Get Restaurant Menu',
      description:
        'Get the menu and dishes for a restaurant by restaurant_id (e.g. R001). Includes dish prices, spice levels, allergens, and safety flags for the current user.',
      inputSchema: {
        restaurant_id: z.string().describe('Restaurant ID (e.g. R001)'),
        safe_only: z.boolean().optional().describe('If true, only return dishes safe for user diet/allergens'),
        max_price: z.number().optional().describe('Filter dishes up to this price in INR'),
        min_spice_level: z.number().min(1).max(5).optional().describe('Minimum spice level (1-5)'),
        max_spice_level: z.number().min(1).max(5).optional().describe('Maximum spice level (1-5)'),
      },
    },
    async ({ restaurant_id, safe_only, max_price, min_spice_level, max_spice_level }) => {
      try {
        const menu = getRestaurantMenu(db, user, restaurant_id, {
          safe_only,
          max_price,
          min_spice_level,
          max_spice_level,
        });
        return formatResult(menu);
      } catch (err) {
        return formatError(err);
      }
    }
  );

  server.registerTool(
    'add_to_cart',
    {
      title: 'Add Dish to Cart',
      description:
        'Add a dish (by dish_id, e.g. D0001) to the authenticated user cart. Enforces diet, allergen, and open-restaurant guardrails.',
      inputSchema: {
        dish_id: z.string().describe('Dish ID (e.g. D0001)'),
        quantity: z.number().int().min(1).max(50).default(1).describe('Quantity to add'),
      },
    },
    async ({ dish_id, quantity }) => {
      try {
        const cart = addToCart(db, user, dish_id, quantity);
        return formatResult({ status: 'added', cart });
      } catch (err) {
        return formatError(err);
      }
    }
  );

  server.registerTool(
    'view_cart',
    {
      title: 'View Cart',
      description: 'View the current user cart, items, subtotal, delivery fee, total, and estimated ETA.',
      inputSchema: {},
    },
    async () => {
      try {
        const cart = viewCart(db, user);
        return formatResult(cart);
      } catch (err) {
        return formatError(err);
      }
    }
  );

  server.registerTool(
    'preview_order',
    {
      title: 'Preview Order',
      description:
        'Preview the current cart and generate a short-lived confirmation_id required by place_order. Flags orders above ₹2,000.',
      inputSchema: {},
    },
    async () => {
      try {
        const preview = previewOrder(db, user);
        return formatResult(preview);
      } catch (err) {
        return formatError(err);
      }
    }
  );

  server.registerTool(
    'place_order',
    {
      title: 'Place Order',
      description:
        'Place the order using a valid, unexpired confirmation_id returned by preview_order. Orders over ₹2,000 require confirm_high_value=true.',
      inputSchema: {
        confirmation_id: z.string().describe('Confirmation ID from preview_order'),
        confirm_high_value: z
          .boolean()
          .optional()
          .describe('Must be true when order total exceeds ₹2,000'),
      },
    },
    async ({ confirmation_id, confirm_high_value }) => {
      try {
        const order = placeOrder(db, user, confirmation_id, Boolean(confirm_high_value));
        return formatResult({ status: 'placed', order });
      } catch (err) {
        return formatError(err);
      }
    }
  );

  server.registerTool(
    'track_order',
    {
      title: 'Track Order',
      description: 'Track the status of an order by order_id, or omit order_id to list recent orders.',
      inputSchema: {
        order_id: z.string().optional().describe('Order ID to track (e.g. ORD-XXXXXXXX)'),
      },
    },
    async ({ order_id }) => {
      try {
        if (order_id) {
          const order = getOrder(db, user.id, order_id);
          if (!order) {
            return formatError(new GuardrailError('ORDER_NOT_FOUND', `Order ${order_id} not found.`));
          }
          return formatResult({ order });
        }
        const orders = listUserOrders(db, user.id, 10);
        return formatResult({ orders });
      } catch (err) {
        return formatError(err);
      }
    }
  );

  server.registerTool(
    'cancel_order',
    {
      title: 'Cancel Order',
      description: 'Cancel an order if it is still in PLACED or ACCEPTED status.',
      inputSchema: {
        order_id: z.string().describe('Order ID to cancel'),
      },
    },
    async ({ order_id }) => {
      try {
        const order = cancelOrder(db, user.id, order_id);
        return formatResult({ status: 'cancelled', order });
      } catch (err) {
        return formatError(err);
      }
    }
  );

  return server;
}

export async function handleMcpRequest(req: Request, res: Response): Promise<void> {
  const token = extractBearerToken(req);
  if (!token) {
    res.status(401).json({
      jsonrpc: '2.0',
      error: { code: -32001, message: 'Unauthorized: missing Bearer token' },
      id: null,
    });
    return;
  }

  const db = getDb();
  const user = getUserByToken(db, token);
  if (!user) {
    res.status(401).json({
      jsonrpc: '2.0',
      error: { code: -32001, message: 'Unauthorized: invalid Bearer token' },
      id: null,
    });
    return;
  }

  const server = createTwiggyMcpServer(user);
  const transport = new StreamableHTTPServerTransport({
    sessionIdGenerator: undefined,
  });

  res.on('close', () => {
    transport.close().catch(() => {});
    server.close().catch(() => {});
  });

  await server.connect(transport);
  await transport.handleRequest(req, res, req.body);
}
