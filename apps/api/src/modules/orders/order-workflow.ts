import { OrderStatus } from '@prisma/client';

/** Allowed manual/system transitions. Anything not listed is rejected. */
export const TRANSITIONS: Record<OrderStatus, OrderStatus[]> = {
  PENDING: ['CONFIRMED', 'ON_HOLD', 'CANCELLED'],
  CONFIRMED: ['PROCESSING', 'PICKING', 'ON_HOLD', 'CANCELLED'],
  PROCESSING: ['PICKING', 'ON_HOLD', 'CANCELLED'],
  PICKING: ['PACKING', 'PROCESSING', 'ON_HOLD', 'CANCELLED'],
  PACKING: ['READY_FOR_PICKUP', 'PICKING', 'ON_HOLD', 'CANCELLED'],
  READY_FOR_PICKUP: ['SHIPPED', 'PACKING', 'ON_HOLD', 'CANCELLED'],
  SHIPPED: ['IN_TRANSIT', 'OUT_FOR_DELIVERY', 'DELIVERED', 'DELIVERY_FAILED', 'RETURNED'],
  IN_TRANSIT: ['OUT_FOR_DELIVERY', 'DELIVERED', 'DELIVERY_FAILED', 'RETURNED'],
  OUT_FOR_DELIVERY: ['DELIVERED', 'DELIVERY_FAILED', 'IN_TRANSIT', 'RETURNED'],
  DELIVERY_FAILED: ['OUT_FOR_DELIVERY', 'IN_TRANSIT', 'DELIVERED', 'RETURNED'],
  DELIVERED: ['PARTIALLY_RETURNED', 'RETURNED', 'REFUNDED'],
  PARTIALLY_RETURNED: ['RETURNED', 'REFUNDED'],
  RETURNED: ['REFUNDED'],
  ON_HOLD: ['PENDING', 'CONFIRMED', 'PROCESSING', 'PICKING', 'PACKING', 'READY_FOR_PICKUP', 'CANCELLED'],
  CANCELLED: [],
  REFUNDED: [],
};

/** Statuses during which stock is still reserved (not yet physically shipped). */
export const PRE_SHIPMENT: OrderStatus[] = ['PENDING', 'CONFIRMED', 'PROCESSING', 'PICKING', 'PACKING', 'READY_FOR_PICKUP', 'ON_HOLD'];
export const IN_DELIVERY: OrderStatus[] = ['SHIPPED', 'IN_TRANSIT', 'OUT_FOR_DELIVERY', 'DELIVERY_FAILED'];
export const TERMINAL: OrderStatus[] = ['CANCELLED', 'REFUNDED'];

/** Transitions that may only be produced by a workflow step, not the generic "change status" action. */
export const WORKFLOW_ONLY: Partial<Record<OrderStatus, string>> = {
  PICKING: 'Generate a pick list to start picking',
  PACKING: 'Complete picking to move the order to packing',
  READY_FOR_PICKUP: 'Confirm packing to mark the order ready for pickup',
  PARTIALLY_RETURNED: 'Returns are recorded through the Returns module',
  REFUNDED: 'Refunds are recorded through the Refunds module',
};

export function canTransition(from: OrderStatus, to: OrderStatus) {
  return TRANSITIONS[from]?.includes(to) ?? false;
}

export const STATUS_LABEL: Record<OrderStatus, string> = {
  PENDING: 'Pending',
  CONFIRMED: 'Confirmed',
  PROCESSING: 'Processing',
  PICKING: 'Picking',
  PACKING: 'Packing',
  READY_FOR_PICKUP: 'Ready for pickup',
  SHIPPED: 'Shipped',
  IN_TRANSIT: 'In transit',
  OUT_FOR_DELIVERY: 'Out for delivery',
  DELIVERED: 'Delivered',
  ON_HOLD: 'On hold',
  CANCELLED: 'Cancelled',
  DELIVERY_FAILED: 'Delivery failed',
  RETURNED: 'Returned',
  PARTIALLY_RETURNED: 'Partially returned',
  REFUNDED: 'Refunded',
};
