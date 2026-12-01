'use client';

import { useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from './api';

export interface Me {
  id: string;
  type: 'STAFF' | 'CUSTOMER';
  name: string;
  email: string | null;
  phone: string | null;
  emailVerifiedAt: string | null;
  phoneVerifiedAt: string | null;
  roles: string[];
  permissions: string[];
  customerId: string | null;
  staff?: { employeeCode: string; designation: string | null; warehouseId: string | null } | null;
}

export function useMe() {
  return useQuery<Me | null>({
    queryKey: ['me'],
    queryFn: () => api<Me>('/auth/me').catch(() => null),
    staleTime: 60_000,
    retry: false,
  });
}

export function can(me: Me | null | undefined, ...perms: string[]) {
  if (!me || me.type !== 'STAFF') return false;
  if (me.permissions.includes('*')) return true;
  return perms.every((p) => me.permissions.includes(p));
}

export function canAny(me: Me | null | undefined, ...perms: string[]) {
  if (!me || me.type !== 'STAFF') return false;
  if (me.permissions.includes('*')) return true;
  return perms.some((p) => me.permissions.includes(p));
}

export function useLogout() {
  const qc = useQueryClient();
  return async (to = '/') => {
    await api('/auth/logout', { method: 'POST' }).catch(() => undefined);
    qc.clear();
    window.location.href = to;
  };
}
