import { Body, Controller, Delete, Get, Param, Patch, Post, Put, Query } from '@nestjs/common';
import { z } from 'zod';
import { AuthUser, CurrentUser, Permissions } from '../../common/decorators';
import { zod } from '../../common/pipes/zod.pipe';
import { BadRequest, Conflict, Forbidden, NotFound } from '../../common/utils/errors';
import { BdPhone, nextSequence } from '../../common/utils/misc';
import { PageQuery, paged } from '../../common/utils/pagination';
import { PrismaService } from '../../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import { AuthService } from '../auth/auth.service';
import { PERMISSIONS } from '../auth/permissions';
import { NotificationsService } from '../notifications/notifications.service';
import { MessagingService } from '../notifications/messaging.service';
import { SettingKey, SettingSchemas, SettingsService } from '../settings/settings.service';
import { PaymentsService } from '../payments/payments.service';
import { BD_DISTRICTS } from '../storefront/districts';

const StaffInput = z.object({
  name: z.string().trim().min(2).max(80),
  email: z.string().trim().toLowerCase().email().max(120),
  phone: BdPhone.optional().nullable().or(z.literal('').transform(() => null)),
  designation: z.string().max(60).optional().nullable(),
  warehouseId: z.string().optional().nullable(),
  roleIds: z.array(z.string()).min(1, 'Assign at least one role'),
  password: z.string().min(10, 'Initial password must be at least 10 characters').max(128).optional(),
});

