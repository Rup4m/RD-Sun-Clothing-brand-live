import { Controller, Get, Module } from '@nestjs/common';
import { APP_FILTER, APP_GUARD, APP_INTERCEPTOR } from '@nestjs/core';
import { JwtModule } from '@nestjs/jwt';
import { ScheduleModule } from '@nestjs/schedule';
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import { env } from './config/env';
import { Public } from './common/decorators';
import { AuthGuard } from './common/guards/auth.guard';
import { AllExceptionsFilter } from './common/filters/all-exceptions.filter';
import { PrismaModule, PrismaService } from './prisma/prisma.service';
import { CacheModule } from './modules/cache/cache.service';
import { ActivityInterceptor, AuditService } from './modules/audit/audit.service';
import { AuthService } from './modules/auth/auth.service';
import { AuthController } from './modules/auth/auth.controller';
import { QueueService } from './modules/jobs/queue.service';
import { SchedulerService } from './modules/jobs/scheduler.service';
import { MessagingService } from './modules/notifications/messaging.service';
import { NotificationsService } from './modules/notifications/notifications.service';
import { SettingsService } from './modules/settings/settings.service';
import { StorageService } from './modules/storage/storage.service';
import { ProductsService } from './modules/catalog/products.service';
import { ImportExportService } from './modules/catalog/import-export.service';
import { ProductsController, TaxonomyController } from './modules/catalog/catalog.controller';
import { StockLedgerService } from './modules/inventory/stock-ledger.service';
import { InventoryService } from './modules/inventory/inventory.service';
import { WarehousesService } from './modules/inventory/warehouses.service';
import { InventoryController, WarehousesController } from './modules/inventory/inventory.controller';
import { LabelsService } from './modules/barcodes/labels.service';
import { BarcodesController, ScanController } from './modules/barcodes/barcodes.controller';
import { PricingService } from './modules/orders/pricing.service';
import { OrdersService } from './modules/orders/orders.service';
import { OrdersController } from './modules/orders/orders.controller';
import { FulfilmentService } from './modules/fulfilment/fulfilment.service';
import { DocumentsService } from './modules/fulfilment/documents.service';
import { FulfilmentController } from './modules/fulfilment/fulfilment.controller';
import { ShipmentsService } from './modules/couriers/shipments.service';
import { CourierWebhooksController, ShipmentsController } from './modules/couriers/couriers.controller';
import { PaymentsService } from './modules/payments/payments.service';
import { PaymentCallbacksController, PaymentsAdminController } from './modules/payments/payments.controller';
import { CartService } from './modules/storefront/cart.service';
import { CatalogPublicService } from './modules/storefront/catalog-public.service';
import { AccountController, CartController, CheckoutController, StoreController } from './modules/storefront/storefront.controller';
import { ReturnsService } from './modules/returns/returns.service';
import { ReturnsController } from './modules/returns/returns.controller';
import { PurchasingService } from './modules/purchasing/purchasing.service';
import { PurchasingController } from './modules/purchasing/purchasing.controller';
import { CustomersController } from './modules/customers/customers.controller';
import { FinanceService } from './modules/finance/finance.service';
import { ReportsService } from './modules/reports/reports.service';
import { DashboardService } from './modules/reports/dashboard.service';
import { ReportsController } from './modules/reports/reports.controller';
import { AdminController } from './modules/admin/admin.controller';

@Controller('health')
class HealthController {
  constructor(private readonly prisma: PrismaService) {}
  @Public()
  @Get()
  async health() {
    await this.prisma.$queryRaw`SELECT 1`;
    return { status: 'ok', time: new Date().toISOString() };
  }
}

/**
 * Modular monolith: each business module lives in src/modules/<name> with its own service(s) and
 * controller(s). They're registered in one Nest module to keep DI simple; boundaries are enforced
 * by convention — modules talk to each other only through services, and only StockLedgerService
 * mutates inventory.
 */
@Module({
  imports: [
    PrismaModule,
    CacheModule,
    JwtModule.register({ global: true, secret: env().JWT_ACCESS_SECRET, signOptions: { issuer: 'rd-sun', audience: 'rd-sun' }, verifyOptions: { issuer: 'rd-sun', audience: 'rd-sun' } }),
    ThrottlerModule.forRoot({
      throttlers: [{ name: 'default', ttl: 60_000, limit: 300 }],
      // Only the automated test-suite may disable rate limiting.
      skipIf: () => env().NODE_ENV === 'test' && process.env.THROTTLE_DISABLED === 'true',
    }),
    ScheduleModule.forRoot(),
  ],
  controllers: [
    HealthController,
    AuthController,
    ProductsController,
    TaxonomyController,
    InventoryController,
    WarehousesController,
    BarcodesController,
    ScanController,
    OrdersController,
    FulfilmentController,
    ShipmentsController,
    CourierWebhooksController,
    PaymentCallbacksController,
    PaymentsAdminController,
    StoreController,
    CartController,
    CheckoutController,
    AccountController,
    ReturnsController,
    PurchasingController,
    CustomersController,
    ReportsController,
    AdminController,
  ],
  providers: [
    AuditService,
    AuthService,
    QueueService,
    MessagingService,
    NotificationsService,
    SettingsService,
    StorageService,
    ProductsService,
    ImportExportService,
    StockLedgerService,
    InventoryService,
    WarehousesService,
    LabelsService,
    PricingService,
    OrdersService,
    FulfilmentService,
    DocumentsService,
    ShipmentsService,
    PaymentsService,
    CartService,
    CatalogPublicService,
    ReturnsService,
    PurchasingService,
    FinanceService,
    ReportsService,
    DashboardService,
    SchedulerService,
    { provide: APP_GUARD, useClass: ThrottlerGuard },
    { provide: APP_GUARD, useClass: AuthGuard },
    { provide: APP_INTERCEPTOR, useClass: ActivityInterceptor },
    { provide: APP_FILTER, useClass: AllExceptionsFilter },
  ],
})
export class AppModule {}
