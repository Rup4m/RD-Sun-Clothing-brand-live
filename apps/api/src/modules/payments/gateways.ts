import { constants, createSign, privateDecrypt, publicEncrypt, randomBytes } from 'node:crypto';
import { env } from '../../config/env';

export interface InitResult {
  redirectUrl: string;
  gatewayPaymentId?: string;
  raw: unknown;
}

export interface VerifyResult {
  success: boolean;
  amount: number;
  trxId?: string;
  gatewayPaymentId?: string;
  fee?: number;
  status: string;
  raw: unknown;
}

async function post<T>(url: string, body: unknown, headers: Record<string, string> = {}, form = false): Promise<T> {
  const res = await fetch(url, {
    method: 'POST',
    headers: form ? { ...headers } : { 'Content-Type': 'application/json', Accept: 'application/json', ...headers },
    body: form ? new URLSearchParams(body as Record<string, string>) : JSON.stringify(body),
    signal: AbortSignal.timeout(30_000),
  });
  const text = await res.text();
  try {
    return JSON.parse(text) as T;
  } catch {
    throw new Error(`Gateway returned non-JSON (HTTP ${res.status}): ${text.slice(0, 200)}`);
  }
}

// ───────────────────────────── bKash Tokenized Checkout ─────────────────────────────
// Docs: https://developer.bka.sh/docs/tokenized-checkout-overview

export class BkashGateway {
  private token?: { v: string; exp: number };

  configured() {
    const e = env();
    return !!(e.BKASH_BASE_URL && e.BKASH_APP_KEY && e.BKASH_APP_SECRET && e.BKASH_USERNAME && e.BKASH_PASSWORD);
  }

  private async grant() {
    if (this.token && this.token.exp > Date.now() + 60_000) return this.token.v;
    const e = env();
    const r = await post<{ id_token?: string; expires_in?: number; statusMessage?: string }>(
      `${e.BKASH_BASE_URL}/tokenized/checkout/token/grant`,
      { app_key: e.BKASH_APP_KEY, app_secret: e.BKASH_APP_SECRET },
      { username: e.BKASH_USERNAME!, password: e.BKASH_PASSWORD! },
    );
    if (!r.id_token) throw new Error(`bKash token grant failed: ${r.statusMessage ?? 'unknown'}`);
    this.token = { v: r.id_token, exp: Date.now() + (r.expires_in ?? 3600) * 1000 };
    return r.id_token;
  }

  private async h() {
    return { Authorization: await this.grant(), 'X-APP-Key': env().BKASH_APP_KEY! };
  }

  async create(o: { amount: string; invoice: string; payerReference: string; callbackURL: string }): Promise<InitResult> {
    const r = await post<{ paymentID?: string; bkashURL?: string; statusMessage?: string; statusCode?: string }>(
      `${env().BKASH_BASE_URL}/tokenized/checkout/create`,
      { mode: '0011', payerReference: o.payerReference, callbackURL: o.callbackURL, amount: o.amount, currency: 'BDT', intent: 'sale', merchantInvoiceNumber: o.invoice },
      await this.h(),
    );
    if (!r.paymentID || !r.bkashURL) throw new Error(`bKash create failed: ${r.statusMessage ?? r.statusCode}`);
    return { redirectUrl: r.bkashURL, gatewayPaymentId: r.paymentID, raw: r };
  }

  /** Execute after customer approves; falls back to status query if execute is ambiguous. */
  async execute(paymentID: string): Promise<VerifyResult> {
    let r: { transactionStatus?: string; trxID?: string; amount?: string; statusCode?: string; statusMessage?: string; paymentID?: string };
    try {
      r = await post(`${env().BKASH_BASE_URL}/tokenized/checkout/execute`, { paymentID }, await this.h());
    } catch {
      r = {};
    }
    if (r.transactionStatus !== 'Completed') r = await this.query(paymentID);
    return { success: r.transactionStatus === 'Completed', amount: Number(r.amount ?? 0), trxId: r.trxID, gatewayPaymentId: paymentID, status: r.transactionStatus ?? r.statusMessage ?? 'unknown', raw: r };
  }

  async query(paymentID: string) {
    return post<{ transactionStatus?: string; trxID?: string; amount?: string; statusCode?: string; statusMessage?: string }>(`${env().BKASH_BASE_URL}/tokenized/checkout/payment/status`, { paymentID }, await this.h());
  }

