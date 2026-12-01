/** Single source of truth for permissions and default roles. Seeded into the DB; roles are editable at runtime. */
export const PERMISSIONS: Record<string, { module: string; description: string }> = {
  'dashboard.view': { module: 'Dashboard', description: 'View operational dashboard' },
  'dashboard.finance': { module: 'Dashboard', description: 'See revenue figures on the dashboard' },

  'products.read': { module: 'Catalog', description: 'View products and variants' },
  'products.write': { module: 'Catalog', description: 'Create and edit products, variants, images' },
  'products.delete': { module: 'Catalog', description: 'Archive / delete products' },
  'products.import': { module: 'Catalog', description: 'Bulk import / export products' },
  'pricing.write': { module: 'Catalog', description: 'Change cost and selling prices' },
  'categories.manage': { module: 'Catalog', description: 'Manage categories & collections' },
  'reviews.moderate': { module: 'Catalog', description: 'Approve / reject product reviews' },
  'coupons.manage': { module: 'Catalog', description: 'Manage coupon codes' },

  'inventory.read': { module: 'Inventory', description: 'View stock levels and ledger' },
  'inventory.adjust': { module: 'Inventory', description: 'Stock in/out, adjustments, damaged stock' },
  'inventory.transfer': { module: 'Inventory', description: 'Warehouse stock transfers' },
  'inventory.audit': { module: 'Inventory', description: 'Physical stock counts and applying audits' },
  'warehouses.manage': { module: 'Inventory', description: 'Manage warehouses, zones, racks, shelves, bins' },
  'barcodes.print': { module: 'Inventory', description: 'Generate and print barcode / QR labels' },
  'scan.use': { module: 'Inventory', description: 'Use the scanner to look up variants and stock' },

  'orders.read': { module: 'Orders', description: 'View orders' },
  'orders.create': { module: 'Orders', description: 'Create manual / phone orders' },
  'orders.update': { module: 'Orders', description: 'Confirm orders and change order status' },
  'orders.cancel': { module: 'Orders', description: 'Cancel orders' },
  'orders.assign': { module: 'Orders', description: 'Assign orders to staff' },
  'orders.export': { module: 'Orders', description: 'Export orders' },

  'picking.perform': { module: 'Warehouse', description: 'Perform picking tasks' },
  'packing.perform': { module: 'Warehouse', description: 'Perform packing and print labels' },
  'fulfilment.manage': { module: 'Warehouse', description: 'Create & assign pick lists' },

  'shipments.read': { module: 'Courier', description: 'View shipments and tracking' },
  'shipments.manage': { module: 'Courier', description: 'Book / cancel shipments, update delivery status' },
  'couriers.configure': { module: 'Courier', description: 'Configure courier providers' },
  'cod.manage': { module: 'Finance', description: 'Manage COD collections & courier settlements' },

  'payments.read': { module: 'Finance', description: 'View payments and transactions' },
  'payments.manage': { module: 'Finance', description: 'Record / verify manual payments' },
  'refunds.manage': { module: 'Finance', description: 'Create and process refunds' },
  'finance.read': { module: 'Finance', description: 'View financial reports, revenue and profit' },
  'expenses.manage': { module: 'Finance', description: 'Record and edit expenses' },

  'purchasing.read': { module: 'Purchasing', description: 'View suppliers and purchase orders' },
  'purchasing.manage': { module: 'Purchasing', description: 'Create POs, receive goods, supplier payments' },

  'customers.read': { module: 'CRM', description: 'View customers (incl. contact details)' },
  'customers.write': { module: 'CRM', description: 'Edit customers, notes, loyalty, block' },
  'support.manage': { module: 'CRM', description: 'Manage support tickets' },

  'returns.read': { module: 'Returns', description: 'View returns & exchanges' },
  'returns.manage': { module: 'Returns', description: 'Approve, receive and inspect returns' },

  'reports.view': { module: 'Reports', description: 'View operational reports' },
  'reports.export': { module: 'Reports', description: 'Export reports' },

  'staff.manage': { module: 'Admin', description: 'Manage staff accounts' },
  'roles.manage': { module: 'Admin', description: 'Manage roles and permissions' },
  'settings.manage': { module: 'Admin', description: 'Manage store, brand, shipping, payments settings' },
  'audit.read': { module: 'Admin', description: 'View audit & activity logs' },
};

export type PermissionKey = keyof typeof PERMISSIONS;

const all = Object.keys(PERMISSIONS);
const except = (...drop: string[]) => all.filter((p) => !drop.includes(p));

export const DEFAULT_ROLES: Array<{ key: string; name: string; description: string; permissions: string[] | '*' }> = [
  { key: 'super_admin', name: 'Super Admin', description: 'Unrestricted system access', permissions: '*' },
  { key: 'owner', name: 'Business Owner', description: 'Full business access', permissions: all },
  { key: 'admin', name: 'Admin', description: 'Day-to-day administration', permissions: except('roles.manage', 'audit.read') },
  {
    key: 'order_manager',
    name: 'Order Manager',
    description: 'Processes orders end to end',
    permissions: ['dashboard.view', 'products.read', 'inventory.read', 'orders.read', 'orders.create', 'orders.update', 'orders.cancel', 'orders.assign', 'orders.export', 'fulfilment.manage', 'shipments.read', 'shipments.manage', 'customers.read', 'returns.read', 'returns.manage', 'payments.read', 'scan.use', 'support.manage'],
  },
  {
    key: 'inventory_manager',
    name: 'Inventory Manager',
    description: 'Owns stock accuracy',
    permissions: ['dashboard.view', 'products.read', 'products.write', 'products.import', 'categories.manage', 'inventory.read', 'inventory.adjust', 'inventory.transfer', 'inventory.audit', 'warehouses.manage', 'barcodes.print', 'scan.use', 'purchasing.read', 'purchasing.manage', 'returns.read', 'reports.view', 'orders.read', 'fulfilment.manage'],
  },
  {
    key: 'warehouse_staff',
    name: 'Warehouse Staff',
    description: 'Picking and receiving',
    permissions: ['picking.perform', 'scan.use', 'inventory.read', 'products.read', 'barcodes.print'],
  },
  {
    key: 'packing_staff',
    name: 'Packing Staff',
    description: 'Packing and label printing',
    permissions: ['packing.perform', 'scan.use', 'products.read', 'shipments.read'],
  },
  {
    key: 'courier_manager',
    name: 'Courier Manager',
    description: 'Courier bookings, tracking, COD',
    permissions: ['dashboard.view', 'orders.read', 'shipments.read', 'shipments.manage', 'couriers.configure', 'cod.manage', 'payments.read', 'reports.view'],
  },
  {
    key: 'accountant',
    name: 'Accountant',
    description: 'Finance, expenses and settlements',
    permissions: ['dashboard.view', 'dashboard.finance', 'finance.read', 'expenses.manage', 'payments.read', 'payments.manage', 'refunds.manage', 'cod.manage', 'shipments.read', 'orders.read', 'purchasing.read', 'reports.view', 'reports.export', 'inventory.read'],
  },
  {
    key: 'support',
    name: 'Customer Support',
    description: 'Customer service and order look-up',
    permissions: ['orders.read', 'customers.read', 'customers.write', 'support.manage', 'returns.read', 'returns.manage', 'shipments.read', 'products.read'],
  },
];
