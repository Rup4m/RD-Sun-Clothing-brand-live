import { Injectable, Logger } from '@nestjs/common';
import { Cron, CronExpression } from '@nestjs/schedule';
import IORedis from 'ioredis';
import { PrismaService } from '../../prisma/prisma.service';
import { env } from '../../config/env';
import { OrdersService } from '../orders/orders.service';
import { ShipmentsService } from '../couriers/shipments.service';
import { InventoryService } from '../inventory/inventory.service';

/**
 * Periodic jobs. When several API replicas run, a Redis lock ensures each job runs once per tick.
 */
@Injectable()
export class SchedulerService {
  private readonly log = new Logger('Scheduler');
  private redis?: IORedis;

  constructor(
    private readonly prisma: PrismaService,
    private readonly orders: OrdersService,
    private readonly shipments: ShipmentsService,
    private readonly inventory: InventoryService,
  ) {
    if (env().REDIS_URL && env().NODE_ENV !== 'test') this.redis = new IORedis(env().REDIS_URL!, { maxRetriesPerRequest: 2 });
  }

  private async once(name: string, ttlSec: number, fn: () => Promise<unknown>) {
    if (!env().JOBS_ENABLED) return;
    if (this.redis) {
      const ok = await this.redis.set(`lock:${name}`, '1', 'EX', ttlSec, 'NX').catch(() => null);
      if (!ok) return;
    }
    try {
      const r = await fn();
      if (r) this.log.log(`${name}: ${JSON.stringify(r)}`);
    } catch (e) {
      this.log.error(`${name} failed: ${(e as Error).message}`);
    }
  }

  /** Release stock held by unpaid online orders whose payment window expired. */
  @Cron(CronExpression.EVERY_MINUTE)
  expireReservations() {
    return this.once('expire-reservations', 50, async () => {
      const n = await this.orders.expireUnpaid();
      return n ? { cancelled: n } : null;
    });
  }

  @Cron('*/30 * * * *')
  syncCourierTracking() {
    return this.once('courier-sync', 25 * 60, async () => {
      const n = await this.shipments.syncActive();
      return n ? { updated: n } : null;
    });
  }

  @Cron('*/15 * * * *')
  stockAlerts() {
    return this.once('stock-alerts', 10 * 60, async () => {
      await this.inventory.raiseStockAlerts();
      return null;
    });
  }

  @Cron(CronExpression.EVERY_DAY_AT_3AM)
  cleanup() {
    return this.once('cleanup', 3600, async () => {
      const now = new Date();
      const [s, v, c] = await Promise.all([
        this.prisma.session.deleteMany({ where: { OR: [{ expiresAt: { lt: now } }, { revokedAt: { lt: new Date(now.getTime() - 7 * 86400_000) } }] } }),
        this.prisma.verificationToken.deleteMany({ where: { expiresAt: { lt: new Date(now.getTime() - 86400_000) } } }),
        this.prisma.cart.deleteMany({ where: { customerId: null, updatedAt: { lt: new Date(now.getTime() - 45 * 86400_000) } } }),
      ]);
      const n = await this.prisma.notification.deleteMany({ where: { readAt: { lt: new Date(now.getTime() - 90 * 86400_000) } } });
      return { sessions: s.count, tokens: v.count, guestCarts: c.count, notifications: n.count };
    });
  }
}
