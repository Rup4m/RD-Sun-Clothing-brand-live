import { Injectable, Logger } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { hash, verify } from '@node-rs/argon2';
import type { Request, Response } from 'express';
import { PrismaService } from '../../prisma/prisma.service';
import { env } from '../../config/env';
import { AuthUser } from '../../common/decorators';
import { BadRequest, Conflict, DomainError } from '../../common/utils/errors';
import { normalizeBdPhone, otp, randomToken, sha256 } from '../../common/utils/misc';
import { MessagingService } from '../notifications/messaging.service';
import { AuditService } from '../audit/audit.service';

const ARGON = { memoryCost: 19456, timeCost: 2, parallelism: 1 } as const;
const MAX_FAILED = 5;
const LOCK_MINUTES = 15;

export const COOKIE = { access: 'rd_at', refresh: 'rd_rt', csrf: 'rd_csrf' } as const;

@Injectable()
export class AuthService {
  private readonly log = new Logger('Auth');
  /** Short-lived cache of resolved principals to avoid a DB hit on every request. */
  private principalCache = new Map<string, { at: number; user: AuthUser }>();

  constructor(
    private readonly prisma: PrismaService,
    private readonly jwt: JwtService,
    private readonly messaging: MessagingService,
    private readonly audit: AuditService,
  ) {}

  hashPassword(pw: string) {
    return hash(pw, ARGON);
  }

  async verifyPassword(hashStr: string | null, pw: string) {
    if (!hashStr) return false;
    try {
      return await verify(hashStr, pw);
    } catch {
      return false;
    }
  }

  invalidatePrincipal(userId?: string) {
    if (userId) this.principalCache.delete(userId);
    else this.principalCache.clear();
  }

  async loadPrincipal(userId: string, viaCookie: boolean): Promise<AuthUser | null> {
    const hit = this.principalCache.get(userId);
    if (hit && Date.now() - hit.at < 30_000) return { ...hit.user, viaCookie };
    const u = await this.prisma.user.findUnique({
      where: { id: userId },
      include: { roles: { include: { role: { include: { permissions: { include: { permission: true } } } } } }, customer: { select: { id: true } } },
    });
    if (!u || u.deletedAt || u.status === 'SUSPENDED') return null;
    const roles = u.roles.map((r) => r.role.key);
    const perms = new Set<string>();
    if (roles.includes('super_admin')) perms.add('*');
    for (const r of u.roles) for (const rp of r.role.permissions) perms.add(rp.permission.key);
    const user: AuthUser = {
      id: u.id,
      type: u.type,
      name: u.name,
      email: u.email,
      phone: u.phone,
      customerId: u.customer?.id ?? null,
      roles,
      permissions: [...perms],
      viaCookie,
    };
    this.principalCache.set(userId, { at: Date.now(), user });
    return user;
  }

  // ───────────────────────── login / tokens ─────────────────────────

  async login(identifier: string, password: string, req: Request, res: Response, scope: 'staff' | 'customer' | 'any') {
    // 'any' = the shared storefront sign-in page: customers and staff both log in there and the UI routes them.
    const id = identifier.trim().toLowerCase();
    const phone = normalizeBdPhone(id);
    const user = await this.prisma.user.findFirst({
      where: { deletedAt: null, OR: [{ email: id }, ...(phone ? [{ phone }] : [])] },
    });
    const generic = new DomainError('Invalid credentials', 'INVALID_CREDENTIALS', 401);
    if (!user) {
      await this.hashPassword(password); // equalise timing
      throw generic;
    }
    if (user.lockedUntil && user.lockedUntil > new Date()) {
      throw new DomainError('Too many failed attempts. Try again later.', 'ACCOUNT_LOCKED', 423);
    }
    const ok = await this.verifyPassword(user.passwordHash, password);
    if (!ok) {
      const failed = user.failedLogins + 1;
      await this.prisma.user.update({
        where: { id: user.id },
        data: { failedLogins: failed >= MAX_FAILED ? 0 : failed, lockedUntil: failed >= MAX_FAILED ? new Date(Date.now() + LOCK_MINUTES * 60_000) : null },
      });
      throw generic;
    }
    if (user.status === 'SUSPENDED') throw new DomainError('Account suspended', 'ACCOUNT_SUSPENDED', 403);
    if (scope === 'staff' && user.type !== 'STAFF') throw generic;
    if (scope === 'customer' && user.type !== 'CUSTOMER') throw generic;

    await this.prisma.user.update({ where: { id: user.id }, data: { failedLogins: 0, lockedUntil: null, lastLoginAt: new Date(), status: 'ACTIVE' } });
    await this.issueSession(user.id, req, res);
    if (user.type === 'STAFF') await this.audit.log({ actorId: user.id, action: 'auth.login', entityType: 'User', entityId: user.id, ip: req.ip });
    return this.loadPrincipal(user.id, true);
  }

