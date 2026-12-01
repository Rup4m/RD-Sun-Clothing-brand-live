import { Body, Controller, Get, Param, Post, Query } from '@nestjs/common';
import { z } from 'zod';
import { AuthUser, CurrentUser, Permissions } from '../../common/decorators';
import { zod } from '../../common/pipes/zod.pipe';
import { InspectInput, ReturnQuery, ReturnsService } from './returns.service';

@Controller('admin/returns')
export class ReturnsController {
  constructor(private readonly r: ReturnsService) {}

  @Get()
  @Permissions('returns.read')
  list(@Query(zod(ReturnQuery)) q: z.infer<typeof ReturnQuery>) {
    return this.r.list(q);
  }

  @Get(':id')
  @Permissions('returns.read')
  get(@Param('id') id: string) {
    return this.r.get(id);
  }

  @Post('orders/:orderId')
  @Permissions('returns.manage')
  create(@Param('orderId') orderId: string, @Body(zod(z.object({ type: z.enum(['RETURN', 'EXCHANGE']), reason: z.string().trim().min(3).max(200), items: z.array(z.object({ orderItemId: z.string(), quantity: z.coerce.number().int().min(1), exchangeVariantId: z.string().optional() })).min(1) }))) b: { type: 'RETURN' | 'EXCHANGE'; reason: string; items: Array<{ orderItemId: string; quantity: number; exchangeVariantId?: string }> }, @CurrentUser() user: AuthUser) {
    return this.r.createForOrder(orderId, b, user);
  }

  @Post(':id/approve')
  @Permissions('returns.manage')
  approve(@Param('id') id: string, @Body(zod(z.object({ note: z.string().max(300).optional() }))) b: { note?: string }, @CurrentUser() user: AuthUser) {
    return this.r.approve(id, b.note, user);
  }

  @Post(':id/reject')
  @Permissions('returns.manage')
  reject(@Param('id') id: string, @Body(zod(z.object({ reason: z.string().trim().min(3).max(300) }))) b: { reason: string }, @CurrentUser() user: AuthUser) {
    return this.r.reject(id, b.reason, user);
  }

  @Post(':id/pickup')
  @Permissions('returns.manage')
  pickup(@Param('id') id: string, @Body(zod(z.object({ trackingCode: z.string().max(60).optional() }))) b: { trackingCode?: string }, @CurrentUser() user: AuthUser) {
    return this.r.schedulePickup(id, b.trackingCode, user);
  }

  @Post(':id/receive')
  @Permissions('returns.manage')
  receive(@Param('id') id: string, @CurrentUser() user: AuthUser) {
    return this.r.receive(id, user);
  }

  @Post(':id/inspect')
  @Permissions('returns.manage', 'inventory.adjust')
  inspect(@Param('id') id: string, @Body(zod(InspectInput)) b: z.infer<typeof InspectInput>, @CurrentUser() user: AuthUser) {
    return this.r.inspect(id, b, user);
  }

  @Post(':id/complete')
  @Permissions('returns.manage')
  complete(@Param('id') id: string, @Body(zod(z.object({ refundMethod: z.enum(['BKASH', 'NAGAD', 'CARD', 'BANK_TRANSFER', 'MANUAL', 'COD']).optional() }))) b: { refundMethod?: 'BKASH' | 'NAGAD' | 'CARD' | 'BANK_TRANSFER' | 'MANUAL' | 'COD' }, @CurrentUser() user: AuthUser) {
    return this.r.complete(id, user, b);
  }
}
