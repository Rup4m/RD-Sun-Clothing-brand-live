import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import nodemailer, { Transporter } from 'nodemailer';
import { PrismaService } from '../../prisma/prisma.service';
import { env } from '../../config/env';
import { QueueService } from '../jobs/queue.service';

export interface OutboundMessage {
  channel: 'SMS' | 'EMAIL' | 'WHATSAPP';
  to: string;
  template: string;
  body: string;
  subject?: string;
}

const QUEUE = 'messages';

/**
 * Outbound customer messaging (SMS / email / WhatsApp) via approved providers.
 * Every message is logged in message_logs. Delivery happens in a background job with retries.
 * When a provider is not configured the message is marked SKIPPED (and printed in dev) — never faked as sent.
 */
@Injectable()
export class MessagingService implements OnModuleInit {
  private readonly log = new Logger('Messaging');
  private mailer?: Transporter;

  constructor(
    private readonly prisma: PrismaService,
    private readonly queue: QueueService,
  ) {}

  onModuleInit() {
    this.queue.process(QUEUE, (d: { id: string }) => this.deliver(d.id));
    const e = env();
    if (e.SMTP_HOST) {
      this.mailer = nodemailer.createTransport({ host: e.SMTP_HOST, port: e.SMTP_PORT, secure: e.SMTP_PORT === 465, auth: e.SMTP_USER ? { user: e.SMTP_USER, pass: e.SMTP_PASS } : undefined });
    }
  }

  channels() {
    const e = env();
    return {
      email: !!e.SMTP_HOST,
      sms: e.SMS_PROVIDER !== 'log' && !!e.SMS_API_KEY,
      whatsapp: !!(e.WHATSAPP_TOKEN && e.WHATSAPP_PHONE_NUMBER_ID),
    };
  }

  async send(m: OutboundMessage) {
    const row = await this.prisma.messageLog.create({
      data: { channel: m.channel, to: m.to, template: m.template, body: m.subject ? `${m.subject}\n\n${m.body}` : m.body },
    });
    await this.queue.add(QUEUE, { id: row.id }, { attempts: 4 });
    return row.id;
  }

  private async deliver(id: string) {
    const m = await this.prisma.messageLog.findUnique({ where: { id } });
    if (!m || m.status === 'SENT' || m.status === 'SKIPPED') return;
    const e = env();
    try {
      let providerRef: string | undefined;
      if (m.channel === 'EMAIL') {
        if (!this.mailer) return this.skip(m.id, m.to, m.body, 'SMTP not configured');
        const [subject, ...rest] = m.body.split('\n\n');
        const info = await this.mailer.sendMail({ from: e.SMTP_FROM, to: m.to, subject, text: rest.join('\n\n') || subject });
        providerRef = info.messageId;
      } else if (m.channel === 'SMS') {
        if (e.SMS_PROVIDER === 'log' || !e.SMS_API_KEY) return this.skip(m.id, m.to, m.body, 'SMS provider not configured');
        // BulkSMSBD-compatible HTTP API (most BD SMS gateways expose the same shape).
        const url = new URL(e.SMS_API_URL ?? 'https://bulksmsbd.net/api/smsapi');
        url.searchParams.set('api_key', e.SMS_API_KEY);
        url.searchParams.set('senderid', e.SMS_SENDER_ID ?? '');
        url.searchParams.set('number', m.to.startsWith('0') ? `88${m.to}` : m.to);
        url.searchParams.set('message', m.body);
        const r = await fetch(url, { method: 'POST', signal: AbortSignal.timeout(15_000) });
        const text = await r.text();
        if (!r.ok) throw new Error(`SMS HTTP ${r.status}: ${text.slice(0, 200)}`);
        let parsed: { response_code?: number; success_message?: string; error_message?: string } = {};
        try {
          parsed = JSON.parse(text);
        } catch {
          /* non-JSON provider */
        }
        if (parsed.response_code && parsed.response_code !== 202) throw new Error(`SMS rejected: ${parsed.error_message ?? text.slice(0, 200)}`);
        providerRef = text.slice(0, 120);
      } else {
        if (!e.WHATSAPP_TOKEN || !e.WHATSAPP_PHONE_NUMBER_ID) return this.skip(m.id, m.to, m.body, 'WhatsApp not configured');
        const r = await fetch(`https://graph.facebook.com/v20.0/${e.WHATSAPP_PHONE_NUMBER_ID}/messages`, {
          method: 'POST',
          headers: { Authorization: `Bearer ${e.WHATSAPP_TOKEN}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({ messaging_product: 'whatsapp', to: m.to.replace(/^0/, '880'), type: 'text', text: { body: m.body } }),
          signal: AbortSignal.timeout(15_000),
        });
        const j = (await r.json()) as { messages?: { id: string }[]; error?: { message: string } };
        if (!r.ok) throw new Error(`WhatsApp: ${j.error?.message ?? r.status}`);
        providerRef = j.messages?.[0]?.id;
      }
      await this.prisma.messageLog.update({ where: { id }, data: { status: 'SENT', sentAt: new Date(), providerRef, error: null } });
    } catch (err) {
      await this.prisma.messageLog.update({ where: { id }, data: { status: 'FAILED', error: (err as Error).message.slice(0, 500) } });
      throw err;
    }
  }

  private async skip(id: string, to: string, body: string, reason: string) {
    if (env().NODE_ENV !== 'production') this.log.log(`[${reason}] → ${to}: ${body}`);
    await this.prisma.messageLog.update({ where: { id }, data: { status: 'SKIPPED', error: reason } });
  }
}
