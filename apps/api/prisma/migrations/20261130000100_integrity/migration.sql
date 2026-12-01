-- ─────────────────────────────────────────────────────────────
-- Data-integrity rules that Prisma cannot express in schema.prisma
-- ─────────────────────────────────────────────────────────────

-- Inventory can never go negative and reserved can never exceed on-hand.
ALTER TABLE "inventory"
  ADD CONSTRAINT "inventory_on_hand_nonneg"  CHECK ("onHand"   >= 0),
  ADD CONSTRAINT "inventory_reserved_nonneg" CHECK ("reserved" >= 0),
  ADD CONSTRAINT "inventory_damaged_nonneg"  CHECK ("damaged"  >= 0),
  ADD CONSTRAINT "inventory_reserved_le_on_hand" CHECK ("reserved" <= "onHand");

ALTER TABLE "stock_reservations" ADD CONSTRAINT "reservation_qty_pos" CHECK ("quantity" > 0);
ALTER TABLE "cart_items"         ADD CONSTRAINT "cart_qty_pos"        CHECK ("quantity" > 0 AND "quantity" <= 50);
ALTER TABLE "order_items"
  ADD CONSTRAINT "order_item_qty_pos"      CHECK ("quantity" > 0),
  ADD CONSTRAINT "order_item_returned_rng" CHECK ("returnedQty" >= 0 AND "returnedQty" <= "quantity"),
  ADD CONSTRAINT "order_item_money_nonneg" CHECK ("unitPrice" >= 0 AND "unitCost" >= 0 AND "lineTotal" >= 0);
ALTER TABLE "pick_list_items"    ADD CONSTRAINT "pick_qty_rng"     CHECK ("pickedQty" >= 0 AND "pickedQty" <= "quantity");
ALTER TABLE "purchase_order_items"
  ADD CONSTRAINT "po_item_qty_pos" CHECK ("quantity" > 0),
  ADD CONSTRAINT "po_item_received_rng" CHECK ("receivedQty" >= 0 AND "receivedQty" <= "quantity"),
  ADD CONSTRAINT "po_item_returned_rng" CHECK ("returnedQty" >= 0 AND "returnedQty" <= "receivedQty");
ALTER TABLE "stock_transfer_items" ADD CONSTRAINT "transfer_qty_pos" CHECK ("quantity" > 0 AND "receivedQty" >= 0 AND "receivedQty" <= "quantity");
ALTER TABLE "return_items"       ADD CONSTRAINT "return_qty_pos"   CHECK ("quantity" > 0);
ALTER TABLE "orders"
  ADD CONSTRAINT "order_money_nonneg" CHECK ("subtotal" >= 0 AND "grandTotal" >= 0 AND "shippingCharge" >= 0 AND "paidAmount" >= 0 AND "refundedAmount" >= 0),
  ADD CONSTRAINT "order_refund_le_paid" CHECK ("refundedAmount" <= "paidAmount");
ALTER TABLE "payments"     ADD CONSTRAINT "payment_amount_pos" CHECK ("amount" > 0);
ALTER TABLE "refunds"      ADD CONSTRAINT "refund_amount_pos"  CHECK ("amount" > 0);
ALTER TABLE "expenses"     ADD CONSTRAINT "expense_amount_pos" CHECK ("amount" > 0);
ALTER TABLE "reviews"      ADD CONSTRAINT "review_rating_rng"  CHECK ("rating" BETWEEN 1 AND 5);
ALTER TABLE "products"     ADD CONSTRAINT "product_prices_nonneg" CHECK ("costPrice" >= 0 AND "basePrice" >= 0 AND "discountValue" >= 0);
ALTER TABLE "product_variants" ADD CONSTRAINT "variant_prices_nonneg" CHECK ("costPrice" >= 0 AND "sellingPrice" >= 0 AND "reorderLevel" >= 0);
ALTER TABLE "coupons"      ADD CONSTRAINT "coupon_value_pos" CHECK ("value" >= 0);
ALTER TABLE "customers"    ADD CONSTRAINT "loyalty_nonneg" CHECK ("loyaltyPoints" >= 0);

-- At most ONE live shipment per order (prevents duplicate courier bookings).
CREATE UNIQUE INDEX "shipments_one_active_per_order"
  ON "shipments" ("orderId")
  WHERE "status" NOT IN ('CANCELLED', 'BOOKING_FAILED', 'RETURNED');

-- At most ONE open pick list per order.
CREATE UNIQUE INDEX "pick_lists_one_open_per_order"
  ON "pick_lists" ("orderId")
  WHERE "status" IN ('OPEN', 'IN_PROGRESS');

-- At most one ACTIVE reservation per order line.
CREATE UNIQUE INDEX "reservations_one_active_per_item"
  ON "stock_reservations" ("orderItemId")
  WHERE "status" = 'ACTIVE';

-- One primary barcode per variant.
CREATE UNIQUE INDEX "barcodes_one_primary_per_variant"
  ON "barcodes" ("variantId") WHERE "isPrimary";

-- Only one default warehouse.
CREATE UNIQUE INDEX "warehouses_single_default" ON "warehouses" ("isDefault") WHERE "isDefault";

-- Case-insensitive search helpers
CREATE INDEX "products_name_lower_idx" ON "products" (lower("name"));
CREATE INDEX "customers_name_lower_idx" ON "customers" (lower("name"));

-- The stock movement ledger is append-only.
CREATE OR REPLACE FUNCTION rdsun_block_ledger_mutation() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'stock_movements is an append-only ledger (% blocked)', TG_OP;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER stock_movements_immutable
  BEFORE UPDATE OR DELETE ON "stock_movements"
  FOR EACH ROW EXECUTE FUNCTION rdsun_block_ledger_mutation();

-- Audit log is append-only as well.
CREATE TRIGGER audit_logs_immutable
  BEFORE UPDATE OR DELETE ON "audit_logs"
  FOR EACH ROW EXECUTE FUNCTION rdsun_block_ledger_mutation();
