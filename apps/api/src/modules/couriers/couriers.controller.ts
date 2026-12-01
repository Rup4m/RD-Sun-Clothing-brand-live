import { Body, Controller, Get, HttpCode, Param, Post, Put, Query, Req, Res } from '@nestjs/common';
import { ShipmentStatus } from '@prisma/client';
import type { Request, Response } from 'express';
import { z } from 'zod';
import { AuthUser, CurrentUser, Permissions, Public } from '../../common/decorators';
import { zod } from '../../common/pipes/zod.pipe';
import { PageQuery } from '../../common/utils/pagination';
import { BookInput, ManualShipmentInput, ShipmentQuery, ShipmentsService } from './shipments.service';

@Controller('admin/shipments')
export class ShipmentsController {
  constructor(private readonly s: ShipmentsService) {}

  @Get()
  @Permissions('shipments.read')
  list(@Query(zod(ShipmentQuery)) q: z.infer<typeof ShipmentQuery>) {
    return this.s.list(q);
  }

  @Get('providers')
  @Permissions('shipments.read')
  providers() {
    return this.s.providerList();
  }

  @Post('providers')
  @Permissions('couriers.configure')
  createProvider(@Body(zod(z.object({ code: z.string().trim().regex(/^[A-Za-z0-9_]{2,20}$/), name: z.string().trim().min(2).max(60), trackingUrl: z.string().max(300).optional().nullable() }))) b: { code: string; name: string; trackingUrl?: string | null }) {
    return this.s.createProvider(b);
  }

  @Put('providers/:id')
  @Permissions('couriers.configure')
  updateProvider(@Param('id') id: string, @Body(zod(z.object({ name: z.string().min(2).max(60).optional(), isActive: z.boolean().optional(), trackingUrl: z.string().max(300).nullable().optional(), config: z.record(z.union([z.string(), z.number(), z.boolean()])).optional() }))) b: { name?: string; isActive?: boolean; trackingUrl?: string | null; config?: Record<string, unknown> }) {
    return this.s.updateProvider(id, b);
  }

  @Post('orders/:orderId/book')
  @Permissions('shipments.manage')
  book(@Param('orderId') orderId: string, @Body(zod(BookInput)) b: z.infer<typeof BookInput>, @CurrentUser() user: AuthUser) {
    return this.s.book(orderId, b, user);
  }

  @Post('orders/:orderId/manual')
  @Permissions('shipments.manage')
  manual(@Param('orderId') orderId: string, @Body(zod(ManualShipmentInput)) b: z.infer<typeof ManualShipmentInput>, @CurrentUser() user: AuthUser) {
    return this.s.recordManual(orderId, b, user);
  }

  @Post('bulk-book')
  @Permissions('shipments.manage')
  bulk(@Body(zod(z.object({ orderIds: z.array(z.string()).min(1).max(200), providerCode: z.string() }))) b: { orderIds: string[]; providerCode: string }, @CurrentUser() user: AuthUser) {
    return this.s.bulkBook(b.orderIds, b.providerCode, user);
  }

  @Post(':id/retry')
  @Permissions('shipments.manage')
  retry(@Param('id') id: string, @CurrentUser() user: AuthUser) {
    return this.s.retry(id, user);
  }

  @Post(':id/cancel')
  @Permissions('shipments.manage')
  cancel(@Param('id') id: string, @Body(zod(z.object({ reason: z.string().trim().min(3).max(200) }))) b: { reason: string }, @CurrentUser() user: AuthUser) {
    return this.s.cancel(id, b.reason, user);
  }

  @Post(':id/status')
  @Permissions('shipments.manage')
  status(@Param('id') id: string, @Body(zod(z.object({ status: z.nativeEnum(ShipmentStatus), note: z.string().max(300).optional() }))) b: { status: ShipmentStatus; note?: string }, @CurrentUser() user: AuthUser) {
    return this.s.manualStatus(id, b.status, b.note, user);
  }

  @Post(':id/refresh')
  @Permissions('shipments.read')
  refresh(@Param('id') id: string) {
    return this.s.refreshTracking(id);
  }

  // ─── COD ───
  @Get('cod/summary')
  @Permissions('cod.manage')
  codSummary() {
    return this.s.codSummary();
  }

  @Get('cod/collected/:providerId')
  @Permissions('cod.manage')
  collected(@Param('providerId') id: string) {
    return this.s.collectedForProvider(id);
  }

  @Get('cod/settlements')
  @Permissions('cod.manage')
  settlements(@Query(zod(PageQuery)) q: PageQuery) {
    return this.s.settlements(q);
  }

  @Post('cod/settlements')
  @Permissions('cod.manage')
  settle(@Body(zod(z.object({ providerId: z.string(), shipmentIds: z.array(z.string()).min(1).max(2000), receivedAmount: z.coerce.number().min(0), reference: z.string().max(80).optional(), note: z.string().max(500).optional(), fees: z.array(z.object({ shipmentId: z.string(), deliveryFee: z.coerce.number().min(0), codFee: z.coerce.number().min(0) })).optional() }))) b: { providerId: string; shipmentIds: string[]; receivedAmount: number; reference?: string; note?: string; fees?: Array<{ shipmentId: string; deliveryFee: number; codFee: number }> }, @CurrentUser() user: AuthUser) {
    return this.s.createSettlement(b, user);
  }
}

/** Courier status webhooks. Authenticity is verified per provider (bearer token / signature / secret query token). */
@Controller('webhooks/couriers')
@Public()
export class CourierWebhooksController {
  constructor(private readonly s: ShipmentsService) {}

  @Post(':code')
  @HttpCode(202)
  async receive(@Param('code') code: string, @Req() req: Request, @Res() res: Response) {
    const r = (await this.s.webhook(code, req.headers, req.query as Record<string, unknown>, req.body)) as { headers?: Record<string, string>; rejected?: boolean; status?: number };
    for (const [k, v] of Object.entries(r.headers ?? {})) res.setHeader(k, v);
    if (r.rejected) return res.status(401).json({ ok: false });
    res.status(202).json({ ok: true });
  }
}
