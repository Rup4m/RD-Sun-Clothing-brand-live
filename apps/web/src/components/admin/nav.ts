import {
  BarChart3, Boxes, Building2, ClipboardList, Coins, FileClock, LayoutDashboard, PackageCheck, PackageOpen, Receipt, RotateCcw, ScanLine, Settings, ShieldCheck, ShoppingBag, Tag, Tags, Truck, Undo2, Users, UserSquare2, Wallet, Warehouse, type LucideIcon,
} from 'lucide-react';

export interface NavItem {
  label: string;
  href: string;
  icon: LucideIcon;
  perms?: string[]; // any of
  exact?: boolean;
}

export const NAV: Array<{ group: string; items: NavItem[] }> = [
  {
    group: 'Overview',
    items: [{ label: 'Dashboard', href: '/admin', icon: LayoutDashboard, perms: ['dashboard.view'], exact: true }],
  },
  {
    group: 'Commerce',
    items: [
      { label: 'Orders', href: '/admin/orders', icon: ShoppingBag, perms: ['orders.read'] },
      { label: 'Products', href: '/admin/products', icon: Tag, perms: ['products.read'] },
      { label: 'Catalog', href: '/admin/catalog', icon: Tags, perms: ['categories.manage', 'coupons.manage', 'reviews.moderate'] },
      { label: 'Customers', href: '/admin/customers', icon: Users, perms: ['customers.read', 'support.manage'] },
      { label: 'Returns', href: '/admin/returns', icon: Undo2, perms: ['returns.read'] },
    ],
  },
  {
    group: 'Operations',
    items: [
      { label: 'Inventory', href: '/admin/inventory', icon: Boxes, perms: ['inventory.read'] },
      { label: 'Warehouses', href: '/admin/warehouses', icon: Warehouse, perms: ['inventory.read'] },
      { label: 'Scanner', href: '/admin/warehouse/scan', icon: ScanLine, perms: ['scan.use'] },
      { label: 'Picking', href: '/admin/warehouse/picking', icon: ClipboardList, perms: ['picking.perform'] },
      { label: 'Packing', href: '/admin/warehouse/packing', icon: PackageCheck, perms: ['packing.perform'] },
      { label: 'Shipments', href: '/admin/shipments', icon: Truck, perms: ['shipments.read'] },
      { label: 'Purchasing', href: '/admin/purchasing', icon: PackageOpen, perms: ['purchasing.read'] },
    ],
  },
  {
    group: 'Finance',
    items: [
      { label: 'Finance', href: '/admin/finance', icon: Wallet, perms: ['finance.read'], exact: true },
      { label: 'Payments', href: '/admin/finance/payments', icon: Receipt, perms: ['payments.read'] },
      { label: 'COD settlement', href: '/admin/finance/cod', icon: Coins, perms: ['cod.manage'] },
      { label: 'Refunds', href: '/admin/finance/refunds', icon: RotateCcw, perms: ['payments.read', 'refunds.manage'] },
    ],
  },
  {
    group: 'Insights',
    items: [{ label: 'Reports', href: '/admin/reports', icon: BarChart3, perms: ['reports.view'] }],
  },
  {
    group: 'Admin',
    items: [
      { label: 'Staff & roles', href: '/admin/staff', icon: UserSquare2, perms: ['staff.manage'] },
      { label: 'Audit log', href: '/admin/audit', icon: FileClock, perms: ['audit.read'] },
      { label: 'Settings', href: '/admin/settings', icon: Settings, perms: ['settings.manage', 'couriers.configure'] },
    ],
  },
];

export const QUICK = [
  { label: 'New order', href: '/admin/orders/new', perms: ['orders.create'], icon: ShoppingBag },
  { label: 'New product', href: '/admin/products/new', perms: ['products.write'], icon: Tag },
  { label: 'Record stock in', href: '/admin/inventory?op=STOCK_IN', perms: ['inventory.adjust'], icon: Boxes },
  { label: 'Print labels', href: '/admin/inventory/labels', perms: ['barcodes.print'], icon: ScanLine },
  { label: 'New purchase order', href: '/admin/purchasing/orders/new', perms: ['purchasing.manage'], icon: PackageOpen },
  { label: 'Add expense', href: '/admin/finance/expenses', perms: ['expenses.manage'], icon: Wallet },
  { label: 'Roles & permissions', href: '/admin/staff/roles', perms: ['staff.manage'], icon: ShieldCheck },
  { label: 'Warehouses', href: '/admin/warehouses', perms: ['inventory.read'], icon: Building2 },
];
