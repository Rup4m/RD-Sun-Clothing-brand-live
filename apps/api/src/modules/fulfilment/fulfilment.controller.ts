import { Body, Controller, Get, Param, Post, Put, Query, Res } from '@nestjs/common';
import type { Response } from 'express';
import { z } from 'zod';
import { AuthUser, CurrentUser, Permissions } from '../../common/decorators';
import { zod } from '../../common/pipes/zod.pipe';
import { DocumentsService } from './documents.service';
import { FulfilmentService } from './fulfilment.service';

@Controller('admin/fulfilment')
export class FulfilmentController {
  constructor(
    private readonly f: FulfilmentService,
    private readonly docs: DocumentsService,
  ) {}

  @Post('pick-lists')
  @Permissions('fulfilment.manage')
  create(@Body(zod(z.object({ orderIds: z.array(z.string()).min(1).max(200), assigneeId: z.string().nullable().optional() }))) b: { orderIds: string[]; assigneeId?: string | null }, @CurrentUser() user: AuthUser) {
    return this.f.bulkCreatePickLists(b.orderIds, b.assigneeId ?? null, user);
  }

  @Get('pick-lists')
  @Permissions('picking.perform')
  list(@CurrentUser() user: AuthUser, @Query('status') status?: string, @Query('mine') mine?: string) {
    return this.f.listPickLists(user, { status, mine: mine === 'true' });
  }

  @Get('pick-lists/:id')
  @Permissions('picking.perform')
  get(@Param('id') id: string) {
    return this.f.getPickList(id);
  }

  @Post('pick-lists/:id/scan')
  @Permissions('picking.perform', 'scan.use')
  scan(@Param('id') id: string, @Body(zod(z.object({ code: z.string().trim().min(1).max(120), quantity: z.coerce.number().int().min(1).max(100).default(1) }))) b: { code: string; quantity: number }, @CurrentUser() user: AuthUser) {
    return this.f.scanPick(id, b.code, b.quantity, user);
  }

  @Put('pick-lists/:id/items/:itemId')
  @Permissions('picking.perform')
  setQty(@Param('id') id: string, @Param('itemId') itemId: string, @Body(zod(z.object({ pickedQty: z.coerce.number().int().min(0) }))) b: { pickedQty: number }, @CurrentUser() user: AuthUser) {
    return this.f.setPickedQty(id, itemId, b.pickedQty, user);
  }

  @Post('pick-lists/:id/complete')
  @Permissions('picking.perform')
  complete(@Param('id') id: string, @CurrentUser() user: AuthUser) {
    return this.f.completePick(id, user);
  }

  @Post('pick-lists/:id/assign')
  @Permissions('fulfilment.manage')
  assign(@Param('id') id: string, @Body(zod(z.object({ userId: z.string().nullable() }))) b: { userId: string | null }, @CurrentUser() user: AuthUser) {
    return this.f.reassign(id, b.userId, user);
  }

  @Get('packing')
  @Permissions('packing.perform')
  packing() {
    return this.f.packingQueue();
  }

  @Get('packing/:orderId')
  @Permissions('packing.perform')
  packView(@Param('orderId') id: string) {
    return this.f.packingView(id);
  }

  @Post('packing/:orderId/confirm')
  @Permissions('packing.perform')
  pack(@Param('orderId') id: string, @Body(zod(z.object({ scanned: z.array(z.string().max(120)).max(500).optional(), weightGrams: z.coerce.number().int().min(1).max(50000).optional(), lengthCm: z.coerce.number().int().min(1).max(300).optional(), widthCm: z.coerce.number().int().min(1).max(300).optional(), heightCm: z.coerce.number().int().min(1).max(300).optional(), packageCount: z.coerce.number().int().min(1).max(20).optional(), note: z.string().max(300).optional() }))) b: { scanned?: string[]; weightGrams?: number; lengthCm?: number; widthCm?: number; heightCm?: number; packageCount?: number; note?: string }, @CurrentUser() user: AuthUser) {
    return this.f.confirmPacking(id, b, user);
  }

  @Post('packing/:orderId/reopen')
  @Permissions('packing.perform')
  reopen(@Param('orderId') id: string, @Body(zod(z.object({ reason: z.string().trim().min(3).max(200) }))) b: { reason: string }, @CurrentUser() user: AuthUser) {
    return this.f.reopenPacking(id, b.reason, user);
  }

  // ─── printable documents (comma-separated ids for bulk printing) ───
  @Get('documents/:kind')
  @Permissions('orders.read')
  async document(@Param('kind') kind: string, @Query('ids') ids: string, @Res() res: Response) {
    const list = (ids ?? '').split(',').filter(Boolean).slice(0, 200);
    const k = z.enum(['invoice', 'packing-slip', 'shipping-label']).parse(kind);
    const pdf = k === 'invoice' ? await this.docs.invoice(list) : k === 'packing-slip' ? await this.docs.packingSlip(list) : await this.docs.shippingLabel(list);
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `inline; filename="${k}.pdf"`);
    res.send(pdf);
  }
}