  async issueSession(userId: string, req: Request, res: Response, familyId?: string) {
    const refresh = randomToken(48);
    const session = await this.prisma.session.create({
      data: {
        userId,
        familyId: familyId ?? randomToken(12),
        tokenHash: sha256(refresh),
        expiresAt: new Date(Date.now() + env().REFRESH_TTL_DAYS * 86400_000),
        userAgent: req.headers['user-agent']?.slice(0, 250),
        ip: req.ip,
      },
    });
    const access = await this.jwt.signAsync({ sub: userId, sid: session.id }, { expiresIn: env().JWT_ACCESS_TTL_SECONDS });
    this.setCookies(res, access, refresh);
    return { session, access, refresh };
  }

  /** Refresh-token rotation with reuse detection. */
  async refresh(req: Request, res: Response) {
    const token = req.cookies?.[COOKIE.refresh] ?? (req.body as { refreshToken?: string })?.refreshToken;
    if (!token) throw new DomainError('No refresh token', 'NO_REFRESH', 401);
    const s = await this.prisma.session.findUnique({ where: { tokenHash: sha256(token) } });
    if (!s) throw new DomainError('Invalid session', 'INVALID_SESSION', 401);
    if (s.revokedAt) {
      // Reuse of a rotated token ⇒ likely theft. Kill the whole family.
      await this.prisma.session.updateMany({ where: { familyId: s.familyId, revokedAt: null }, data: { revokedAt: new Date() } });
      this.log.warn(`Refresh token reuse detected for user ${s.userId}; family revoked`);
      this.clearCookies(res);
      throw new DomainError('Session expired', 'SESSION_REUSED', 401);
    }
    if (s.expiresAt < new Date()) throw new DomainError('Session expired', 'SESSION_EXPIRED', 401);

    const user = await this.loadPrincipal(s.userId, true);
    if (!user) throw new DomainError('Account unavailable', 'ACCOUNT_UNAVAILABLE', 401);

    // Atomic claim of the old token so two parallel refreshes can't both succeed.
    const claimed = await this.prisma.session.updateMany({ where: { id: s.id, revokedAt: null }, data: { revokedAt: new Date() } });
    if (claimed.count === 0) throw new DomainError('Session already rotated', 'SESSION_ROTATED', 401);
    const { session } = await this.issueSession(s.userId, req, res, s.familyId);
    await this.prisma.session.update({ where: { id: s.id }, data: { replacedById: session.id } });
    return user;
  }

  async logout(req: Request, res: Response) {
    const token = req.cookies?.[COOKIE.refresh];
    if (token) await this.prisma.session.updateMany({ where: { tokenHash: sha256(token), revokedAt: null }, data: { revokedAt: new Date() } });
    this.clearCookies(res);
  }

  async logoutAll(userId: string) {
    await this.prisma.session.updateMany({ where: { userId, revokedAt: null }, data: { revokedAt: new Date() } });
  }

  private cookieBase() {
    const e = env();
    return { httpOnly: true, sameSite: 'lax' as const, secure: e.COOKIE_SECURE || e.NODE_ENV === 'production', domain: e.COOKIE_DOMAIN || undefined, path: '/' };
  }

