import { ShipmentStatus } from '@prisma/client';

export interface ShipmentRequest {
  orderNumber: string;
  recipientName: string;
  recipientPhone: string;
  recipientAltPhone?: string | null;
  address: string;
  area: string;
  district: string;
  codAmount: number;
  declaredValue: number;
  weightGrams: number;
  itemCount: number;
  note?: string | null;
  description?: string;
  /** Provider-specific options entered by staff at booking (e.g. REDX area id, Pathao city/zone). */
  options?: Record<string, string | number | undefined>;
}

export interface BookingResult {
  consignmentId: string;
  trackingCode: string;
  status: ShipmentStatus;
  deliveryFee?: number;
  raw: unknown;
}

export interface TrackingResult {
  status: ShipmentStatus;
  rawStatus: string;
  message?: string;
  raw: unknown;
}

export interface WebhookEvent {
  consignmentId?: string;
  trackingCode?: string;
  invoice?: string;
  status: ShipmentStatus;
  rawStatus: string;
  message?: string;
  codAmount?: number;
  deliveryFee?: number;
}

/** Thrown when we know for sure the provider rejected the request (safe to retry after fixing). */
export class CourierRejectedError extends Error {}
/** Thrown on network / 5xx errors where the outcome is unknown. */
export class CourierUnavailableError extends Error {}

export interface CourierProvider {
  readonly code: string;
  readonly name: string;
  configured(): boolean;
  createShipment(req: ShipmentRequest, config: Record<string, unknown>): Promise<BookingResult>;
  cancelShipment?(consignmentId: string, trackingCode: string | null, reason: string): Promise<void>;
  track(consignmentId: string, trackingCode: string | null): Promise<TrackingResult>;
  verifyWebhook(headers: Record<string, string | string[] | undefined>, query: Record<string, unknown>): boolean;
  parseWebhook(body: unknown): WebhookEvent | null;
  /** Extra response headers some providers require on webhook acknowledgement. */
  webhookAckHeaders?(): Record<string, string>;
}

export async function httpJson<T>(url: string, init: RequestInit & { timeoutMs?: number } = {}): Promise<T> {
  let res: Response;
  try {
    res = await fetch(url, { ...init, signal: AbortSignal.timeout(init.timeoutMs ?? 20_000), headers: { Accept: 'application/json', 'Content-Type': 'application/json', ...(init.headers ?? {}) } });
  } catch (e) {
    throw new CourierUnavailableError(`Network error: ${(e as Error).message}`);
  }
  const text = await res.text();
  let body: unknown = text;
  try {
    body = JSON.parse(text);
  } catch {
    /* keep text */
  }
  if (res.status >= 500) throw new CourierUnavailableError(`HTTP ${res.status}: ${text.slice(0, 300)}`);
  if (!res.ok) throw new CourierRejectedError(`HTTP ${res.status}: ${typeof body === 'string' ? body.slice(0, 300) : JSON.stringify(body).slice(0, 300)}`);
  return body as T;
}
