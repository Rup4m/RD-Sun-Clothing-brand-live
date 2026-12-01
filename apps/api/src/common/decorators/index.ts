import { createParamDecorator, ExecutionContext, SetMetadata } from '@nestjs/common';
import type { Request } from 'express';

export const IS_PUBLIC = 'rd:isPublic';
export const PERMISSIONS = 'rd:permissions';
export const CUSTOMER_ONLY = 'rd:customerOnly';
export const OPTIONAL_AUTH = 'rd:optionalAuth';

/** No authentication required. */
export const Public = () => SetMetadata(IS_PUBLIC, true);
/** Authentication optional: user is attached if a valid token is present. */
export const OptionalAuth = () => SetMetadata(OPTIONAL_AUTH, true);
/** Staff-only, requires ALL listed permissions. */
export const Permissions = (...perms: string[]) => SetMetadata(PERMISSIONS, perms);
/** Customer account endpoints. */
export const CustomerOnly = () => SetMetadata(CUSTOMER_ONLY, true);

export interface AuthUser {
  id: string;
  type: 'STAFF' | 'CUSTOMER';
  name: string;
  email: string | null;
  phone: string | null;
  customerId: string | null;
  permissions: string[];
  roles: string[];
  viaCookie: boolean;
}

export type RequestWithUser = Request & { user?: AuthUser; requestId?: string };

export const CurrentUser = createParamDecorator((_: unknown, ctx: ExecutionContext) => {
  const req = ctx.switchToHttp().getRequest<RequestWithUser>();
  return req.user;
});

export function hasPermission(user: AuthUser | undefined, perm: string) {
  if (!user || user.type !== 'STAFF') return false;
  return user.permissions.includes('*') || user.permissions.includes(perm);
}
