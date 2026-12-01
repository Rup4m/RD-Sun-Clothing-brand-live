import { Body, Controller, Delete, Get, Param, Post, Put, Query, Res } from '@nestjs/common';
import type { Response } from 'express';
import { z } from 'zod';
import { AuthUser, CurrentUser, Permissions } from '../../common/decorators';
import { zod } from '../../common/pipes/zod.pipe';
import { sendExport } from '../../common/utils/export';
import { PageQuery } from '../../common/utils/pagination';
import { BulkStockInput, InventoryQuery, InventoryService, MovementQuery, StockOpInput, TransferInput } from './inventory.service';
import { GridInput, LocationInput, WarehouseInput, WarehousesService } from './warehouses.service';

@Controller('admin/inventory')
export class InventoryController {
  constructor(private readonly inv: InventoryService) {}

  @Get()
  @Permissions('inventory.read')
  list(@Query(zod(InventoryQuery)) q: z.infer<typeof InventoryQuery>) {
    return this.inv.list(q);
  }

  @Get('export')
  @Permissions('inventory.read', 'reports.export')
  async export(@Query(zod(InventoryQuery.extend({ format: z.enum(['csv', 'xlsx', 'pdf']).default('xlsx') }))) q: z.infer<typeof InventoryQuery> & { format: 'csv' | 'xlsx' | 'pdf' }, @Res() res: Response) {
    const data = await this.inv.list({ ...q, page: 1, pageSize: 100000 } as never);
    await sendExport(res, q.format, 'inventory', data.items, [
      { key: 'productName', header: 'Product', width: 28 },
      { key: 'sku', header: 'SKU', width: 20 },
      { key: 'color', header: 'Color' },
      { key: 'size', header: 'Size', width: 8 },
      { key: 'onHand', header: 'On hand', numeric: true, width: 10 },
      { key: 'reserved', header: 'Reserved', numeric: true, width: 10 },
      { key: 'available', header: 'Available', numeric: true, width: 10 },
      { key: 'damaged', header: 'Damaged', numeric: true, width: 10 },
      { key: 'reorderLevel', header: 'Reorder lvl', numeric: true, width: 10 },
      { key: 'status', header: 'Status', width: 8 },
    ], 'Inventory report');
  }

  @Get('movements')
  @Permissions('inventory.read')
  movements(@Query(zod(MovementQuery)) q: z.infer<typeof MovementQuery>) {
    return this.inv.movements(q);
  }

  @Get('valuation')
  @Permissions('inventory.read')
  valuation(@Query('warehouseId') warehouseId?: string) {
    return this.inv.valuation(warehouseId || undefined);
  }

  @Get('low-stock')
  @Permissions('inventory.read')
  lowStock() {
    return this.inv.lowStock();
  }

  @Get('variants/:id')
  @Permissions('inventory.read')
  variant(@Param('id') id: string) {
    return this.inv.variantDetail(id);
  }

  @Post('operations')
  @Permissions('inventory.adjust')
  operate(@Body(zod(StockOpInput)) body: StockOpInput, @CurrentUser() user: AuthUser) {
    return this.inv.operate(body, user);
  }

  @Post('bulk')
  @Permissions('inventory.adjust')
  bulk(@Body(zod(BulkStockInput)) body: z.infer<typeof BulkStockInput>, @CurrentUser() user: AuthUser) {
    return this.inv.bulkUpdate(body, user);
  }

  @Post('locations')
  @Permissions('inventory.adjust')
  setLocation(@Body(zod(z.object({ variantId: z.string(), warehouseId: z.string(), binId: z.string() }))) b: { variantId: string; warehouseId: string; binId: string }, @CurrentUser() user: AuthUser) {
    return this.inv.setLocation(b.variantId, b.warehouseId, b.binId, user);
  }

  @Delete('locations/:id')
  @Permissions('inventory.adjust')
  removeLocation(@Param('id') id: string) {
    return this.inv.removeLocation(id);
  }

  // transfers
  @Get('transfers')
  @Permissions('inventory.read')
  transfers(@Query(zod(PageQuery.extend({ status: z.string().optional() }))) q: PageQuery & { status?: string }) {
    return this.inv.listTransfers(q);
  }

  @Get('transfers/:id')
  @Permissions('inventory.read')
  transfer(@Param('id') id: string) {
    return this.inv.getTransfer(id);
  }

  @Post('transfers')
  @Permissions('inventory.transfer')
  createTransfer(@Body(zod(TransferInput)) b: z.infer<typeof TransferInput>, @CurrentUser() user: AuthUser) {
    return this.inv.createTransfer(b, user);
  }

