import { ShipmentStatus } from '@prisma/client';
import { env } from '../../../config/env';
import { safeEqual } from '../../../common/utils/misc';
import { BookingResult, CourierProvider, CourierRejectedError, ShipmentRequest, TrackingResult, WebhookEvent, httpJson } from './courier-provider';

const MAP: Record<string, ShipmentStatus> = {
  pending: 'BOOKED',
  in_review: 'BOOKED',
  hold: 'IN_TRANSIT',
  delivered_approval_pending: 'DELIVERED',
  delivered: 'DELIVERED',
  partial_delivered_approval_pending: 'PARTIAL_DELIVERED',
  partial_delivered: 'PARTIAL_DELIVERED',
  cancelled_approval_pending: 'RETURNING',
  cancelled: 'RETURNED',
  unknown_approval_pending: 'IN_TRANSIT',
  unknown: 'IN_TRANSIT',
};

/**
 * Steadfast Courier (packzy) merchant API v1.
 * Docs: https://docs.google.com/document/d/e/2PACX-1vTi0sTyR353xu1AK0nR8E_WKe5onCkUXGEf8ch8uoJy9qxGfgGnboSIkNosjQ0OOdXkJhgGuAsWxnIh/pub
 * Note: Steadfast has no public cancel endpoint — cancellations are done in the merchant panel.
 */
export class SteadfastProvider implements CourierProvider {
  readonly code = 'STEADFAST';
  readonly name = 'Steadfast Courier';

  configured() {
    const e = env();
    return !!(e.STEADFAST_API_KEY && e.STEADFAST_SECRET_KEY);
  }

  private headers() {
    const e = env();
    return { 'Api-Key': e.STEADFAST_API_KEY!, 'Secret-Key': e.STEADFAST_SECRET_KEY! };
  }

  async createShipment(req: ShipmentRequest): Promise<BookingResult> {
    const body = {
      invoice: req.orderNumber,
      recipient_name: req.recipientName.slice(0, 100),
      recipient_phone: req.recipientPhone,
      alternative_phone: req.recipientAltPhone ?? undefined,
      recipient_address: `${req.address}, ${req.area}, ${req.district}`.slice(0, 250),
      cod_amount: Math.round(req.codAmount),
      note: req.note?.slice(0, 200) ?? undefined,
      item_description: req.description?.slice(0, 200),
      total_lot: req.itemCount,
    };
    const r = await httpJson<{ status: number; message?: string; consignment?: { consignment_id: number; tracking_code: string; status: string } }>(`${env().STEADFAST_BASE_URL}/create_order`, { method: 'POST', headers: this.headers(), body: JSON.stringify(body) });
    if (r.status !== 200 || !r.consignment) throw new CourierRejectedError(r.message ?? `Steadfast rejected booking: ${JSON.stringify(r).slice(0, 300)}`);
    return { consignmentId: String(r.consignment.consignment_id), trackingCode: r.consignment.tracking_code, status: MAP[r.consignment.status] ?? 'BOOKED', raw: r };
  }

  async track(consignmentId: string): Promise<TrackingResult> {
    const r = await httpJson<{ status: number; delivery_status: string }>(`${env().STEADFAST_BASE_URL}/status_by_cid/${encodeURIComponent(consignmentId)}`, { headers: this.headers() });
    return { status: MAP[r.delivery_status] ?? 'IN_TRANSIT', rawStatus: r.delivery_status, raw: r };
  }

  verifyWebhook(headers: Record<string, string | string[] | undefined>) {
    const token = env().STEADFAST_WEBHOOK_TOKEN;
    const auth = String(headers['authorization'] ?? '');
    return !!token && safeEqual(auth, `Bearer ${token}`);
  }

  parseWebhook(body: unknown): WebhookEvent | null {
    const b = body as { notification_type?: string; consignment_id?: number; invoice?: string; status?: string; cod_amount?: number; delivery_charge?: number; tracking_message?: string };
    if (!b?.consignment_id) return null;
    if (b.notification_type === 'tracking_update') {
      return { consignmentId: String(b.consignment_id), invoice: b.invoice, status: 'IN_TRANSIT', rawStatus: 'tracking_update', message: b.tracking_message };
    }
    const raw = String(b.status ?? '').toLowerCase();
    return { consignmentId: String(b.consignment_id), invoice: b.invoice, status: MAP[raw] ?? 'IN_TRANSIT', rawStatus: raw, message: b.tracking_message, codAmount: b.cod_amount, deliveryFee: b.delivery_charge };
  }
}