  async refund(o: { paymentID: string; trxID: string; amount: string; reason: string; sku: string }) {
    const r = await post<{ refundTrxID?: string; transactionStatus?: string; statusMessage?: string }>(
      `${env().BKASH_BASE_URL}/tokenized/checkout/payment/refund`,
      { paymentID: o.paymentID, trxID: o.trxID, amount: o.amount, reason: o.reason.slice(0, 100), sku: o.sku.slice(0, 100) },
      await this.h(),
    );
    if (r.transactionStatus !== 'Completed' || !r.refundTrxID) throw new Error(`bKash refund failed: ${r.statusMessage ?? r.transactionStatus}`);
    return r.refundTrxID;
  }
}

// ───────────────────────────── Nagad Online Payment (PG v-0.2.0) ─────────────────────────────

export class NagadGateway {
  configured() {
    const e = env();
    return !!(e.NAGAD_BASE_URL && e.NAGAD_MERCHANT_ID && e.NAGAD_MERCHANT_PRIVATE_KEY && e.NAGAD_PUBLIC_KEY);
  }

  private pem(key: string, type: 'PUBLIC' | 'PRIVATE') {
    if (key.includes('BEGIN')) return key.replace(/\\n/g, '\n');
    return `-----BEGIN ${type} KEY-----\n${key.match(/.{1,64}/g)!.join('\n')}\n-----END ${type} KEY-----`;
  }

  private encrypt(data: object) {
    return publicEncrypt({ key: this.pem(env().NAGAD_PUBLIC_KEY!, 'PUBLIC'), padding: constants.RSA_PKCS1_PADDING }, Buffer.from(JSON.stringify(data))).toString('base64');
  }

  private sign(data: object) {
    const s = createSign('SHA256');
    s.update(JSON.stringify(data));
    return s.sign(this.pem(env().NAGAD_MERCHANT_PRIVATE_KEY!, 'PRIVATE'), 'base64');
  }

  private decrypt(b64: string) {
    return JSON.parse(privateDecrypt({ key: this.pem(env().NAGAD_MERCHANT_PRIVATE_KEY!, 'PRIVATE'), padding: constants.RSA_PKCS1_PADDING }, Buffer.from(b64, 'base64')).toString());
  }

  private headers(ip: string) {
    return { 'X-KM-Api-Version': 'v-0.2.0', 'X-KM-IP-V4': ip, 'X-KM-Client-Type': 'PC_WEB' };
  }

  private stamp() {
    const d = new Date(Date.now() + 6 * 3600_000); // Asia/Dhaka
    return d.toISOString().replace(/[-:T]/g, '').slice(0, 14);
  }

  async create(o: { amount: string; orderId: string; callbackURL: string; ip: string }): Promise<InitResult> {
    const e = env();
    const mid = e.NAGAD_MERCHANT_ID!;
    const datetime = this.stamp();
    const sensitive = { merchantId: mid, datetime, orderId: o.orderId, challenge: randomBytes(20).toString('hex') };
    const init = await post<{ sensitiveData?: string; signature?: string; reason?: string; message?: string }>(
      `${e.NAGAD_BASE_URL}/api/dfs/check-out/initialize/${mid}/${o.orderId}`,
      { accountNumber: '', dateTime: datetime, sensitiveData: this.encrypt(sensitive), signature: this.sign(sensitive) },
      this.headers(o.ip),
    );
    if (!init.sensitiveData) throw new Error(`Nagad initialize failed: ${init.message ?? init.reason}`);
    const dec = this.decrypt(init.sensitiveData) as { paymentReferenceId: string; challenge: string };
    const order = { merchantId: mid, orderId: o.orderId, currencyCode: '050', amount: o.amount, challenge: dec.challenge };
    const done = await post<{ callBackUrl?: string; status?: string; message?: string }>(
      `${e.NAGAD_BASE_URL}/api/dfs/check-out/complete/${dec.paymentReferenceId}`,
      { sensitiveData: this.encrypt(order), signature: this.sign(order), merchantCallbackURL: o.callbackURL, additionalMerchantInfo: {} },
      this.headers(o.ip),
    );
    if (done.status !== 'Success' || !done.callBackUrl) throw new Error(`Nagad complete failed: ${done.message ?? done.status}`);
    return { redirectUrl: done.callBackUrl, gatewayPaymentId: dec.paymentReferenceId, raw: { init: { ok: true }, done } };
  }

  async verify(paymentRefId: string): Promise<VerifyResult> {
    const res = await fetch(`${env().NAGAD_BASE_URL}/api/dfs/verify/payment/${encodeURIComponent(paymentRefId)}`, { headers: { 'X-KM-Api-Version': 'v-0.2.0', 'X-KM-Client-Type': 'PC_WEB' }, signal: AbortSignal.timeout(30_000) });
    const r = (await res.json()) as { status?: string; amount?: string; issuerPaymentRefNo?: string; orderId?: string; paymentRefId?: string };
    return { success: r.status === 'Success', amount: Number(r.amount ?? 0), trxId: r.issuerPaymentRefNo, gatewayPaymentId: paymentRefId, status: r.status ?? 'unknown', raw: r };
  }
}

