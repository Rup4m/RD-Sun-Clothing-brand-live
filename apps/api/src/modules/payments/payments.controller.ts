import { Body, Controller, Get, HttpCode, Logger, Param, Post, Query, Res } from '@nestjs/common';
import type { Response } from 'express';
import { z } from 'zod';
import { AuthUser, CurrentUser, Permissions, Public } from '../../common/decorators';
import { zod } from '../../common/pipes/zod.pipe';
import { PageQuery } from '../../common/utils/pagination';
import { env } from '../../config/env';
import { ManualPaymentInput, PaymentsService, ProcessRefundInput, RefundInput } from './payments.service';

/**
 * Gateway return URLs. These only TRIGGER server-side verification — they never mark anything paid by themselves.
 * The customer is then redirected to the storefront result page.
 */
@Controller('payments')
@Public()
export class PaymentCallbacksController {
  private readonly log = new Logger('PaymentCallbacks');
  constructor(private readonly payments: PaymentsService) {}

  private redirect(res: Response, orderNumber: string | undefined, status: string, token?: string) {
    const u = new URL('/payment/result', env().APP_URL);
    if (orderNumber) u.searchParams.set('order', orderNumber);
    if (token) u.searchParams.set('token', token);
    u.searchParams.set('status', status);
    res.redirect(303, u.toString());
  }

  @Get('bkash/callback')
  async bkash(@Query('p') p: string, @Query('paymentID') paymentID: string, @Query('status') status: string, @Res() res: Response) {
    try {
      const r = await this.payments.handleBkashCallback(p, paymentID, status);
      this.redirect(res, r.order.orderNumber, r.status === 'already' ? 'paid' : r.status, r.order.trackingToken);
    } catch (e) {
      this.log.error(`bKash callback: ${(e as Error).message}`);
      this.redirect(res, undefined, 'error');
    }
  }

  @Get('nagad/callback')
  async nagad(@Query('p') p: string, @Query('payment_ref_id') ref: string, @Res() res: Response) {
    try {
      const r = await this.payments.handleNagadCallback(p, ref);
      this.redirect(res, r.order.orderNumber, r.status === 'already' ? 'paid' : r.status, r.order.trackingToken);
    } catch (e) {
      this.log.error(`Nagad callback: ${(e as Error).message}`);
      this.redirect(res, undefined, 'error');
    }
  }

  @Post('sslcommerz/return')
  async sslReturn(@Query('p') p: string, @Body() body: { val_id?: string; tran_id?: string }, @Res() res: Response) {
    try {
      const r = await this.payments.handleSslcommerz(body?.val_id, body?.tran_id ?? p);
      this.redirect(res, r.order.orderNumber, r.status === 'already' ? 'paid' : r.status, r.order.trackingToken);
    } catch (e) {
      this.log.error(`SSLCommerz return: ${(e as Error).message}`);
      this.redirect(res, undefined, 'error');
    }
  }

  /** Instant Payment Notification (server → server). Still validated through the validation API. */
  @Post('sslcommerz/ipn')
  @HttpCode(200)
  async sslIpn(@Body() body: { val_id?: string; tran_id?: string }) {
    try {
      await this.payments.handleSslcommerz(body?.val_id, body?.tran_id);
    } catch (e) {
      this.log.warn(`IPN: ${(e as Error).message}`);
    }
    return { ok: true };
  }
}

@Controller('admin/payments')
export class PaymentsAdminController {
  constructor(private readonly payments: PaymentsService) {}

  @Get('gateways')
  @Permissions('payments.read')
  gateways() {
    return this.payments.gatewayStatus();
  }

  @Get('transactions')
  @Permissions('payments.read')
  transactions(@Query(zod(PageQuery.extend({ type: z.string().optional(), method: z.string().optional(), from: z.coerce.date().optional(), to: z.coerce.date().optional() }))) q: PageQuery & { type?: string; method?: string; from?: Date; to?: Date }) {
    return this.payments.transactions(q);
  }

  @Get('pending')
  @Permissions('payments.read')
  pending() {
    return this.payments.pendingOnline();
  }

  @Post('attempts/:id/reverify')
  @Permissions('payments.manage')
  reverify(@Param('id') id: string) {
    return this.payments.reverify(id);
  }

  @Post('orders/:orderId/manual')
  @Permissions('payments.manage')
  manual(@Param('orderId') orderId: string, @Body(zod(ManualPaymentInput)) b: z.infer<typeof ManualPaymentInput>, @CurrentUser() user: AuthUser) {
    return this.payments.recordManual(orderId, b, user);
  }

  @Get('refunds')
  @Permissions('payments.read')
  refunds(@Query(zod(PageQuery.extend({ status: z.string().optional() }))) q: PageQuery & { status?: string }) {
    return this.payments.refunds(q);
  }

  @Post('orders/:orderId/refunds')
  @Permissions('refunds.manage')
  createRefund(@Param('orderId') orderId: string, @Body(zod(RefundInput)) b: z.infer<typeof RefundInput>, @CurrentUser() user: AuthUser) {
    return this.payments.createRefund(orderId, b, user);
  }

  @Post('refunds/:id/process')
  @Permissions('refunds.manage')
  process(@Param('id') id: string, @Body(zod(ProcessRefundInput)) b: z.infer<typeof ProcessRefundInput>, @CurrentUser() user: AuthUser) {
    return this.payments.processRefund(id, b, user);
  }

  @Post('refunds/:id/cancel')
  @Permissions('refunds.manage')
  cancel(@Param('id') id: string, @CurrentUser() user: AuthUser) {
    return this.payments.cancelRefund(id, user);
  }
}