  setCookies(res: Response, access: string, refresh: string) {
    const base = this.cookieBase();
    res.cookie(COOKIE.access, access, { ...base, maxAge: env().JWT_ACCESS_TTL_SECONDS * 1000 });
    res.cookie(COOKIE.refresh, refresh, { ...base, maxAge: env().REFRESH_TTL_DAYS * 86400_000 });
    res.cookie(COOKIE.csrf, randomToken(24), { ...base, httpOnly: false, maxAge: env().REFRESH_TTL_DAYS * 86400_000 });
  }

  clearCookies(res: Response) {
    const base = this.cookieBase();
    for (const c of Object.values(COOKIE)) res.clearCookie(c, { ...base, httpOnly: c !== COOKIE.csrf });
    res.clearCookie('rd_staff', { path: '/' });
  }

  // ───────────────────────── registration & verification ─────────────────────────

  async registerCustomer(input: { name: string; phone: string; email?: string; password: string }, req: Request, res: Response) {
    const email = input.email?.toLowerCase() || null;
    const exists = await this.prisma.user.findFirst({ where: { OR: [{ phone: input.phone }, ...(email ? [{ email }] : [])] } });
    if (exists) throw Conflict('An account with this phone or email already exists', 'ACCOUNT_EXISTS');
    const passwordHash = await this.hashPassword(input.password);

    const user = await this.prisma.tx(async (tx) => {
      // Phone verification by SMS code is switched off: the phone is trusted at sign-up, and any earlier
      // guest orders placed with this phone are attached to the new account straight away.
      const u = await tx.user.create({ data: { type: 'CUSTOMER', name: input.name, phone: input.phone, email, passwordHash, phoneVerifiedAt: new Date() } });
      const guest = await tx.customer.findUnique({ where: { phone: input.phone } });
      if (guest && !guest.userId) await tx.customer.update({ where: { id: guest.id }, data: { userId: u.id, email: guest.email ?? email } });
      else if (!guest) await tx.customer.create({ data: { userId: u.id, name: input.name, phone: input.phone, email } });
      return u;
    });
    await this.issueSession(user.id, req, res);
    return this.loadPrincipal(user.id, true);
  }

  async sendVerification(userId: string, channel: 'EMAIL' | 'PHONE' | 'PASSWORD_RESET', target: string) {
    const recent = await this.prisma.verificationToken.count({ where: { userId, channel, createdAt: { gt: new Date(Date.now() - 60_000) } } });
    if (recent > 0) throw new DomainError('Please wait a minute before requesting another code', 'RATE_LIMITED', 429);
    const code = otp();
    await this.prisma.verificationToken.create({
      data: { userId, channel, target, codeHash: sha256(code), expiresAt: new Date(Date.now() + 10 * 60_000) },
    });
    const brand = env().BRAND_NAME;
    const text = channel === 'PASSWORD_RESET' ? `${brand}: your password reset code is ${code}. Valid for 10 minutes.` : `${brand}: your verification code is ${code}. Valid for 10 minutes.`;
    const isEmail = target.includes('@');
    await this.messaging.send({ channel: isEmail ? 'EMAIL' : 'SMS', to: target, template: `auth.${channel.toLowerCase()}`, subject: `${brand} verification code`, body: text });
  }

  private async consumeCode(userId: string, channel: 'EMAIL' | 'PHONE' | 'PASSWORD_RESET', code: string) {
    const t = await this.prisma.verificationToken.findFirst({
      where: { userId, channel, consumedAt: null, expiresAt: { gt: new Date() } },
      orderBy: { createdAt: 'desc' },
    });
    if (!t || t.attempts >= 5) throw BadRequest('Code expired or invalid. Request a new one.', 'INVALID_CODE');
    if (t.codeHash !== sha256(code)) {
      await this.prisma.verificationToken.update({ where: { id: t.id }, data: { attempts: { increment: 1 } } });
      throw BadRequest('Incorrect code', 'INVALID_CODE');
    }
    await this.prisma.verificationToken.update({ where: { id: t.id }, data: { consumedAt: new Date() } });
    return t;
  }

