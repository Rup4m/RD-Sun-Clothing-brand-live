import { Injectable, Logger, OnModuleDestroy } from '@nestjs/common';
import { Queue, Worker, JobsOptions } from 'bullmq';
import IORedis from 'ioredis';
import { env } from '../../config/env';

type Handler = (data: any) => Promise<void>; // eslint-disable-line @typescript-eslint/no-explicit-any

/**
 * Background jobs. Uses BullMQ when REDIS_URL is configured (production), otherwise runs
 * jobs in-process with simple retry so development works without Redis.
 */
@Injectable()
export class QueueService implements OnModuleDestroy {
  private readonly log = new Logger('Queue');
  private connection?: IORedis;
  private queues = new Map<string, Queue>();
  private workers: Worker[] = [];
  private handlers = new Map<string, Handler>();

  get usingRedis() {
    return !!env().REDIS_URL;
  }

  private conn() {
    if (!this.connection) this.connection = new IORedis(env().REDIS_URL!, { maxRetriesPerRequest: null });
    return this.connection;
  }

  /** Register a handler for `queue:job`. Must be called during module init. */
  process(queue: string, handler: Handler) {
    this.handlers.set(queue, handler);
    if (!this.usingRedis || env().NODE_ENV === 'test') return;
    const w = new Worker(
      queue,
      async (job) => {
        await handler(job.data);
      },
      { connection: this.conn(), concurrency: 5 },
    );
    w.on('failed', (job, err) => this.log.warn(`Job ${queue}#${job?.id} failed (attempt ${job?.attemptsMade}): ${err.message}`));
    this.workers.push(w);
  }

  async add(queue: string, data: unknown, opts: JobsOptions = {}) {
    const options: JobsOptions = { attempts: 5, backoff: { type: 'exponential', delay: 5_000 }, removeOnComplete: 1000, removeOnFail: 5000, ...opts };
    if (this.usingRedis && env().NODE_ENV !== 'test') {
      let q = this.queues.get(queue);
      if (!q) {
        q = new Queue(queue, { connection: this.conn() });
        this.queues.set(queue, q);
      }
      await q.add(queue, data, options);
      return;
    }
    // In-process fallback
    const handler = this.handlers.get(queue);
    if (!handler) return this.log.warn(`No handler registered for queue ${queue}`);
    const attempts = options.attempts ?? 1;
    const run = async (attempt: number) => {
      try {
        await handler(data);
      } catch (e) {
        if (attempt < attempts) setTimeout(() => void run(attempt + 1), Math.min(60_000, 2 ** attempt * 1000));
        else this.log.error(`Inline job ${queue} failed permanently: ${(e as Error).message}`);
      }
    };
    setTimeout(() => void run(1), Number(options.delay ?? 0));
  }

  async onModuleDestroy() {
    await Promise.allSettled(this.workers.map((w) => w.close()));
    await Promise.allSettled([...this.queues.values()].map((q) => q.close()));
    await this.connection?.quit().catch(() => undefined);
  }
}
