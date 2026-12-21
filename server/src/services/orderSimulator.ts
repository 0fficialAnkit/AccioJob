import type { DatabaseSync } from 'node:sqlite';
import { getOrder, orderEvents } from './commerceService.js';
import type { OrderStatus } from '../types.js';

const NEXT_STATUS: Partial<Record<OrderStatus, OrderStatus>> = {
  PLACED: 'ACCEPTED',
  ACCEPTED: 'PREPARING',
  PREPARING: 'OUT_FOR_DELIVERY',
  OUT_FOR_DELIVERY: 'DELIVERED',
};

let simulatorTimer: NodeJS.Timeout | null = null;

export function advanceOrderOnce(db: DatabaseSync, orderId: string, userId: string) {
  const order = getOrder(db, userId, orderId);
  if (!order) return null;
  const next = NEXT_STATUS[order.status];
  if (!next) return order;
  const now = new Date().toISOString();
  db.prepare('UPDATE orders SET status = ?, updated_at = ? WHERE id = ?').run(next, now, orderId);
  const updated = getOrder(db, userId, orderId)!;
  orderEvents.emit('order_update', updated);
  return updated;
}

export function startOrderSimulator(db: DatabaseSync, intervalMs = 5000): void {
  if (simulatorTimer) return;
  simulatorTimer = setInterval(() => {
    try {
      const active = db
        .prepare(
          `SELECT id, user_id, status FROM orders
           WHERE status IN ('PLACED', 'ACCEPTED', 'PREPARING', 'OUT_FOR_DELIVERY')`
        )
        .all() as Array<{ id: string; user_id: string; status: OrderStatus }>;

      for (const row of active) {
        advanceOrderOnce(db, row.id, row.user_id);
      }
    } catch {
      // Ignore transient errors in background simulator
    }
  }, intervalMs);
  simulatorTimer.unref();
}

export function stopOrderSimulator(): void {
  if (simulatorTimer) {
    clearInterval(simulatorTimer);
    simulatorTimer = null;
  }
}
