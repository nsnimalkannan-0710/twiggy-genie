import type { PrismaClient } from '@prisma/client';
import { ACTIVE_LIFECYCLE_STEPS, type OrderStatus } from '@twiggy/shared';
import { prisma as defaultPrisma } from '../db.js';

const STATUS_NOTES: Record<OrderStatus, string> = {
  PLACED: 'Order placed and sent to restaurant.',
  ACCEPTED: 'Restaurant accepted your order.',
  PREPARING: 'Chef is preparing your food.',
  OUT_FOR_DELIVERY: 'Delivery partner picked up your order and is on the way.',
  DELIVERED: 'Order delivered. Enjoy your meal!',
  CANCELLED: 'Order cancelled.',
};

export function getNextLifecycleStatus(current: string): OrderStatus | null {
  const idx = ACTIVE_LIFECYCLE_STEPS.indexOf(current as OrderStatus);
  if (idx === -1 || idx >= ACTIVE_LIFECYCLE_STEPS.length - 1) return null;
  return ACTIVE_LIFECYCLE_STEPS[idx + 1];
}

/**
 * Advances all eligible active orders by one lifecycle step if they have spent
 * at least `minAgeMs` in their current status.
 */
export async function advanceOrdersOnce(
  minAgeMs: number,
  db: PrismaClient = defaultPrisma,
): Promise<number> {
  const cutoff = new Date(Date.now() - Math.max(0, minAgeMs));
  const candidates = await db.order.findMany({
    where: {
      status: { in: ['PLACED', 'ACCEPTED', 'PREPARING', 'OUT_FOR_DELIVERY'] },
      statusUpdatedAt: { lte: cutoff },
    },
    select: { id: true, status: true },
    take: 50,
  });

  let advanced = 0;
  for (const order of candidates) {
    const nextStatus = getNextLifecycleStatus(order.status);
    if (!nextStatus) continue;

    const updated = await db.$transaction(async (tx) => {
      const res = await tx.order.updateMany({
        where: { id: order.id, status: order.status },
        data: { status: nextStatus, statusUpdatedAt: new Date() },
      });
      if (res.count === 1) {
        await tx.orderEvent.create({
          data: {
            orderId: order.id,
            status: nextStatus,
            note: STATUS_NOTES[nextStatus],
          },
        });
        return true;
      }
      return false;
    });

    if (updated) advanced++;
  }
  return advanced;
}

export function startOrderSimulator(
  intervalMs: number,
  db: PrismaClient = defaultPrisma,
): NodeJS.Timeout | null {
  if (!Number.isFinite(intervalMs) || intervalMs <= 0) return null;
  const pollMs = Math.max(1000, Math.min(intervalMs, 5000));
  const timer = setInterval(() => {
    advanceOrdersOnce(intervalMs, db).catch((err) => {
      console.error('Order simulator tick failed:', err);
    });
  }, pollMs);
  timer.unref();
  return timer;
}
