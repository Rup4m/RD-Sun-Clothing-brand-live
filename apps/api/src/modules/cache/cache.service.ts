import { Global, Injectable, Module, OnModuleDestroy } from '@nestjs/common';
import IORedis from 'ioredis';
import { env } from '../../config/env';

/**
 * Read-through cache for hot public reads (storefront catalog).
 * Namespaces are versioned: `bump('catalog')` invalidates everything in that namespace instantly.
 */
@Injectable()
export class CacheService implements OnModuleDestroy {
  private redis?: IORedis;
  private mem = new Map<string, { exp: number; v: string }>();
  private versions = new Map<string, number>();

  constructor() {
    const url = env().REDIS_URL;
    if (url && env().NODE_ENV !== 'test') this.redis = new IORedis(url, { maxRetriesPerRequest: 2, lazyConnect: false });
  }

  private async version(ns: string) {
    if (this.redis) return Number((await this.redis.get(`v:${ns}`).catch(() => '0')) ?? 0);
    return this.versions.get(ns) ?? 0;
  }

  async bump(ns: string) {
    if (this.redis) await this.redis.incr(`v:${ns}`).catch(() => undefined);
    else this.versions.set(ns, (this.versions.get(ns) ?? 0) + 1);
  }

  async wrap<T>(ns: string, key: string, ttlSec: number, fn: () => Promise<T>): Promise<T> {
    const full = `c:${ns}:${await this.version(ns)}:${key}`;
    if (this.redis) {
      const hit = await this.redis.get(full).catch(() => null);
      if (hit) return JSON.parse(hit) as T;
      const v = await fn();
      await this.redis.set(full, JSON.stringify(v), 'EX', ttlSec).catch(() => undefined);
      return v;
    }
    const hit = this.mem.get(full);
    if (hit && hit.exp > Date.now()) return JSON.parse(hit.v) as T;
    const v = await fn();
    if (this.mem.size > 2000) this.mem.clear();
    this.mem.set(full, { exp: Date.now() + ttlSec * 1000, v: JSON.stringify(v) });
    return v;
  }

  async onModuleDestroy() {
    await this.redis?.quit().catch(() => undefined);
  }
}

@Global()
@Module({ providers: [CacheService], exports: [CacheService] })
export class CacheModule {}