  @Post('transfers/:id/dispatch')
  @Permissions('inventory.transfer')
  dispatch(@Param('id') id: string, @CurrentUser() user: AuthUser) {
    return this.inv.dispatchTransfer(id, user);
  }

  @Post('transfers/:id/receive')
  @Permissions('inventory.transfer')
  receive(@Param('id') id: string, @Body(zod(z.object({ items: z.array(z.object({ itemId: z.string(), receivedQty: z.coerce.number().int().min(0) })).optional() }))) b: { items?: Array<{ itemId: string; receivedQty: number }> }, @CurrentUser() user: AuthUser) {
    return this.inv.receiveTransfer(id, b.items, user);
  }

  @Post('transfers/:id/cancel')
  @Permissions('inventory.transfer')
  cancelTransfer(@Param('id') id: string, @CurrentUser() user: AuthUser) {
    return this.inv.cancelTransfer(id, user);
  }

  // audits
  @Get('audits')
  @Permissions('inventory.read')
  audits(@Query(zod(PageQuery)) q: PageQuery) {
    return this.inv.listAudits(q);
  }

  @Post('audits')
  @Permissions('inventory.audit')
  startAudit(@Body(zod(z.object({ warehouseId: z.string(), note: z.string().max(300).optional() }))) b: { warehouseId: string; note?: string }, @CurrentUser() user: AuthUser) {
    return this.inv.startAudit(b.warehouseId, b.note, user);
  }

  @Get('audits/:id')
  @Permissions('inventory.read')
  audit(@Param('id') id: string) {
    return this.inv.getAudit(id);
  }

  @Post('audits/:id/count')
  @Permissions('inventory.audit')
  count(@Param('id') id: string, @Body(zod(z.object({ code: z.string().trim().max(80).optional(), variantId: z.string().optional(), quantity: z.coerce.number().int().min(0).max(100000).default(1), mode: z.enum(['add', 'set']).default('add') }))) b: { code?: string; variantId?: string; quantity: number; mode: 'add' | 'set' }) {
    return this.inv.countItem(id, b);
  }

  @Post('audits/:id/apply')
  @Permissions('inventory.audit', 'inventory.adjust')
  apply(@Param('id') id: string, @CurrentUser() user: AuthUser) {
    return this.inv.applyAudit(id, user);
  }

  @Post('audits/:id/cancel')
  @Permissions('inventory.audit')
  cancelAudit(@Param('id') id: string) {
    return this.inv.cancelAudit(id);
  }
}

@Controller('admin/warehouses')
export class WarehousesController {
  constructor(private readonly wh: WarehousesService) {}

  @Get()
  @Permissions('inventory.read')
  list() {
    return this.wh.list();
  }

  @Get('bins/:label')
  @Permissions('inventory.read')
  bin(@Param('label') label: string) {
    return this.wh.binContents(label);
  }

  @Get(':id')
  @Permissions('inventory.read')
  get(@Param('id') id: string) {
    return this.wh.get(id);
  }

  @Get(':id/bins')
  @Permissions('inventory.read')
  bins(@Param('id') id: string, @Query('q') q?: string) {
    return this.wh.bins(id, q);
  }

  @Post()
  @Permissions('warehouses.manage')
  create(@Body(zod(WarehouseInput)) b: z.infer<typeof WarehouseInput>) {
    return this.wh.create(b);
  }

  @Put(':id')
  @Permissions('warehouses.manage')
  update(@Param('id') id: string, @Body(zod(WarehouseInput)) b: z.infer<typeof WarehouseInput>) {
    return this.wh.update(id, b);
  }

  @Post(':id/locations')
  @Permissions('warehouses.manage')
  addLocation(@Param('id') id: string, @Body(zod(LocationInput)) b: z.infer<typeof LocationInput>) {
    return this.wh.addLocation(id, b);
  }

  @Post(':id/grid')
  @Permissions('warehouses.manage')
  grid(@Param('id') id: string, @Body(zod(GridInput)) b: z.infer<typeof GridInput>) {
    return this.wh.generateGrid(id, b);
  }

  @Delete('locations/:level/:id')
  @Permissions('warehouses.manage')
  removeLocation(@Param('level') level: 'zone' | 'rack' | 'shelf' | 'bin', @Param('id') id: string) {
    return this.wh.removeLocation(z.enum(['zone', 'rack', 'shelf', 'bin']).parse(level), id);
  }
}
