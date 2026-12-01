import { CanActivate, ExecutionContext, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { JwtService } from '@nestjs/jwt';
import { CUSTOMER_ONLY, IS_PUBLIC, OPTIONAL_AUTH, PERMISSIONS, RequestWithUser, hasPermission } from '../decorators';
import { DomainError, Forbidden } from '../utils/errors';
import { AuthService, COOKIE } from '../../modules/auth/auth.service';
import { safeEqual } from '../utils/misc';

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

/**
 * Global guard:
 *  1. Authenticates via `Authorization: Bearer` or the httpOnly access cookie.
 *  2. Enforces double-submit CSRF for cookie-authenticated, state-changing requests.
 *  3. Enforces RBAC (`@Permissions`) and customer-only routes.
 */
@Injectable()
export class AuthGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly jwt: JwtService,
    private readonly auth: AuthService,
  ) {}

  async canActivate(ctx: ExecutionContext): Promise<boolean> {
    const targets = [ctx.getHandler(), ctx.getClass()];
    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC, targets);
    const optional = this.reflector.getAllAndOverride<boolean>(OPTIONAL_AUTH, targets);
    const perms = this.reflector.getAllAndOverride<string[]>(PERMISSIONS, targets);
    const customerOnly = this.reflector.getAllAndOverride<boolean>(CUSTOMER_ONLY, targets);

    const req = ctx.switchToHttp().getRequest<RequestWithUser>();
    const header = req.headers.authorization;
    const bearer = header?.startsWith('Bearer ') ? header.slice(7) : undefined;
    const cookieToken = req.cookies?.[COOKIE.access] as string | undefined;
    const token = bearer ?? cookieToken;

    if (token) {
      try {
        const payload = await this.jwt.verifyAsync<{ sub: string }>(token);
        const user = await this.auth.loadPrincipal(payload.sub, !bearer);
        if (user) req.user = user;
      } catch {
        if (!isPublic && !optional) throw new DomainError('Session expired', 'TOKEN_EXPIRED', 401);
      }
    }

    if (isPublic && !perms) return true;
    if (!req.user) {
      if (optional) return true;
      throw new DomainError('Authentication required', 'UNAUTHENTICATED', 401);
    }

    if (req.user.viaCookie && !SAFE_METHODS.has(req.method)) {
      const sent = req.headers['x-csrf-token'];
      const expected = req.cookies?.[COOKIE.csrf];
      if (typeof sent !== 'string' || !expected || !safeEqual(sent, expected)) {
        throw new DomainError('CSRF token missing or invalid', 'CSRF', 403);
      }
    }

    if (customerOnly && req.user.type !== 'CUSTOMER') throw Forbidden('Customer account required');
    if (perms?.length) {
      if (req.user.type !== 'STAFF') throw Forbidden();
      for (const p of perms) if (!hasPermission(req.user, p)) throw Forbidden(`Missing permission: ${p}`);
    }
    return true;
  }
}