// ───────────────────────────── SSLCommerz (cards, net banking) ─────────────────────────────
// Docs: https://developer.sslcommerz.com/doc/v4/

export class SslCommerzGateway {
  configured() {
    const e = env();
    return !!(e.SSLCZ_BASE_URL && e.SSLCZ_STORE_ID && e.SSLCZ_STORE_PASSWORD);
  }

  async create(o: { amount: string; tranId: string; successUrl: string; failUrl: string; cancelUrl: string; ipnUrl: string; customer: { name: string; email?: string | null; phone: string; address: string; city: string }; productName: string; items: number }): Promise<InitResult> {
    const e = env();
    const r = await post<{ status?: string; GatewayPageURL?: string; sessionkey?: string; failedreason?: string }>(
      `${e.SSLCZ_BASE_URL}/gwprocess/v4/api.php`,
      {
        store_id: e.SSLCZ_STORE_ID!,
        store_passwd: e.SSLCZ_STORE_PASSWORD!,
        total_amount: o.amount,
        currency: 'BDT',
        tran_id: o.tranId,
        success_url: o.successUrl,
        fail_url: o.failUrl,
        cancel_url: o.cancelUrl,
        ipn_url: o.ipnUrl,
        cus_name: o.customer.name,
        cus_email: o.customer.email || 'customer@example.com',
        cus_add1: o.customer.address.slice(0, 50),
        cus_city: o.customer.city,
        cus_country: 'Bangladesh',
        cus_phone: o.customer.phone,
        shipping_method: 'Courier',
        ship_name: o.customer.name,
        ship_add1: o.customer.address.slice(0, 50),
        ship_city: o.customer.city,
        ship_postcode: '1000',
        ship_country: 'Bangladesh',
        num_of_item: String(o.items),
        product_name: o.productName.slice(0, 100),
        product_category: 'Clothing',
        product_profile: 'physical-goods',
      },
      {},
      true,
    );
    if (r.status !== 'SUCCESS' || !r.GatewayPageURL) throw new Error(`SSLCommerz init failed: ${r.failedreason ?? r.status}`);
    return { redirectUrl: r.GatewayPageURL, gatewayPaymentId: r.sessionkey, raw: { status: r.status, sessionkey: r.sessionkey } };
  }

  /** Server-to-server validation of a val_id (never trust the browser POST alone). */
  async validate(valId: string): Promise<VerifyResult & { tranId?: string }> {
    const e = env();
    const url = new URL(`${e.SSLCZ_BASE_URL}/validator/api/validationserverAPI.php`);
    url.searchParams.set('val_id', valId);
    url.searchParams.set('store_id', e.SSLCZ_STORE_ID!);
    url.searchParams.set('store_passwd', e.SSLCZ_STORE_PASSWORD!);
    url.searchParams.set('format', 'json');
    const res = await fetch(url, { signal: AbortSignal.timeout(30_000) });
    const r = (await res.json()) as { status?: string; tran_id?: string; amount?: string; currency?: string; store_amount?: string; bank_tran_id?: string; risk_level?: string };
    const ok = (r.status === 'VALID' || r.status === 'VALIDATED') && r.currency === 'BDT' && r.risk_level !== '1';
    const amount = Number(r.amount ?? 0);
    return { success: ok, amount, trxId: r.bank_tran_id, tranId: r.tran_id, fee: r.store_amount ? Math.max(0, amount - Number(r.store_amount)) : 0, status: r.status ?? 'unknown', raw: r };
  }

  async refund(o: { bankTranId: string; amount: string; remarks: string }) {
    const e = env();
    const url = new URL(`${e.SSLCZ_BASE_URL}/validator/api/merchantTransIDvalidationAPI.php`);
    url.searchParams.set('bank_tran_id', o.bankTranId);
    url.searchParams.set('refund_amount', o.amount);
    url.searchParams.set('refund_remarks', o.remarks.slice(0, 100));
    url.searchParams.set('store_id', e.SSLCZ_STORE_ID!);
    url.searchParams.set('store_passwd', e.SSLCZ_STORE_PASSWORD!);
    url.searchParams.set('format', 'json');
    const r = (await (await fetch(url, { signal: AbortSignal.timeout(30_000) })).json()) as { APIConnect?: string; status?: string; refund_ref_id?: string; errorReason?: string };
    if (r.APIConnect !== 'DONE' || !['success', 'processing'].includes(String(r.status))) throw new Error(`SSLCommerz refund failed: ${r.errorReason ?? r.status}`);
    return r.refund_ref_id ?? 'processing';
  }
}
