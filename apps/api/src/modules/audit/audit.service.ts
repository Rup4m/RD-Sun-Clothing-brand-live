import { CallHandler, ExecutionContext, Injectable, Logger, NestInterceptor } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { Observable, tap } from 'rxjs';
import { PrismaService, Tx } from '../../prisma/prisma.service';
import type { RequestWithUser } from '../../common/decorators';

export interface AuditEntry {
  actorId?: string | null;
  action: string;
  entityType: string;
  entityId?: string | null;
  summary?: string;
  before?: unknown;
  after?: unknown;
  ip?: string;
  userAgent?: string;
}

@Injectable()
export class AuditService {
  private readonly logger = new Logger('Audit');
  constructor(private readonly prisma: PrismaService) {}

  async log(e: AuditEntry, tx?: Tx) {
    const db = tx ?? this.prisma;
    try {
      await db.auditLog.create({
        data: {
          actorId: e.actorId ?? null,
          action: e.action,
          entityType: e.entityType,
          entityId: e.entityId ?? null,
          summary: e.summary?.slice(0, 500),
          before: (e.before ?? undefined) as Prisma.InputJsonValue | undefined,
          after: (e.after ?? undefined) as Prisma.InputJsonValue | undefined,
          ip: e.ip,
          userAgent: e.userAgent?.slice(0, 250),
        },
      });
    } catch (err) {
      if (tx) throw err;
      this.logger.error(`Failed to write audit log ${e.action}`, err as Error);
    }
  }
}

/** Records every successful state-changing request made by staff (staff activity log). */
@Injectable()
export class ActivityInterceptor implements NestInterceptor {
  constructor(private readonly audit: AuditService) {}

  intercept(ctx: ExecutionContext, next: CallHandler): Observable<unknown> {
    const req = ctx.switchToHttp().getRequest<RequestWithUser>();
    if (req.method === 'GET' || req.method === 'HEAD' || req.method === 'OPTIONS') return next.handle();
    return next.handle().pipe(
      tap(() => {
        if (req.user?.type !== 'STAFF') return;
        const route = (req.route?.path as string | undefined) ?? req.path;
        const id = (req.params?.id as string | undefined) ?? null;
        void this.audit.log({
          actorId: req.user.id,
          action: `${req.method} ${route}`,
          entityType: 'activity',
          entityId: id,
          summary: `${req.user.name} ${req.method} ${req.originalUrl}`.slice(0, 500),
          ip: req.ip,
          userAgent: req.headers['user-agent'],
        });
      }),
    );
  }
}
