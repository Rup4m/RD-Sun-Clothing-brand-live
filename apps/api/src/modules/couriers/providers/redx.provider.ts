import { ShipmentStatus } from '@prisma/client';
import { env } from '../../../config/env';
import { safeEqual } from '../../../common/utils/misc';
import { BookingResult, CourierProvider, CourierRejectedError, ShipmentRequest, TrackingResult, WebhookEvent, httpJson } from './courier-provider';

const MAP: Record<string, ShipmentStatus> = {
  'ready-for-delivery': 'BOOKED',
  'pickup-pending': 'BOOKED',
  'picked-up': 'PICKED_UP',
  'delivery-in-progress': 'OUT_FOR_DELIVERY',
  'in-transit': 'IN_TRANSIT',
  'at-hub': 'IN_TRANSIT',
  delivered: 'DELIVERED',
  'partial-delivered': 'PARTIAL_DELIVERED',
  'delivery-failed': 'DELIVERY_FAILED',
  'on-hold': 'IN_TRANSIT',
  'return-in-progress': 'RETURNING',
  returned: 'RETURNED',
  cancelled: 'CANCELLED',
};

/**
 * REDX open API.
 * Docs: https://redx.com.bd/developer-api/
 * REDX requires a delivery area id; staff selects it at booking (or a default is set in provider config).
 */
export class RedxProvider implements CourierProvider {
  readonly code = 'REDX';
  readonly name = 'REDX';

  configured() {
    return !!env().REDX_API_TOKEN;
  }

  private headers() {
    return { 'API-ACCESS-TOKEN': `Bearer ${env().REDX_API_TOKEN}` };
  }

  async createShipment(req: ShipmentRequest, config: Record<string, unknown>): Promise<BookingResult> {
    const areaId = Number(req.options?.deliveryAreaId ?? config.defaultAreaId);
    const areaName = String(req.options?.deliveryArea ?? config.defaultAreaName ?? req.area);
    if (!areaId) throw new CourierRejectedError('REDX delivery area id is required');
    const body = {
      customer_name: req.recipientName.slice(0, 100),
      customer_phone: req.recipientPhone,
      delivery_area: areaName,
      delivery_area_id: areaId,
      customer_address: `${req.address}, ${req.area}, ${req.district}`.slice(0, 250),
      merchant_invoice_id: req.orderNumber,
      cash_collection_amount: String(Math.round(req.codAmount)),
      parcel_weight: Math.max(100, req.weightGrams),
      instruction: req.note?.slice(0, 200) ?? '',
      value: Math.round(req.declaredValue),
      ...(config.pickupStoreId ? { pickup_store_id: Number(config.pickupStoreId) } : {}),
    };
    const r = await httpJson<{ tracking_id?: string; message?: string }>(`${env().REDX_BASE_URL}/parcel`, { method: 'POST', headers: this.headers(), body: JSON.stringify(body) });
    if (!r.tracking_id) throw new CourierRejectedError(r.message ?? 'REDX rejected booking');
    return { consignmentId: r.tracking_id, trackingCode: r.tracking_id, status: 'BOOKED', raw: r };
  }

  async cancelShipment(consignmentId: string, _t: string | null, reason: string) {
    await httpJson(`${env().REDX_BASE_URL}/parcels`, {
      method: 'PATCH',
      headers: this.headers(),
      body: JSON.stringify({ entity_type: 'parcel-tracking-id', entity_id: consignmentId, update_details: { property_name: 'status', new_value: 'cancelled', reason } }),
    });
  }

  async track(consignmentId: string): Promise<TrackingResult> {
    const r = await httpJson<{ parcel?: { status: string } }>(`${env().REDX_BASE_URL}/parcel/info/${encodeURIComponent(consignmentId)}`, { headers: this.headers() });
    const raw = String(r.parcel?.status ?? '').toLowerCase();
    return { status: MAP[raw] ?? 'IN_TRANSIT', rawStatus: raw, raw: r };
  }

  verifyWebhook(_h: Record<string, string | string[] | undefined>, query: Record<string, unknown>) {
    const token = env().REDX_WEBHOOK_TOKEN;
    return !!token && typeof query.token === 'string' && safeEqual(query.token, token);
  }

  parseWebhook(body: unknown): WebhookEvent | null {
    const b = body as { tracking_number?: string; status?: string; message_en?: string; invoice_number?: string };
    if (!b?.tracking_number) return null;
    const raw = String(b.status ?? '').toLowerCase();
    return { consignmentId: b.tracking_number, trackingCode: b.tracking_number, invoice: b.invoice_number, status: MAP[raw] ?? 'IN_TRANSIT', rawStatus: raw, message: b.message_en };
  }
}

/** Manual / merchant-panel workflow: staff books in the courier's panel and records the consignment here. */
export class ManualProvider implements CourierProvider {
  readonly code = 'MANUAL';
  readonly name = 'Manual / Other courier';
  configured() {
    return true;
  }
  async createShipment(): Promise<BookingResult> {
    throw new CourierRejectedError('Manual provider does not support API booking');
  }
  async track(): Promise<TrackingResult> {
    throw new CourierRejectedError('Manual provider has no tracking API');
  }
  verifyWebhook() {
    return false;
  }
  parseWebhook() {
    return null;
  }
}