  async verify(userId: string, channel: 'EMAIL' | 'PHONE', code: string) {
    const t = await this.consumeCode(userId, channel, code);
    if (channel === 'EMAIL') {
      await this.prisma.user.update({ where: { id: userId }, data: { emailVerifiedAt: new Date() } });
    } else {
      await this.prisma.tx(async (tx) => {
        const u = await tx.user.update({ where: { id: userId }, data: { phoneVerifiedAt: new Date() }, include: { customer: true } });
        if (!u.customer) {
          // Phone verified ⇒ safe to attach prior guest orders placed with this phone.
          const guest = await tx.customer.findUnique({ where: { phone: t.target } });
          if (guest && !guest.userId) await tx.customer.update({ where: { id: guest.id }, data: { userId: u.id, email: guest.email ?? u.email } });
          else if (!guest) await tx.customer.create({ data: { userId: u.id, name: u.name, phone: t.target, email: u.email } });
        }
      });
      this.invalidatePrincipal(userId);
    }
    return { verified: true };
  }

  async forgotPassword(identifier: string) {
    const id = identifier.trim().toLowerCase();
    const phone = normalizeBdPhone(id);
    const user = await this.prisma.user.findFirst({ where: { deletedAt: null, OR: [{ email: id }, ...(phone ? [{ phone }] : [])] } });
    // Always respond the same way to avoid account enumeration.
    if (user) {
      const target = phone && user.phone === phone ? phone : (user.email ?? user.phone)!;
      await this.sendVerification(user.id, 'PASSWORD_RESET', target).catch(() => undefined);
    }
    return { sent: true };
  }

  async resetPassword(identifier: string, code: string, password: string) {
    const id = identifier.trim().toLowerCase();
    const phone = normalizeBdPhone(id);
    const user = await this.prisma.user.findFirst({ where: { deletedAt: null, OR: [{ email: id }, ...(phone ? [{ phone }] : [])] } });
    if (!user) throw BadRequest('Code expired or invalid', 'INVALID_CODE');
    await this.consumeCode(user.id, 'PASSWORD_RESET', code);
    await this.prisma.user.update({ where: { id: user.id }, data: { passwordHash: await this.hashPassword(password), failedLogins: 0, lockedUntil: null } });
    await this.logoutAll(user.id);
    return { reset: true };
  }

  async changePassword(userId: string, current: string, next: string) {
    const u = await this.prisma.user.findUniqueOrThrow({ where: { id: userId } });
    if (!(await this.verifyPassword(u.passwordHash, current))) throw BadRequest('Current password is incorrect', 'INVALID_PASSWORD');
    await this.prisma.user.update({ where: { id: userId }, data: { passwordHash: await this.hashPassword(next) } });
    await this.audit.log({ actorId: userId, action: 'auth.password_changed', entityType: 'User', entityId: userId });
    return { changed: true };
  }

  async me(userId: string) {
    const u = await this.prisma.user.findUniqueOrThrow({
      where: { id: userId },
      select: { id: true, type: true, name: true, email: true, phone: true, emailVerifiedAt: true, phoneVerifiedAt: true, createdAt: true, staff: { select: { employeeCode: true, designation: true, warehouseId: true } } },
    });
    const p = await this.loadPrincipal(userId, true);
    return { ...u, roles: p?.roles ?? [], permissions: p?.permissions ?? [], customerId: p?.customerId ?? null };
  }

  async sessions(userId: string) {
    return this.prisma.session.findMany({
      where: { userId, revokedAt: null, expiresAt: { gt: new Date() } },
      select: { id: true, userAgent: true, ip: true, createdAt: true, expiresAt: true },
      orderBy: { createdAt: 'desc' },
    });
  }

  async revokeSession(userId: string, sessionId: string) {
    await this.prisma.session.updateMany({ where: { id: sessionId, userId }, data: { revokedAt: new Date() } });
  }
}
