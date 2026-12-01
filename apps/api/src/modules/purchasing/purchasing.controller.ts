import { Body, Controller, Get, Param, Post, Put, Query } from '@nestjs/common';
import { z } from 'zod';
import { AuthUser, CurrentUser, Permissions } from '../../common/decorators';
import { zod } from '../../common/pipes/zod.pipe';
import { PageQuery } from '../../common/utils/pagination';
import { POInput, PurchasingService, ReceiveInput, SupplierInput } from './purchasing.service';

@Controller('admin/purchasing')
export class PurchasingController {
  constructor(private readonly p: PurchasingService) {}

  @Get('suppliers')
  @Permissions('purchasing.read')
  suppliers(@Query(zod(PageQuery)) q: PageQuery) {
    return this.p.suppliers(q);
  }

  @Get('suppliers/:id')
  @Permissions('purchasing.read')
  supplier(@Param('id') id: string) {
    return this.p.supplier(id);
  }

  @Post('suppliers')
  @Permissions('purchasing.manage')
  createSupplier(@Body(zod(SupplierInput)) b: z.infer<typeof SupplierInput>) {
    return this.p.createSupplier(b);
  }

  @Put('suppliers/:id')
  @Permissions('purchasing.manage')
  updateSupplier(@Param('id') id: string, @Body(zod(SupplierInput)) b: z.infer<typeof SupplierInput>) {
    return this.p.updateSupplier(id, b);
  }

  @Post('suppliers/payments')
  @Permissions('purchasing.manage')
  pay(@Body(zod(z.object({ supplierId: z.string(), poId: z.string().optional().nullable(), amount: z.coerce.number().positive(), method: z.string().min(2).max(30), reference: z.string().max(80).optional(), note: z.string().max(300).optional(), paidAt: z.coerce.date().optional() }))) b: { supplierId: string; poId?: string | null; amount: number; method: string; reference?: string; note?: string; paidAt?: Date }, @CurrentUser() user: AuthUser) {
    return this.p.pay(b, user);
  }

  @Get('orders')
  @Permissions('purchasing.read')
  list(@Query(zod(PageQuery.extend({ status: z.string().optional(), supplierId: z.string().optional() }))) q: PageQuery & { status?: string; supplierId?: string }) {
    return this.p.list(q);
  }

  @Get('orders/:id')
  @Permissions('purchasing.read')
  get(@Param('id') id: string) {
    return this.p.get(id);
  }

  @Post('orders')
  @Permissions('purchasing.manage')
  create(@Body(zod(POInput)) b: z.infer<typeof POInput>, @CurrentUser() user: AuthUser) {
    return this.p.create(b, user);
  }

  @Put('orders/:id')
  @Permissions('purchasing.manage')
  update(@Param('id') id: string, @Body(zod(POInput)) b: z.infer<typeof POInput>) {
    return this.p.update(id, b);
  }

  @Post('orders/:id/status')
  @Permissions('purchasing.manage')
  status(@Param('id') id: string, @Body(zod(z.object({ status: z.enum(['ORDERED', 'CANCELLED', 'CLOSED']) }))) b: { status: 'ORDERED' | 'CANCELLED' | 'CLOSED' }, @CurrentUser() user: AuthUser) {
    return this.p.setStatus(id, b.status, user);
  }

  @Post('orders/:id/receive')
  @Permissions('purchasing.manage', 'inventory.adjust')
  receive(@Param('id') id: string, @Body(zod(ReceiveInput)) b: z.infer<typeof ReceiveInput>, @CurrentUser() user: AuthUser) {
    return this.p.receive(id, b, user);
  }

  @Post('orders/:id/return')
  @Permissions('purchasing.manage', 'inventory.adjust')
  ret(@Param('id') id: string, @Body(zod(z.object({ note: z.string().max(300).optional(), items: z.array(z.object({ poItemId: z.string(), quantity: z.coerce.number().int().min(0) })).min(1) }))) b: { note?: string; items: Array<{ poItemId: string; quantity: number }> }, @CurrentUser() user: AuthUser) {
    return this.p.returnToSupplier(id, b, user);
  }
}
