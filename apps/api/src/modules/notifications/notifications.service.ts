import { Injectable, Logger } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';

export interface NotifyInput {
  type: string;
  title: string;
  body?: string;
  link?: string;
  data?: Record<string, unknown>;
}

@Injectable()
export class NotificationsService {
  private readonly log = new Logger('Notifications');
  constructor(private readonly prisma: PrismaService) {}

  /** Notify every active staff member who holds `permission` (super admins always included). */
  async notifyPermission(permission: string, n: NotifyInput) {
    try {
      const users = await this.prisma.user.findMany({
        where: {
          type: 'STAFF',
          status: 'ACTIVE',
          deletedAt: null,
          roles: { some: { role: { OR: [{ key: 'super_admin' }, { permissions: { some: { permission: { key: permission } } } }] } } },
        },
        select: { id: true },
      });
      if (!users.length) return;
      await this.prisma.notification.createMany({
        data: users.map((u) => ({ userId: u.id, type: n.type, title: n.title, body: n.body, link: n.link, data: n.data as Prisma.InputJsonValue })),
      });
    } catch (e) {
      this.log.error(`notifyPermission failed: ${(e as Error).message}`);
    }
  }

  async notifyUser(userId: string, n: NotifyInput) {
    await this.prisma.notification.create({ data: { userId, type: n.type, title: n.title, body: n.body, link: n.link, data: n.data as Prisma.InputJsonValue } });
  }

  list(userId: string, opts: { unread?: boolean; take?: number; cursor?: string }) {
    return this.prisma.notification.findMany({
      where: { userId, ...(opts.unread ? { readAt: null } : {}) },
      orderBy: { createdAt: 'desc' },
      take: Math.min(opts.take ?? 30, 100),
      ...(opts.cursor ? { skip: 1, cursor: { id: opts.cursor } } : {}),
    });
  }

  unreadCount(userId: string) {
    return this.prisma.notification.count({ where: { userId, readAt: null } });
  }

  async markRead(userId: string, ids?: string[]) {
    await this.prisma.notification.updateMany({ where: { userId, readAt: null, ...(ids?.length ? { id: { in: ids } } : {}) }, data: { readAt: new Date() } });
  }
}