@Controller('admin')
export class AdminController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly auth: AuthService,
    private readonly audit: AuditService,
    private readonly settings: SettingsService,
    private readonly notifier: NotificationsService,
    private readonly messaging: MessagingService,
    private readonly payments: PaymentsService,
  ) {}

  // ─── staff ───
  @Get('staff')
  @Permissions('staff.manage')
  async staff(@Query(zod(PageQuery)) q: PageQuery) {
    const where = { type: 'STAFF' as const, deletedAt: null, ...(q.q ? { OR: [{ name: { contains: q.q, mode: 'insensitive' as const } }, { email: { contains: q.q, mode: 'insensitive' as const } }] } : {}) };
    const [items, total] = await Promise.all([
      this.prisma.user.findMany({ where, orderBy: { name: 'asc' }, skip: (q.page - 1) * q.pageSize, take: q.pageSize, select: { id: true, name: true, email: true, phone: true, status: true, lastLoginAt: true, createdAt: true, staff: { include: { warehouse: { select: { code: true } } } }, roles: { select: { role: { select: { id: true, key: true, name: true } } } } } }),
      this.prisma.user.count({ where }),
    ]);
    return paged(items.map((u) => ({ ...u, roles: u.roles.map((r) => r.role) })), total, q);
  }

  /** Lightweight list for assignment pickers (any staff with orders.read can see names). */
  @Get('staff/directory')
  @Permissions('orders.read')
  directory() {
    return this.prisma.user.findMany({ where: { type: 'STAFF', status: 'ACTIVE', deletedAt: null }, orderBy: { name: 'asc' }, select: { id: true, name: true, roles: { select: { role: { select: { name: true } } } } } });
  }

  @Post('staff')
  @Permissions('staff.manage')
  async createStaff(@Body(zod(StaffInput)) b: z.infer<typeof StaffInput>, @CurrentUser() actor: AuthUser) {
    await this.guardRoleAssignment(b.roleIds, actor);
    if (await this.prisma.user.findFirst({ where: { OR: [{ email: b.email }, ...(b.phone ? [{ phone: b.phone }] : [])] } })) throw Conflict('A user with this email or phone already exists', 'DUPLICATE');
    const password = b.password ?? Math.random().toString(36).slice(2, 8) + Math.random().toString(36).slice(2, 8).toUpperCase() + '!7';
    const u = await this.prisma.tx(async (tx) => {
      const seq = await nextSequence(tx, 'staff');
      const user = await tx.user.create({
        data: {
          type: 'STAFF', name: b.name, email: b.email, phone: b.phone, status: 'ACTIVE', passwordHash: await this.auth.hashPassword(password),
          staff: { create: { employeeCode: `EMP-${String(seq).padStart(4, '0')}`, designation: b.designation, warehouseId: b.warehouseId } },
          roles: { create: b.roleIds.map((roleId) => ({ roleId })) },
        },
      });
      await this.audit.log({ actorId: actor.id, action: 'staff.create', entityType: 'User', entityId: user.id, summary: b.email }, tx);
      return user;
    });
    await this.messaging.send({ channel: 'EMAIL', to: b.email, template: 'staff.invite', subject: 'Your RD-Sun staff account', body: `Hi ${b.name},\n\nAn RD-Sun staff account was created for you.\nSign in at the admin portal with ${b.email}. ${b.password ? 'Use the password provided by your manager.' : `Temporary password: ${password}`}\nPlease change your password after signing in.` });
    return { id: u.id, temporaryPassword: b.password ? undefined : password };
  }

  @Put('staff/:id')
  @Permissions('staff.manage')
  async updateStaff(@Param('id') id: string, @Body(zod(StaffInput.omit({ password: true }))) b: Omit<z.infer<typeof StaffInput>, 'password'>, @CurrentUser() actor: AuthUser) {
    const target = await this.prisma.user.findFirst({ where: { id, type: 'STAFF' }, include: { roles: { include: { role: true } } } });
    if (!target) throw NotFound('Staff');
    await this.guardRoleAssignment(b.roleIds, actor);
    if (target.roles.some((r) => r.role.key === 'super_admin') && !actor.roles.includes('super_admin')) throw Forbidden('Only a super admin can edit a super admin');
    await this.ensureSuperAdminRemains(id, b.roleIds);
    await this.prisma.tx(async (tx) => {
      await tx.user.update({ where: { id }, data: { name: b.name, email: b.email, phone: b.phone } });
      await tx.staff.upsert({ where: { userId: id }, create: { userId: id, employeeCode: `EMP-${id.slice(-6)}`, designation: b.designation, warehouseId: b.warehouseId }, update: { designation: b.designation, warehouseId: b.warehouseId } });
      await tx.userRole.deleteMany({ where: { userId: id } });
      await tx.userRole.createMany({ data: b.roleIds.map((roleId) => ({ userId: id, roleId })) });
      await this.audit.log({ actorId: actor.id, action: 'staff.update', entityType: 'User', entityId: id, before: { roles: target.roles.map((r) => r.role.key) }, after: { roleIds: b.roleIds } }, tx);
    });
    this.auth.invalidatePrincipal(id);
    return { ok: true };
  }

  @Post('staff/:id/status')
  @Permissions('staff.manage')
  async staffStatus(@Param('id') id: string, @Body(zod(z.object({ status: z.enum(['ACTIVE', 'SUSPENDED']) }))) b: { status: 'ACTIVE' | 'SUSPENDED' }, @CurrentUser() actor: AuthUser) {
    if (id === actor.id) throw BadRequest('You cannot change your own status');
    if (b.status === 'SUSPENDED') await this.ensureSuperAdminRemains(id, []);
    await this.prisma.user.update({ where: { id }, data: { status: b.status } });
    if (b.status === 'SUSPENDED') await this.auth.logoutAll(id);
    this.auth.invalidatePrincipal(id);
    await this.audit.log({ actorId: actor.id, action: `staff.${b.status.toLowerCase()}`, entityType: 'User', entityId: id });
    return { ok: true };
  }

  @Post('staff/:id/reset-password')
  @Permissions('staff.manage')
  async resetStaffPassword(@Param('id') id: string, @Body(zod(z.object({ password: z.string().min(10).max(128) }))) b: { password: string }, @CurrentUser() actor: AuthUser) {
    const u = await this.prisma.user.findFirst({ where: { id, type: 'STAFF' }, include: { roles: { include: { role: true } } } });
    if (!u) throw NotFound('Staff');
    if (u.roles.some((r) => r.role.key === 'super_admin') && !actor.roles.includes('super_admin')) throw Forbidden();
    await this.prisma.user.update({ where: { id }, data: { passwordHash: await this.auth.hashPassword(b.password), failedLogins: 0, lockedUntil: null } });
    await this.auth.logoutAll(id);
    await this.audit.log({ actorId: actor.id, action: 'staff.password_reset', entityType: 'User', entityId: id });
    return { ok: true };
  }

  private async guardRoleAssignment(roleIds: string[], actor: AuthUser) {
    const roles = await this.prisma.role.findMany({ where: { id: { in: roleIds } } });
    if (roles.length !== roleIds.length) throw BadRequest('Unknown role');
    if (roles.some((r) => r.key === 'super_admin') && !actor.roles.includes('super_admin')) throw Forbidden('Only a super admin can grant Super Admin');
  }

  private async ensureSuperAdminRemains(userId: string, nextRoleIds: string[]) {
    const sa = await this.prisma.role.findUnique({ where: { key: 'super_admin' } });
    if (!sa || nextRoleIds.includes(sa.id)) return;
    const holders = await this.prisma.userRole.findMany({ where: { roleId: sa.id, user: { status: 'ACTIVE', deletedAt: null } } });
    if (holders.length === 1 && holders[0].userId === userId) throw Conflict('At least one active Super Admin must remain', 'LAST_SUPER_ADMIN');
  }

  // ─── roles & permissions ───
  @Get('roles')
  @Permissions('staff.manage')
  async roles() {
    const roles = await this.prisma.role.findMany({ orderBy: { createdAt: 'asc' }, include: { permissions: { include: { permission: true } }, _count: { select: { users: true } } } });
    return { roles: roles.map((r) => ({ ...r, permissions: r.permissions.map((p) => p.permission.key) })), catalogue: Object.entries(PERMISSIONS).map(([key, v]) => ({ key, ...v })) };
  }

  @Post('roles')
  @Permissions('roles.manage')
  async createRole(@Body(zod(z.object({ name: z.string().trim().min(2).max(60), description: z.string().max(200).optional(), permissions: z.array(z.string()).default([]) }))) b: { name: string; description?: string; permissions: string[] }, @CurrentUser() actor: AuthUser) {
    const key = b.name.toLowerCase().replace(/[^a-z0-9]+/g, '_').slice(0, 40);
    const perms = await this.prisma.permission.findMany({ where: { key: { in: b.permissions } } });
    const role = await this.prisma.role.create({ data: { key, name: b.name, description: b.description, permissions: { create: perms.map((p) => ({ permissionId: p.id })) } } });
    await this.audit.log({ actorId: actor.id, action: 'role.create', entityType: 'Role', entityId: role.id, summary: b.name });
    return role;
  }

  @Put('roles/:id')
  @Permissions('roles.manage')
  async updateRole(@Param('id') id: string, @Body(zod(z.object({ name: z.string().trim().min(2).max(60), description: z.string().max(200).optional().nullable(), permissions: z.array(z.string()) }))) b: { name: string; description?: string | null; permissions: string[] }, @CurrentUser() actor: AuthUser) {
    const role = await this.prisma.role.findUniqueOrThrow({ where: { id }, include: { permissions: { include: { permission: true } } } });
    if (role.key === 'super_admin') throw Forbidden('Super Admin permissions cannot be changed');
    const perms = await this.prisma.permission.findMany({ where: { key: { in: b.permissions } } });
    await this.prisma.tx(async (tx) => {
      await tx.role.update({ where: { id }, data: { name: b.name, description: b.description } });
      await tx.rolePermission.deleteMany({ where: { roleId: id } });
      await tx.rolePermission.createMany({ data: perms.map((p) => ({ roleId: id, permissionId: p.id })) });
      await this.audit.log({ actorId: actor.id, action: 'role.update', entityType: 'Role', entityId: id, before: role.permissions.map((p) => p.permission.key), after: b.permissions }, tx);
    });
    this.auth.invalidatePrincipal();
    return { ok: true };
  }

  @Delete('roles/:id')
  @Permissions('roles.manage')
  async deleteRole(@Param('id') id: string, @CurrentUser() actor: AuthUser) {
    const role = await this.prisma.role.findUniqueOrThrow({ where: { id }, include: { _count: { select: { users: true } } } });
    if (role.isSystem) throw Forbidden('Built-in roles cannot be deleted (you can edit their permissions)');
    if (role._count.users) throw Conflict('Role is assigned to staff', 'IN_USE');
    await this.prisma.role.delete({ where: { id } });
    await this.audit.log({ actorId: actor.id, action: 'role.delete', entityType: 'Role', entityId: id, summary: role.name });
    return { ok: true };
  }

  // ─── audit ───
  @Get('audit-logs')
  @Permissions('audit.read')
  async auditLogs(@Query(zod(PageQuery.extend({ actorId: z.string().optional(), entityType: z.string().optional(), action: z.string().optional(), from: z.coerce.date().optional(), to: z.coerce.date().optional() }))) q: PageQuery & { actorId?: string; entityType?: string; action?: string; from?: Date; to?: Date }) {
    const where = {
      ...(q.actorId ? { actorId: q.actorId } : {}),
      ...(q.entityType ? { entityType: q.entityType } : {}),
      ...(q.action ? { action: { contains: q.action } } : {}),
      ...(q.from || q.to ? { createdAt: { gte: q.from, lte: q.to } } : {}),
      ...(q.q ? { summary: { contains: q.q, mode: 'insensitive' as const } } : {}),
    };
    const [items, total] = await Promise.all([
      this.prisma.auditLog.findMany({ where, orderBy: { createdAt: 'desc' }, skip: (q.page - 1) * q.pageSize, take: q.pageSize, include: { actor: { select: { name: true } } } }),
      this.prisma.auditLog.count({ where }),
    ]);
    return paged(items, total, q);
  }

  @Get('messages')
  @Permissions('settings.manage')
  async messages(@Query(zod(PageQuery.extend({ status: z.enum(['QUEUED', 'SENT', 'FAILED', 'SKIPPED']).optional() }))) q: PageQuery & { status?: 'QUEUED' | 'SENT' | 'FAILED' | 'SKIPPED' }) {
    const where = q.status ? { status: q.status } : {};
    const [items, total] = await Promise.all([this.prisma.messageLog.findMany({ where, orderBy: { createdAt: 'desc' }, skip: (q.page - 1) * q.pageSize, take: q.pageSize }), this.prisma.messageLog.count({ where })]);
    return paged(items, total, q);
  }

  // ─── settings ───
  @Get('settings')
  @Permissions('settings.manage')
  async allSettings() {
    return { settings: await this.settings.all(), integrations: { payments: this.payments.gatewayStatus(), messaging: this.messaging.channels() }, districts: BD_DISTRICTS };
  }

  @Put('settings/:key')
  @Permissions('settings.manage')
  async setSetting(@Param('key') key: string, @Body() body: unknown, @CurrentUser() actor: AuthUser) {
    if (!(key in SettingSchemas)) throw NotFound('Setting');
    const value = await this.settings.set(key as SettingKey, body as never, actor.id);
    await this.audit.log({ actorId: actor.id, action: 'settings.update', entityType: 'Setting', entityId: key, after: value });
    return value;
  }

  @Get('shipping-zones')
  @Permissions('settings.manage')
  zones() {
    return this.prisma.shippingZone.findMany({ orderBy: [{ isDefault: 'asc' }, { name: 'asc' }] });
  }

  private ZoneInput = z.object({ name: z.string().trim().min(2).max(60), districts: z.array(z.string()).default([]), charge: z.coerce.number().min(0).max(5000), freeShippingThreshold: z.coerce.number().min(0).nullable().optional(), estimatedDays: z.string().max(30).nullable().optional(), isDefault: z.boolean().default(false), isActive: z.boolean().default(true) });

  @Post('shipping-zones')
  @Permissions('settings.manage')
  async createZone(@Body() body: unknown) {
    const b = this.ZoneInput.parse(body);
    if (b.isDefault) await this.prisma.shippingZone.updateMany({ data: { isDefault: false } });
    return this.prisma.shippingZone.create({ data: b });
  }

  @Put('shipping-zones/:id')
  @Permissions('settings.manage')
  async updateZone(@Param('id') id: string, @Body() body: unknown) {
    const b = this.ZoneInput.parse(body);
    if (b.isDefault) await this.prisma.shippingZone.updateMany({ where: { NOT: { id } }, data: { isDefault: false } });
    return this.prisma.shippingZone.update({ where: { id }, data: b });
  }

  @Delete('shipping-zones/:id')
  @Permissions('settings.manage')
  async deleteZone(@Param('id') id: string) {
    await this.prisma.shippingZone.delete({ where: { id } });
    return { ok: true };
  }

  // ─── notifications (own) ───
  @Get('notifications')
  notifications(@CurrentUser() user: AuthUser, @Query('unread') unread?: string, @Query('cursor') cursor?: string) {
    return this.notificationsSvc().list(user.id, { unread: unread === 'true', cursor });
  }

  @Get('notifications/count')
  async count(@CurrentUser() user: AuthUser) {
    return { unread: await this.notificationsSvc().unreadCount(user.id) };
  }

  @Post('notifications/read')
  async read(@CurrentUser() user: AuthUser, @Body(zod(z.object({ ids: z.array(z.string()).optional() }))) b: { ids?: string[] }) {
    await this.notificationsSvc().markRead(user.id, b.ids);
    return { ok: true };
  }

  private notificationsSvc() {
    return this.notifier;
  }

  // ─── global search (command palette) ───
  @Get('search')
  @Permissions('orders.read')
  async search(@Query('q') q = '', @CurrentUser() user: AuthUser) {
    const term = q.trim();
    if (term.length < 2) return { orders: [], products: [], customers: [] };
    const digits = term.replace(/\D/g, '');
    const [orders, products, customers] = await Promise.all([
      this.prisma.order.findMany({ where: { OR: [{ orderNumber: { contains: term.toUpperCase() } }, ...(digits.length >= 5 ? [{ shippingPhone: { contains: digits } }] : []), { shippingName: { contains: term, mode: 'insensitive' } }] }, take: 6, orderBy: { createdAt: 'desc' }, select: { id: true, orderNumber: true, shippingName: true, status: true } }),
      user.permissions.includes('*') || user.permissions.includes('products.read') ? this.prisma.product.findMany({ where: { deletedAt: null, OR: [{ name: { contains: term, mode: 'insensitive' } }, { variants: { some: { sku: { contains: term.toUpperCase() } } } }] }, take: 6, select: { id: true, name: true, status: true } }) : [],
      user.permissions.includes('*') || user.permissions.includes('customers.read') ? this.prisma.customer.findMany({ where: { OR: [{ name: { contains: term, mode: 'insensitive' } }, ...(digits.length >= 5 ? [{ phone: { contains: digits } }] : [])] }, take: 6, select: { id: true, name: true, phone: true } }) : [],
    ]);
    return { orders, products, customers };
  }

  @Patch('profile')
  async profile(@CurrentUser() user: AuthUser, @Body(zod(z.object({ name: z.string().trim().min(2).max(80) }))) b: { name: string }) {
    await this.prisma.user.update({ where: { id: user.id }, data: { name: b.name } });
    this.auth.invalidatePrincipal(user.id);
    return { ok: true };
  }
}
