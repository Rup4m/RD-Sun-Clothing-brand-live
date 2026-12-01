'use client';

import { useQuery } from '@tanstack/react-query';
import { api } from './api';

export const ORDER_STATUSES = ['PENDING', 'CONFIRMED', 'PROCESSING', 'PICKING', 'PACKING', 'READY_FOR_PICKUP', 'SHIPPED', 'IN_TRANSIT', 'OUT_FOR_DELIVERY', 'DELIVERED', 'ON_HOLD', 'DELIVERY_FAILED', 'CANCELLED', 'RETURNED', 'PARTIALLY_RETURNED', 'REFUNDED'];

/** Mirror of the API state machine (API remains the authority). */
export const TRANSITIONS: Record<string, string[]> = {
  PENDING: ['CONFIRMED', 'ON_HOLD', 'CANCELLED'],
  CONFIRMED: ['PROCESSING', 'ON_HOLD', 'CANCELLED'],
  PROCESSING: ['ON_HOLD', 'CANCELLED'],
  PICKING: ['PROCESSING', 'ON_HOLD', 'CANCELLED'],
  PACKING: ['ON_HOLD', 'CANCELLED'],
  READY_FOR_PICKUP: ['SHIPPED', 'ON_HOLD', 'CANCELLED'],
  SHIPPED: ['IN_TRANSIT', 'OUT_FOR_DELIVERY', 'DELIVERED', 'DELIVERY_FAILED', 'RETURNED'],
  IN_TRANSIT: ['OUT_FOR_DELIVERY', 'DELIVERED', 'DELIVERY_FAILED', 'RETURNED'],
  OUT_FOR_DELIVERY: ['DELIVERED', 'DELIVERY_FAILED', 'IN_TRANSIT', 'RETURNED'],
  DELIVERY_FAILED: ['OUT_FOR_DELIVERY', 'IN_TRANSIT', 'DELIVERED', 'RETURNED'],
  DELIVERED: [],
  PARTIALLY_RETURNED: [],
  RETURNED: [],
  ON_HOLD: ['PENDING', 'CONFIRMED', 'PROCESSING', 'PICKING', 'PACKING', 'READY_FOR_PICKUP', 'CANCELLED'],
  CANCELLED: [],
  REFUNDED: [],
};

export interface Warehouse { id: string; code: string; name: string; isDefault: boolean; isActive: boolean; onHand: number; reserved: number; damaged: number; priority: number; address: string | null; phone: string | null; _count: { bins: number; zones: number } }
export interface Provider { id: string; code: string; name: string; isActive: boolean; apiConfigured: boolean; supportsApi: boolean; supportsCancel: boolean; trackingUrl: string | null; config: Record<string, unknown> }

export const useWarehouses = () => useQuery({ queryKey: ['warehouses'], queryFn: () => api<Warehouse[]>('/admin/warehouses'), staleTime: 60_000 });
export const useStaff = () => useQuery({ queryKey: ['staff-directory'], queryFn: () => api<Array<{ id: string; name: string; roles: Array<{ role: { name: string } }> }>>('/admin/staff/directory'), staleTime: 60_000 });
export const useProviders = () => useQuery({ queryKey: ['providers'], queryFn: () => api<Provider[]>('/admin/shipments/providers'), staleTime: 60_000 });
export const useCategories = () => useQuery({ queryKey: ['categories'], queryFn: () => api<Array<{ id: string; name: string; slug: string; parentId: string | null; sortOrder: number; isActive: boolean; description: string | null; imageUrl: string | null; _count: { products: number }; parent: { name: string } | null }>>('/admin/categories'), staleTime: 60_000 });

export const BD_DISTRICTS = ['Bagerhat', 'Bandarban', 'Barguna', 'Barishal', 'Bhola', 'Bogura', 'Brahmanbaria', 'Chandpur', 'Chapai Nawabganj', 'Chattogram', 'Chuadanga', "Cox's Bazar", 'Cumilla', 'Dhaka', 'Dinajpur', 'Faridpur', 'Feni', 'Gaibandha', 'Gazipur', 'Gopalganj', 'Habiganj', 'Jamalpur', 'Jashore', 'Jhalokathi', 'Jhenaidah', 'Joypurhat', 'Khagrachhari', 'Khulna', 'Kishoreganj', 'Kurigram', 'Kushtia', 'Lakshmipur', 'Lalmonirhat', 'Madaripur', 'Magura', 'Manikganj', 'Meherpur', 'Moulvibazar', 'Munshiganj', 'Mymensingh', 'Naogaon', 'Narail', 'Narayanganj', 'Narsingdi', 'Natore', 'Netrokona', 'Nilphamari', 'Noakhali', 'Pabna', 'Panchagarh', 'Patuakhali', 'Pirojpur', 'Rajbari', 'Rajshahi', 'Rangamati', 'Rangpur', 'Satkhira', 'Shariatpur', 'Sherpur', 'Sirajganj', 'Sunamganj', 'Sylhet', 'Tangail', 'Thakurgaon'];
