import { ShipmentStatus } from '@prisma/client';
import { env } from '../../../config/env';
import { safeEqual } from '../../../common/utils/misc';
import { BookingResult, CourierProvider, CourierRejectedError, ShipmentRequest, TrackingResult, WebhookEvent, httpJson } from './courier-provider';

const MAP: Record<string, ShipmentStatus> = {
  pending: 'BOOKED',
  order_created: 'BOOKED',
  order_updated: 'BOOKED',
  pickup_requested: 'BOOKED',
  assigned_for_pickup: 'BOOKED',
  pickup: 'PICKED_UP',
  picked: 'PICKED_UP',
  pickup_failed: 'BOOKED',
  pickup_cancelled: 'CANCELLED',
  at_the_sorting_hub: 'IN_TRANSIT',
  in_transit: 'IN_TRANSIT',
  received_at_last_mile_hub: 'IN_TRANSIT',
  assigned_for_delivery: 'OUT_FOR_DELIVERY',
  delivered: 'DELIVERED',
  partial_delivery: 'PARTIAL_DELIVERED',
  return: 'RETURNING',
  returned: 'RETURNED',
  delivery_failed: 'DELIVERY_FAILED',
  on_hold: 'IN_TRANSIT',
  payment_invoice: 'DELIVERED',
  paid_return: 'RETURNED',
  exchange: 'DELIVERED',
};

const norm = (s: string) => s.toLowerCase().replace(/[^a-z]+/g, '_').replace(/^_|_$/g, '');

/**
 * Pathao Courier merchant API ("aladdin" v1). Uses password-grant OAuth; tokens are cached in memory.
 * Docs: https://merchant.pathao.com/courier/developer-api
 */
export class PathaoProvider implements CourierProvider {
  readonly code = 'PATHAO';
  readonly name = 'Pathao Courier';
  private token?: { value: string; exp: number };

  configured() {
    const e = env();
    return !!(e.PATHAO_CLIENT_ID && e.PATHAO_CLIENT_SECRET && e.PATHAO_USERNAME && e.PATHAO_PASSWORD);
  }

  private async auth() {
    if (this.token && this.token.exp > Date.now() + 60_000) return this.token.value;
    const e = env();
    const r = await httpJson<{ access_token: string; expires_in: number }>(`${e.PATHAO_BASE_URL}/aladdin/api/v1/issue-token`, {
      method: 'POST',
      body: JSON.stringify({ client_id: e.PATHAO_CLIENT_ID, client_secret: e.PATHAO_CLIENT_SECRET, username: e.PATHAO_USERNAME, password: e.PATHAO_PASSWORD, grant_type: 'password' }),
    });
    this.token = { value: r.access_token, exp: Date.now() + r.expires_in * 1000 };
    return r.access_token;
  }

  async createShipment(req: ShipmentRequest, config: Record<string, unknown>): Promise<BookingResult> {
    const storeId = Number(req.options?.storeId ?? config.storeId ?? env().PATHAO_STORE_ID);
    if (!storeId) throw new CourierRejectedError('Pathao store ID is not configured');
    const body: Record<string, unknown> = {
      store_id: storeId,
      merchant_order_id: req.orderNumber,
      recipient_name: req.recipientName.slice(0, 100),
      recipient_phone: req.recipientPhone,
      recipient_secondary_phone: req.recipientAltPhone ?? undefined,
      recipient_address: `${req.address}, ${req.area}, ${req.district}`.slice(0, 220),
      delivery_type: 48,
      item_type: 2,
      special_instruction: req.note?.slice(0, 200) ?? undefined,
      item_quantity: req.itemCount,
      item_weight: Math.max(0.5, Math.round((req.weightGrams / 1000) * 10) / 10),
      item_description: req.description?.slice(0, 200),
      amount_to_collect: Math.round(req.codAmount),
    };
    if (req.options?.cityId) body.recipient_city = Number(req.options.cityId);
    if (req.options?.zoneId) body.recipient_zone = Number(req.options.zoneId);
    if (req.options?.areaId) body.recipient_area = Number(req.options.areaId);
    const r = await httpJson<{ code: number; message: string; data?: { consignment_id: string; order_status: string; delivery_fee: number } }>(`${env().PATHAO_BASE_URL}/aladdin/api/v1/orders`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${await this.auth()}` },
      body: JSON.stringify(body),
    });
    if (!r.data?.consignment_id) throw new CourierRejectedError(r.message ?? 'Pathao rejected booking');
    return { consignmentId: r.data.consignment_id, trackingCode: r.data.consignment_id, status: MAP[norm(r.data.order_status)] ?? 'BOOKED', deliveryFee: r.data.delivery_fee, raw: r };
  }

  async track(consignmentId: string): Promise<TrackingResult> {
    const r = await httpJson<{ data?: { order_status: string; order_status_slug?: string } }>(`${env().PATHAO_BASE_URL}/aladdin/api/v1/orders/${encodeURIComponent(consignmentId)}/info`, { headers: { Authorization: `Bearer ${await this.auth()}` } });
    const raw = norm(r.data?.order_status_slug ?? r.data?.order_status ?? '');
    return { status: MAP[raw] ?? 'IN_TRANSIT', rawStatus: raw, raw: r };
  }

  verifyWebhook(headers: Record<string, string | string[] | undefined>) {
    const secret = env().PATHAO_WEBHOOK_SECRET;
    const sig = String(headers['x-pathao-signature'] ?? '');
    return !!secret && safeEqual(sig, secret);
  }

  webhookAckHeaders(): Record<string, string> {
    const secret = env().PATHAO_WEBHOOK_SECRET;
    return secret ? { 'X-Pathao-Merchant-Webhook-Integration-Secret': secret } : {};
  }

  parseWebhook(body: unknown): WebhookEvent | null {
    const b = body as { consignment_id?: string; merchant_order_id?: string; event?: string; order_status?: string; delivery_fee?: number; collected_amount?: number; reason?: string };
    if (!b?.consignment_id) return null;
    const raw = norm(String(b.event ?? b.order_status ?? '').replace(/^order\./, ''));
    return { consignmentId: String(b.consignment_id), invoice: b.merchant_order_id, status: MAP[raw] ?? 'IN_TRANSIT', rawStatus: raw, message: b.reason, deliveryFee: b.delivery_fee, codAmount: b.collected_amount };
  }
}
