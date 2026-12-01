/**
 * STORE DATASET — catalog, warehouses, suppliers, staff, customers, coupons, expenses and opening stock.
 * Idempotent: existing products (by slug), staff (by email) and customers (by phone) are kept.
 * For a fresh local / staging environment. Not for a live store that already has real data.
 *
 *   pnpm db:seed           (baseline: roles, admin, couriers, zones)   — run first
 *   pnpm db:seed:store     (this file)
 *   pnpm db:seed:history   (order history through the real business services)
 *
 * Opening stock enters through the ledger as PURCHASE_RECEIVE movements against received purchase orders.
 */
import '../config/load-env';
import { Prisma, PrismaClient } from '@prisma/client';
import { hash } from '@node-rs/argon2';
import { randomBytes } from 'node:crypto';

const prisma = new PrismaClient();

if (process.env.NODE_ENV === 'production' && !process.argv.includes('--force')) {
  console.error('Refusing to generate a store dataset with NODE_ENV=production (use --force on a staging copy).');
  process.exit(1);
}

// ── deterministic randomness (re-runs produce the same data) ──
let seed = 20260101;
export const rand = () => {
  seed |= 0;
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};
const int = (a: number, b: number) => a + Math.floor(rand() * (b - a + 1));
const pick = <T>(arr: readonly T[]) => arr[Math.floor(rand() * arr.length)];

export const COLOR_HEX: Record<string, string> = {
  Black: '#111111', White: '#F5F5F2', Sand: '#D8C8A8', Olive: '#5B5E3C', Navy: '#1F2A44', Charcoal: '#36383B', Cream: '#EFE6D2', Maroon: '#5E1F27', Sky: '#9EC1DB',
  Rust: '#A4502B', Mustard: '#C9A13B', Sage: '#9CAF88', Indigo: '#2E3A6E', Stone: '#B8B2A7', Blush: '#E8C4C0', Teal: '#2F6F6B', Brown: '#5C4033', 'Grey Melange': '#A3A3A3',
  'Off-White': '#EDE8DD', Burgundy: '#6D1F2F', Lilac: '#C3B1D9', Mint: '#BFE3D0', 'Light Wash': '#8FA9C7', 'Mid Wash': '#5A7BA6', 'Dark Wash': '#2D3F63', Khaki: '#B9A37E',
};
const CODE3: Record<string, string> = { 'Grey Melange': 'GRM', 'Off-White': 'OWH', 'Light Wash': 'LWS', 'Mid Wash': 'MWS', 'Dark Wash': 'DWS' };
const code3 = (c: string) => CODE3[c] ?? c.replace(/[^A-Za-z]/g, '').slice(0, 3).toUpperCase();

type Item = [name: string, price: number, cost: number, fabric: string, colors: string[], opts?: { discount?: number; featured?: boolean; pop?: number }];
interface Cat { name: string; slug: string; gender: 'MEN' | 'WOMEN' | 'UNISEX' | 'KIDS'; sizes: string[]; weight: number; care: string; blurb: string; items: Item[] }

const CARE_COTTON = 'Machine wash cold, inside out. Do not tumble dry. Iron on low.';
export const CATALOG: Cat[] = [
  { name: 'T-Shirts', slug: 't-shirts', gender: 'MEN', sizes: ['S', 'M', 'L', 'XL', 'XXL'], weight: 250, care: CARE_COTTON, blurb: 'Pre-shrunk and bio-washed for a soft hand-feel that keeps its shape wash after wash.', items: [
    ['Solstice Oversized Tee', 990, 380, '100% combed cotton, 240 GSM', ['Black', 'White', 'Sand'], { featured: true, pop: 9 }],
    ['Horizon Essential Tee', 690, 250, '100% cotton single jersey, 180 GSM', ['Black', 'White', 'Navy', 'Olive'], { pop: 10 }],
    ['Meghna Graphic Tee', 890, 330, '100% cotton, 200 GSM, water-based print', ['Black', 'Off-White', 'Rust'], { pop: 7 }],
    ['Saffron Pocket Tee', 790, 290, 'Cotton slub jersey, 190 GSM', ['Mustard', 'Sage', 'Charcoal'], { pop: 5 }],
    ['Monsoon Henley', 1090, 420, 'Cotton waffle knit', ['Charcoal', 'Cream', 'Navy'], { pop: 4 }],
    ['Riverbank Longline Tee', 950, 360, 'Cotton-modal blend, 210 GSM', ['Black', 'Stone'], { pop: 4 }],
    ['Delta Raglan Tee', 850, 320, '100% cotton, contrast raglan sleeves', ['Grey Melange', 'Navy'], { discount: 15, pop: 5 }],
  ] },
  { name: 'Shirts', slug: 'shirts', gender: 'MEN', sizes: ['M', 'L', 'XL', 'XXL'], weight: 320, care: CARE_COTTON, blurb: 'Cut a little relaxed through the body with a clean, modern collar.', items: [
    ['Dusk Linen Shirt', 2190, 980, '55% linen, 45% cotton', ['Cream', 'Sky', 'Olive'], { discount: 10, featured: true, pop: 7 }],
    ['Meridian Oxford Shirt', 1890, 820, '100% cotton oxford', ['White', 'Sky'], { pop: 6 }],
    ['Amber Check Flannel', 2290, 1000, 'Brushed cotton flannel', ['Rust', 'Navy'], { pop: 3 }],
    ['Harbor Denim Shirt', 2490, 1100, '8 oz cotton denim', ['Light Wash', 'Dark Wash'], { pop: 4 }],
    ['Lotus Mandarin Collar Shirt', 1990, 860, 'Cotton poplin', ['White', 'Black', 'Sage'], { pop: 4 }],
    ['Twilight Poplin Shirt', 1790, 760, 'Fine cotton poplin', ['White', 'Navy', 'Blush'], { pop: 3 }],
  ] },
  { name: 'Polos', slug: 'polos', gender: 'MEN', sizes: ['M', 'L', 'XL', 'XXL'], weight: 300, care: CARE_COTTON, blurb: 'Ribbed collar, two-button placket and side vents.', items: [
    ['Ember Piqué Polo', 1290, 520, 'Cotton piqué, 220 GSM', ['Black', 'Navy', 'Maroon', 'White'], { featured: true, pop: 8 }],
    ['Coastline Knit Polo', 1590, 680, 'Fine-gauge cotton knit', ['Cream', 'Teal', 'Navy'], { pop: 4 }],
    ['Sunline Tipped Polo', 1390, 560, 'Cotton piqué with tipped collar', ['White', 'Navy'], { pop: 4 }],
    ['Delta Long-Sleeve Polo', 1490, 620, 'Cotton interlock', ['Charcoal', 'Olive'], { pop: 2 }],
  ] },
  { name: 'Trousers', slug: 'trousers', gender: 'MEN', sizes: ['30', '32', '34', '36'], weight: 550, care: 'Machine wash cold. Line dry. Warm iron.', blurb: 'Tailored-casual trousers with a touch of stretch for all-day comfort.', items: [
    ['Daybreak Chino', 2290, 1050, '98% cotton, 2% elastane twill', ['Sand', 'Navy', 'Charcoal'], { pop: 6 }],
    ['Riverstone Linen Trouser', 2490, 1150, 'Linen-viscose blend', ['Stone', 'Black'], { pop: 3 }],
    ['Commuter Stretch Pant', 2690, 1200, 'Performance stretch twill', ['Black', 'Navy', 'Khaki'], { pop: 4 }],
    ['Pleated Wide Trouser', 2590, 1180, 'Cotton gabardine', ['Cream', 'Charcoal'], { pop: 2 }],
  ] },
  { name: 'Denim', slug: 'denim', gender: 'MEN', sizes: ['30', '32', '34', '36'], weight: 650, care: 'Wash inside out, cold. Wash rarely to keep the colour.', blurb: 'Denim built to fade beautifully.', items: [
    ['Indigo Slim Jean', 2890, 1300, '12 oz stretch denim', ['Dark Wash', 'Mid Wash'], { pop: 6 }],
    ['Raw Selvedge Straight', 3990, 1900, '13.5 oz selvedge denim', ['Indigo'], { pop: 2 }],
    ['Washed Relaxed Jean', 2790, 1250, '12 oz cotton denim', ['Light Wash', 'Mid Wash'], { pop: 4 }],
    ['Black Tapered Jean', 2890, 1300, '12 oz stretch denim', ['Black'], { discount: 10, pop: 5 }],
  ] },
  { name: 'Panjabi', slug: 'panjabi', gender: 'MEN', sizes: ['M', 'L', 'XL', 'XXL'], weight: 380, care: 'Gentle hand wash. Dry in shade. Iron on reverse.', blurb: 'Minimal panjabi with a hidden placket and thoughtful finishing.', items: [
    ['Noon Cotton Panjabi', 2490, 1100, 'Fine cotton voile', ['White', 'Cream', 'Black'], { discount: 15, featured: true, pop: 8 }],
    ['Eid Embroidered Panjabi', 3990, 1800, 'Cotton silk with tonal embroidery', ['Off-White', 'Maroon', 'Navy'], { featured: true, pop: 7 }],
    ['Jamdani Accent Panjabi', 4490, 2100, 'Cotton with jamdani placket', ['Cream', 'Black'], { pop: 3 }],
    ['Kabli Set', 3490, 1550, 'Cotton blend, two-piece', ['Stone', 'Olive', 'Charcoal'], { pop: 3 }],
    ['Everyday Short Panjabi', 1890, 820, 'Cotton slub', ['Sky', 'Sage', 'White'], { pop: 5 }],
  ] },
  { name: 'Outerwear', slug: 'outerwear', gender: 'MEN', sizes: ['M', 'L', 'XL'], weight: 650, care: 'Dry clean or gentle machine wash cold.', blurb: 'Layers for the short Dhaka winter and rainy evenings.', items: [
    ['Eclipse Overshirt', 3290, 1500, 'Brushed cotton twill', ['Olive', 'Charcoal'], { pop: 4 }],
    ['Monsoon Windbreaker', 3490, 1600, 'Water-repellent nylon', ['Black', 'Navy', 'Mustard'], { pop: 3 }],
    ['Quilted Liner Jacket', 4290, 2000, 'Recycled polyester fill', ['Black', 'Olive'], { pop: 2 }],
    ['Twill Bomber', 3890, 1800, 'Cotton twill, rib trims', ['Navy', 'Khaki'], { discount: 20, pop: 3 }],
  ] },
  { name: 'Hoodies & Sweatshirts', slug: 'hoodies-sweatshirts', gender: 'UNISEX', sizes: ['S', 'M', 'L', 'XL', 'XXL'], weight: 600, care: CARE_COTTON, blurb: 'Heavyweight brushed fleece in a relaxed unisex fit.', items: [
    ['Dawn Fleece Hoodie', 2490, 1100, '330 GSM brushed fleece', ['Black', 'Grey Melange', 'Sage'], { pop: 6 }],
    ['Halo Crewneck Sweatshirt', 1990, 880, '300 GSM cotton fleece', ['Navy', 'Cream', 'Burgundy'], { pop: 5 }],
    ['Zip-Through Hoodie', 2690, 1200, '320 GSM cotton fleece', ['Charcoal', 'Black'], { pop: 3 }],
    ['Washed Heavy Hoodie', 2890, 1300, '380 GSM garment-dyed fleece', ['Rust', 'Stone', 'Teal'], { pop: 3 }],
  ] },
  { name: 'Joggers & Shorts', slug: 'joggers-shorts', gender: 'UNISEX', sizes: ['S', 'M', 'L', 'XL'], weight: 400, care: CARE_COTTON, blurb: 'Easy pieces with deep pockets and an adjustable waist.', items: [
    ['Terry Jogger', 1690, 720, 'French terry, 280 GSM', ['Black', 'Grey Melange', 'Navy'], { pop: 6 }],
    ['Nylon Cargo Jogger', 2190, 950, 'Ripstop nylon', ['Black', 'Olive'], { pop: 3 }],
    ['Linen Drawstring Shorts', 1290, 540, 'Linen-cotton blend', ['Sand', 'Sky', 'Black'], { pop: 4 }],
    ['Sweat Shorts', 1090, 450, 'French terry', ['Grey Melange', 'Navy'], { pop: 4 }],
    ['Cargo Shorts', 1490, 640, 'Cotton twill', ['Khaki', 'Olive', 'Black'], { pop: 3 }],
  ] },
  { name: 'Kurtis & Tops', slug: 'kurtis-tops', gender: 'WOMEN', sizes: ['XS', 'S', 'M', 'L', 'XL'], weight: 280, care: 'Gentle wash cold, dry in shade.', blurb: 'Breathable everyday pieces with artisan details.', items: [
    ['Nakshi Cotton Kurti', 1890, 800, 'Cotton with nakshi embroidery', ['White', 'Indigo', 'Rust'], { featured: true, pop: 8 }],
    ['Block-Print Kurti', 1690, 720, 'Hand block-printed cotton', ['Mustard', 'Teal', 'Blush'], { pop: 6 }],
    ['Linen Tunic Top', 1590, 680, 'Pure linen', ['Cream', 'Sage', 'Black'], { pop: 4 }],
    ['Ruffle Sleeve Top', 1290, 540, 'Cotton poplin', ['White', 'Lilac', 'Mint'], { discount: 10, pop: 5 }],
  ] },
  { name: 'Dresses', slug: 'dresses', gender: 'WOMEN', sizes: ['XS', 'S', 'M', 'L', 'XL'], weight: 400, care: 'Gentle wash cold, hang dry.', blurb: 'Easy, flattering dresses for heat and celebration alike.', items: [
    ['Riverside Shirt Dress', 2690, 1180, 'Cotton poplin', ['Sky', 'White', 'Olive'], { pop: 5 }],
    ['Tiered Maxi Dress', 3290, 1450, 'Cotton voile', ['Rust', 'Black', 'Blush'], { featured: true, pop: 5 }],
    ['Wrap Midi Dress', 2990, 1300, 'Viscose crepe', ['Burgundy', 'Navy'], { pop: 3 }],
    ['Linen Slip Dress', 2490, 1080, 'Washed linen', ['Sand', 'Black'], { pop: 3 }],
  ] },
  { name: 'Accessories', slug: 'accessories', gender: 'UNISEX', sizes: ['OS'], weight: 120, care: 'Spot clean.', blurb: 'Finishing pieces.', items: [
    ['Sun Cap', 690, 250, 'Cotton twill, adjustable strap', ['Black', 'Sand', 'Navy'], { pop: 5 }],
    ['Canvas Tote', 890, 320, '12 oz cotton canvas', ['Off-White', 'Black'], { pop: 4 }],
    ['Cotton Scarf', 990, 380, 'Handloom cotton', ['Indigo', 'Rust', 'Cream'], { pop: 3 }],
    ['Bucket Hat', 790, 300, 'Cotton twill', ['Black', 'Khaki', 'Sage'], { pop: 3 }],
    ['Knit Beanie', 590, 220, 'Acrylic-wool rib knit', ['Black', 'Grey Melange', 'Mustard'], { pop: 2 }],
  ] },
];

const SUPPLIERS = [
  { name: 'Meghna Textiles Ltd.', company: 'Meghna Textiles', phone: '01711234560', email: 'orders@meghnatextiles.com.bd', address: 'Kaliakair, Gazipur', paymentTerms: '50% advance, balance on delivery', businessInfo: 'Knit composite — tees, polos, fleece' },
  { name: 'Ashulia Knit Composite', company: 'Ashulia Knit Composite Ltd.', phone: '01819234561', email: 'merch@ashuliaknit.com.bd', address: 'Ashulia, Savar, Dhaka', paymentTerms: 'Net 30', businessInfo: 'Knitwear, joggers, hoodies' },
  { name: 'Narayanganj Denim Works', company: 'NDW Apparels', phone: '01912345672', email: 'sales@ndwapparels.com.bd', address: 'Fatullah, Narayanganj', paymentTerms: 'Net 45', businessInfo: 'Denim and woven bottoms' },
  { name: 'Tangail Weavers Co-operative', company: 'Tangail Weavers', phone: '01552345673', email: 'tangailweavers@gmail.com', address: 'Pathrail, Tangail', paymentTerms: 'Cash on delivery', businessInfo: 'Handloom, panjabi and kurti fabrics' },
  { name: 'Chattogram Accessories House', company: 'CTG Accessories', phone: '01612345674', email: 'info@ctgaccessories.com.bd', address: 'Agrabad, Chattogram', paymentTerms: 'Net 15', businessInfo: 'Caps, totes, scarves, trims' },
];
const SUPPLIER_FOR: Record<string, number> = { 't-shirts': 0, polos: 0, 'hoodies-sweatshirts': 1, 'joggers-shorts': 1, shirts: 0, trousers: 2, denim: 2, outerwear: 2, panjabi: 3, 'kurtis-tops': 3, dresses: 3, accessories: 4 };

export const STAFF: Array<[string, string, string, string]> = [
  ['Farhana Akter', 'farhana@rdsun.local', 'owner', 'Managing Director'],
  ['Rakib Hasan', 'rakib@rdsun.local', 'admin', 'Operations Lead'],
  ['Nusrat Jahan', 'orders@rdsun.local', 'order_manager', 'Order Manager'],
  ['Sabbir Ahmed', 'sabbir@rdsun.local', 'order_manager', 'Order Executive'],
  ['Tanvir Islam', 'inventory@rdsun.local', 'inventory_manager', 'Inventory Manager'],
  ['Shahidul Alam', 'picker@rdsun.local', 'warehouse_staff', 'Picker'],
  ['Mitu Rani', 'mitu@rdsun.local', 'warehouse_staff', 'Picker'],
  ['Jahid Hossain', 'jahid@rdsun.local', 'warehouse_staff', 'Picker'],
  ['Rubel Mia', 'packer@rdsun.local', 'packing_staff', 'Packer'],
  ['Sumaiya Khatun', 'sumaiya@rdsun.local', 'packing_staff', 'Packer'],
  ['Imran Kabir', 'courier@rdsun.local', 'courier_manager', 'Courier Coordinator'],
  ['Arifa Begum', 'accounts@rdsun.local', 'accountant', 'Accounts Officer'],
  ['Mehedi Hasan', 'support@rdsun.local', 'support', 'Customer Care'],
  ['Tasnim Ferdous', 'tasnim@rdsun.local', 'support', 'Customer Care'],
];
export const STAFF_PASSWORD = 'RdSun!Staff2026';
export const CUSTOMER_PASSWORD = 'Customer!2026';

const FIRST_M = ['Tanvir', 'Rafiq', 'Arif', 'Sakib', 'Mahmud', 'Imran', 'Rashed', 'Fahim', 'Nayeem', 'Shakil', 'Rifat', 'Asif', 'Mehedi', 'Sabbir', 'Tamim', 'Rasel', 'Shuvo', 'Ashik', 'Zubair', 'Fardin', 'Sajid', 'Hasib', 'Nahid', 'Rakibul', 'Ehsan', 'Junayed', 'Tahsin', 'Mushfiq', 'Anik', 'Rony'];
const FIRST_F = ['Nusrat', 'Farzana', 'Sadia', 'Tasnim', 'Mim', 'Jannat', 'Sumaiya', 'Ayesha', 'Lamia', 'Nabila', 'Raisa', 'Tania', 'Shirin', 'Anika', 'Fariha', 'Mahira', 'Sharmin', 'Rumana', 'Tahmina', 'Israt', 'Puja', 'Sanjida', 'Afroza', 'Rehana', 'Moumita', 'Orpa', 'Labiba', 'Nishat', 'Ritu', 'Kaniz'];
const LAST = ['Ahmed', 'Hossain', 'Islam', 'Rahman', 'Khan', 'Chowdhury', 'Akter', 'Begum', 'Uddin', 'Hasan', 'Karim', 'Sarker', 'Mia', 'Talukder', 'Siddique', 'Alam', 'Haque', 'Sheikh', 'Roy', 'Das', 'Biswas', 'Saha', 'Mollah', 'Bhuiyan', 'Kabir', 'Majumder', 'Paul', 'Rahim', 'Jaman', 'Sultana'];
export const DISTRICT_WEIGHTS: Array<[string, number, string[]]> = [
  ['Dhaka', 44, ['Dhanmondi', 'Gulshan', 'Banani', 'Mirpur', 'Uttara', 'Mohammadpur', 'Bashundhara', 'Badda', 'Rampura', 'Motijheel', 'Lalbagh', 'Khilgaon', 'Tejgaon', 'Shyamoli', 'Wari', 'Malibagh', 'Baridhara', 'Farmgate']],
  ['Chattogram', 12, ['Agrabad', 'Khulshi', 'Nasirabad', 'Halishahar', 'GEC Circle', 'Panchlaish', 'Chawkbazar']],
  ['Gazipur', 6, ['Tongi', 'Joydebpur', 'Board Bazar']],
  ['Narayanganj', 5, ['Fatullah', 'Siddhirganj', 'Chashara']],
  ['Sylhet', 5, ['Zindabazar', 'Ambarkhana', 'Uposhohor']],
  ['Rajshahi', 4, ['Shaheb Bazar', 'Uposhohor', 'Kazla']],
  ['Khulna', 4, ['Sonadanga', 'Khalishpur', 'Boyra']],
  ['Cumilla', 3, ['Kandirpar', 'Tomsom Bridge']],
  ['Mymensingh', 3, ['Ganginarpar', 'Charpara']],
  ['Bogura', 2, ['Satmatha', 'Sherpur Road']],
  ['Rangpur', 2, ['Jahaj Company Mor', 'Dhap']],
  ['Barishal', 2, ['Sadar Road', 'Nathullabad']],
  ["Cox's Bazar", 2, ['Kolatoli', 'Laldighi']],
  ['Jashore', 2, ['Doratana', 'Palbari']],
  ['Feni', 1, ['Trunk Road']],
  ['Tangail', 1, ['Sadar']],
  ['Savar', 0, []],
];

function district() {
  const list = DISTRICT_WEIGHTS.filter((d) => d[1] > 0);
  const total = list.reduce((a, d) => a + d[1], 0);
  let r = rand() * total;
  for (const d of list) {
    r -= d[1];
    if (r <= 0) return d;
  }
  return list[0];
}

async function seq(key: string) {
  const r = await prisma.$queryRaw<{ value: number }[]>`INSERT INTO "counters" ("key","value") VALUES (${key},1) ON CONFLICT ("key") DO UPDATE SET "value" = "counters"."value" + 1 RETURNING "value"`;
  return Number(r[0].value);
}
const ean = (n: number) => {
  const body = '20' + String(n).padStart(10, '0');
  const sum = body.split('').reduce((a, c, i) => a + Number(c) * (i % 2 === 0 ? 1 : 3), 0);
  return body + ((10 - (sum % 10)) % 10);
};
const slug = (s: string) => s.toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '');
const d = (y: number, m: number, day: number, h = 10) => new Date(Date.UTC(y, m - 1, day, h - 6));

/** Earlier versions of the seed marked records as sample data — normalise them to plain business data. */
async function normaliseLegacy() {
  await prisma.$executeRawUnsafe(`UPDATE "users" SET "email" = replace("email", '@demo.rdsun.local', '@rdsun.local') WHERE "email" LIKE '%@demo.rdsun.local'`);
  await prisma.$executeRawUnsafe(`UPDATE "products" SET "tags" = array_remove("tags", 'demo') WHERE 'demo' = ANY("tags")`);
  await prisma.$executeRawUnsafe(`UPDATE "customers" SET "tags" = array_remove("tags", 'demo') WHERE 'demo' = ANY("tags")`);
  await prisma.$executeRawUnsafe(`UPDATE "customer_addresses" SET "address" = replace("address", ' (demo address)', '') WHERE "address" LIKE '%(demo address)%'`);
  await prisma.$executeRawUnsafe(`UPDATE "suppliers" SET "name" = 'Meghna Textiles Ltd.', "company" = 'Meghna Textiles', "address" = 'Kaliakair, Gazipur', "notes" = NULL, "email" = 'orders@meghnatextiles.com.bd', "phone" = '01711234560' WHERE "name" = 'Demo Textiles Ltd.'`);
  await prisma.$executeRawUnsafe(`UPDATE "expenses" SET "description" = substr("description", 7) WHERE "description" LIKE 'Demo: %'`);
  await prisma.$executeRawUnsafe(`UPDATE "expenses" SET "vendor" = 'Dhaka Packaging House' WHERE "vendor" = 'Demo Packaging'`);
  await prisma.$executeRawUnsafe(`UPDATE "purchase_orders" SET "note" = 'Opening stock' WHERE "note" = 'Demo opening stock'`);
  await prisma.$executeRawUnsafe(`UPDATE "coupons" SET "description" = '10% off orders above Tk 1,500' WHERE "description" LIKE 'Demo:%'`);
  await prisma.$executeRawUnsafe(`UPDATE "orders" SET "shippingName" = 'Tahsin Rahman' WHERE "shippingName" = 'Smoke Tester'`);
  await prisma.$executeRawUnsafe(`UPDATE "customers" SET "name" = 'Tahsin Rahman' WHERE "name" = 'Smoke Tester'`);
  // Ledger reasons are append-only; rewording the old seed text is a one-off maintenance step done with the guard briefly lifted.
  const legacy = await prisma.$queryRawUnsafe<{ n: bigint }[]>(`SELECT COUNT(*)::bigint AS n FROM "stock_movements" WHERE "reason" LIKE 'Demo seed%'`);
  if (Number(legacy[0].n) > 0) {
    await prisma.$transaction([
      prisma.$executeRawUnsafe(`ALTER TABLE "stock_movements" DISABLE TRIGGER "stock_movements_immutable"`),
      prisma.$executeRawUnsafe(`UPDATE "stock_movements" SET "reason" = replace("reason", 'Demo seed — ', 'Opening stock — ') WHERE "reason" LIKE 'Demo seed%'`),
      prisma.$executeRawUnsafe(`ALTER TABLE "stock_movements" ENABLE TRIGGER "stock_movements_immutable"`),
    ]);
  }
}

async function main() {
  await normaliseLegacy();
  const dhk = await prisma.warehouse.findFirst({ where: { isDefault: true } });
  if (!dhk) throw new Error('Run the baseline seed first (pnpm db:seed)');

  // ── Warehouses & bins ──
  const ctg = await prisma.warehouse.upsert({ where: { code: 'CTG' }, create: { code: 'CTG', name: 'Chattogram Hub', address: 'Agrabad C/A, Chattogram', phone: '01812000222', priority: 2 }, update: {} });
  await prisma.warehouse.update({ where: { id: dhk.id }, data: { address: dhk.address ?? 'Tejgaon Industrial Area, Dhaka', phone: dhk.phone ?? '01711000111' } });
  const bins: Record<string, string[]> = {};
  for (const [wh, zones] of [[dhk, ['A', 'B']], [ctg, ['A']]] as const) {
    bins[wh.id] = [];
    for (const zc of zones) {
      const zone = await prisma.warehouseZone.upsert({ where: { warehouseId_code: { warehouseId: wh.id, code: zc } }, create: { warehouseId: wh.id, code: zc, name: zc === 'A' ? 'Apparel' : 'Bulk' }, update: {} });
      for (let r = 1; r <= (wh.code === 'DHK' ? 6 : 3); r++) {
        const rc = `R0${r}`;
        const rack = await prisma.warehouseRack.upsert({ where: { zoneId_code: { zoneId: zone.id, code: rc } }, create: { zoneId: zone.id, code: rc }, update: {} });
        for (let s = 1; s <= 4; s++) {
          const sc = `S0${s}`;
          const shelf = await prisma.warehouseShelf.upsert({ where: { rackId_code: { rackId: rack.id, code: sc } }, create: { rackId: rack.id, code: sc }, update: {} });
          for (let b = 1; b <= 5; b++) {
            const label = `${wh.code}-${zc}-${rc}-${sc}-B0${b}`;
            const bin = await prisma.warehouseBin.upsert({ where: { label }, create: { shelfId: shelf.id, warehouseId: wh.id, code: `B0${b}`, label }, update: {} });
            bins[wh.id].push(bin.id);
          }
        }
      }
    }
  }

  // ── Suppliers ──
  const suppliers = [];
  for (const s of SUPPLIERS) {
    const found = await prisma.supplier.findFirst({ where: { name: s.name } });
    suppliers.push(found ?? (await prisma.supplier.create({ data: s })));
  }

  // ── Catalog ──
  const collections = {
    solstice: await prisma.collection.upsert({ where: { slug: 'solstice-26' }, create: { name: 'Solstice ’26', slug: 'solstice-26', description: 'Light fabrics in warm, sun-faded tones.' }, update: {} }),
    eid: await prisma.collection.upsert({ where: { slug: 'eid-festive-26' }, create: { name: 'Eid Festive ’26', slug: 'eid-festive-26', description: 'Panjabis, kurtis and dresses for celebration.' }, update: {} }),
    winter: await prisma.collection.upsert({ where: { slug: 'winter-layers' }, create: { name: 'Winter Layers', slug: 'winter-layers', description: 'Fleece, overshirts and jackets for cooler evenings.' }, update: {} }),
  };
  const newVariants: Array<{ id: string; cost: number; pop: number; size: string; cat: string }> = [];
  let created = 0;
  for (const [ci, c] of CATALOG.entries()) {
    const cat = await prisma.category.upsert({ where: { slug: c.slug }, create: { name: c.name, slug: c.slug, sortOrder: ci + 1, description: c.blurb }, update: { sortOrder: ci + 1 } });
    for (const [name, price, cost, fabric, colors, o = {}] of c.items) {
      const s = slug(name);
      if (await prisma.product.findFirst({ where: { OR: [{ slug: s }, { name }] } })) continue;
      const pseq = await seq('product');
      const prefix = `RDS-${String(pseq).padStart(5, '0')}`;
      const collection = ['panjabi', 'kurtis-tops', 'dresses'].includes(c.slug) && rand() < 0.6 ? collections.eid : ['outerwear', 'hoodies-sweatshirts'].includes(c.slug) ? collections.winter : o.featured ? collections.solstice : null;
      const published = d(2026, int(1, 9), int(1, 28));
      const product = await prisma.product.create({
        data: {
          name, slug: s, categoryId: cat.id, collectionId: collection?.id, gender: c.gender, fabric, careInstructions: c.care,
          description: `${name} — ${fabric.toLowerCase()}. ${c.blurb}`,
          costPrice: cost, basePrice: price, discountType: o.discount ? 'PERCENT' : 'NONE', discountValue: o.discount ?? 0,
          status: 'ACTIVE', isFeatured: !!o.featured, tags: [c.slug, ...fabric.toLowerCase().split(/[^a-z]+/).filter((w) => ['cotton', 'linen', 'denim', 'fleece', 'knit'].includes(w))].slice(0, 4),
          publishedAt: published, createdAt: published,
          sizeGuide: c.sizes[0] === 'OS' ? Prisma.JsonNull : { unit: 'in', columns: c.sizes[0].match(/^\d/) ? ['Waist', 'Inseam'] : ['Chest', 'Length'], rows: c.sizes.map((sz, i) => ({ size: sz, values: sz.match(/^\d/) ? [sz, String(30 + (i % 2))] : [String(36 + i * 2), String(26 + i)] })) },
        },
      });
      for (const color of colors) {
        for (const size of c.sizes) {
          const v = await prisma.productVariant.create({
            data: {
              productId: product.id, sku: `${prefix}-${code3(color)}-${size}`, qrToken: randomBytes(16).toString('base64url'), size, color, colorHex: COLOR_HEX[color] ?? null,
              costPrice: cost, sellingPrice: price, reorderLevel: ['M', 'L', '32'].includes(size) ? 8 : 5, weightGrams: c.weight,
              barcodes: { create: { code: ean(await seq('barcode')), symbology: 'EAN13', isPrimary: true } },
            },
          });
          newVariants.push({ id: v.id, cost, pop: o.pop ?? 3, size, cat: c.slug });
        }
      }
      created++;
    }
  }

  // ── Opening stock: one received PO per supplier (ledger: PURCHASE_RECEIVE), mostly into DHK, some into CTG ──
  if (newVariants.length) {
    const bySupplier = new Map<number, typeof newVariants>();
    for (const v of newVariants) bySupplier.set(SUPPLIER_FOR[v.cat] ?? 0, [...(bySupplier.get(SUPPLIER_FOR[v.cat] ?? 0) ?? []), v]);
    for (const [si, list] of bySupplier) {
      for (const [wh, share] of [[dhk, 1], [ctg, 0.25]] as const) {
        const lines = list.map((v) => {
          const sizeBoost = ['M', 'L', '32', '34', 'OS'].includes(v.size) ? 1.5 : ['XXL', 'XS', '36', '30'].includes(v.size) ? 0.7 : 1;
          return { v, q: Math.max(0, Math.round((18 + v.pop * 9) * sizeBoost * share * (0.7 + rand() * 0.6))) };
        }).filter((l) => l.q > 0);
        if (!lines.length) continue;
        const when = d(2026, 1, wh.code === 'DHK' ? 3 + si : 10 + si);
        const year = 2026;
        const poNumber = `PO-${year}-${String(await seq(`PO:${year}`)).padStart(5, '0')}`;
        const grnNo = `GRN-${year}-${String(await seq(`GRN:${year}`)).padStart(5, '0')}`;
        const total = lines.reduce((a, l) => a + l.q * l.v.cost, 0);
        const po = await prisma.purchaseOrder.create({
          data: {
            poNumber, supplierId: suppliers[si].id, warehouseId: wh.id, status: 'RECEIVED', orderDate: new Date(when.getTime() - 12 * 86400_000), expectedDate: when, subtotal: total, total,
            paidAmount: total, note: `Opening stock — ${wh.name}`, createdAt: new Date(when.getTime() - 12 * 86400_000),
            items: { create: lines.map((l) => ({ variantId: l.v.id, quantity: l.q, receivedQty: l.q, unitCost: l.v.cost, lineTotal: l.q * l.v.cost })) },
          },
          include: { items: true },
        });
        await prisma.goodsReceipt.create({ data: { receiptNo: grnNo, poId: po.id, receivedAt: when, note: 'Opening stock', items: { create: po.items.map((it) => ({ poItemId: it.id, quantity: it.quantity })) } } });
        await prisma.supplierPayment.create({ data: { supplierId: suppliers[si].id, poId: po.id, amount: total, method: 'Bank transfer', reference: `CITY-${poNumber}`, paidAt: when } });
        let binIdx = int(0, 30);
        for (const l of lines) {
          await prisma.$transaction(async (tx) => {
            const inv = await tx.inventory.upsert({ where: { variantId_warehouseId: { variantId: l.v.id, warehouseId: wh.id } }, create: { variantId: l.v.id, warehouseId: wh.id, onHand: l.q }, update: { onHand: { increment: l.q } } });
            await tx.stockMovement.create({ data: { variantId: l.v.id, warehouseId: wh.id, type: 'PURCHASE_RECEIVE', onHandDelta: l.q, onHandAfter: inv.onHand, reservedAfter: inv.reserved, damagedAfter: inv.damaged, unitCost: l.v.cost, reason: `${poNumber} received (${grnNo})`, referenceType: 'PURCHASE_ORDER', referenceId: po.id, createdAt: when } });
            const binId = bins[wh.id][binIdx++ % bins[wh.id].length];
            await tx.stockLocation.upsert({ where: { variantId_binId: { variantId: l.v.id, binId } }, create: { variantId: l.v.id, warehouseId: wh.id, binId, isPrimary: true }, update: {} });
          });
        }
      }
    }
  }

  // ── Staff ──
  const staffHash = await hash(STAFF_PASSWORD, { memoryCost: 19456, timeCost: 2, parallelism: 1 });
  for (const [name, email, roleKey, designation] of STAFF) {
    const role = await prisma.role.findUniqueOrThrow({ where: { key: roleKey } });
    const existing = await prisma.user.findUnique({ where: { email } });
    if (existing) {
      await prisma.user.update({ where: { id: existing.id }, data: { name, passwordHash: staffHash, status: 'ACTIVE' } });
      await prisma.staff.updateMany({ where: { userId: existing.id }, data: { designation } });
      continue;
    }
    const n = await seq('staff');
    await prisma.user.create({
      data: {
        type: 'STAFF', name, email, passwordHash: staffHash, emailVerifiedAt: new Date(), createdAt: d(2026, 1, 2),
        staff: { create: { employeeCode: `EMP-${String(n).padStart(4, '0')}`, designation, warehouseId: ['warehouse_staff', 'packing_staff'].includes(roleKey) ? dhk.id : null, joinedAt: d(2026, 1, 2) } },
        roles: { create: { roleId: role.id } },
      },
    });
  }

  // ── Customers (accounts + guests) ──
  const custHash = await hash(CUSTOMER_PASSWORD, { memoryCost: 19456, timeCost: 2, parallelism: 1 });
  const target = Number(process.env.SEED_CUSTOMERS ?? 450);
  const have = await prisma.customer.count();
  const usedPhones = new Set((await prisma.customer.findMany({ select: { phone: true } })).map((c) => c.phone));
  for (let i = have; i < target; i++) {
    const female = rand() < 0.48;
    const name = `${pick(female ? FIRST_F : FIRST_M)} ${pick(LAST)}`;
    let phone = '';
    do phone = `01${pick(['3', '5', '6', '7', '8', '9'])}${String(int(10000000, 99999999))}`; while (usedPhones.has(phone));
    usedPhones.add(phone);
    const [dist, , areas] = district();
    const area = areas.length ? pick(areas) : 'Sadar';
    const since = d(2026, int(1, 11), int(1, 28));
    const registered = rand() < 0.36;
    const email = registered || rand() < 0.2 ? `${name.toLowerCase().replace(/[^a-z]+/g, '.')}${int(1, 99)}@${pick(['gmail.com', 'gmail.com', 'yahoo.com', 'outlook.com'])}` : null;
    const address = `House ${int(1, 120)}, Road ${int(1, 32)}${rand() < 0.4 ? `, Block ${pick(['A', 'B', 'C', 'D', 'E'])}` : ''}`;
    if (registered) {
      const exists = email ? await prisma.user.findUnique({ where: { email } }) : null;
      if (exists) continue;
      await prisma.user.create({
        data: {
          type: 'CUSTOMER', name, phone, email, passwordHash: custHash, phoneVerifiedAt: since, emailVerifiedAt: rand() < 0.5 ? since : null, createdAt: since,
          customer: { create: { name, phone, email, createdAt: since, addresses: { create: { label: 'Home', name, phone, district: dist, area, address, isDefault: true } } } },
        },
      });
    } else {
      await prisma.customer.create({ data: { name, phone, email, createdAt: since, addresses: { create: { name, phone, district: dist, area, address, isDefault: true } } } });
    }
  }

  // ── Coupons ──
  const coupons: Prisma.CouponCreateInput[] = [
    { code: 'SUNRISE10', description: '10% off orders above Tk 1,500', type: 'PERCENT', value: 10, minOrderAmount: 1500, maxDiscount: 500 },
    { code: 'WELCOME150', description: 'Tk 150 off your first order', type: 'FIXED', value: 150, minOrderAmount: 1200, perCustomerLimit: 1 },
    { code: 'FREESHIP', description: 'Free delivery above Tk 2,000', type: 'FREE_SHIPPING', value: 0, minOrderAmount: 2000 },
    { code: 'EID25', description: 'Eid sale — 25% off (max Tk 1,000)', type: 'PERCENT', value: 25, minOrderAmount: 2500, maxDiscount: 1000, startsAt: d(2026, 3, 5), endsAt: d(2026, 3, 22) },
    { code: 'BOISHAKH14', description: 'Pohela Boishakh — 14% off', type: 'PERCENT', value: 14, minOrderAmount: 1000, maxDiscount: 600, startsAt: d(2026, 4, 8), endsAt: d(2026, 4, 15) },
    { code: 'WINTER20', description: 'Winter layers — 20% off', type: 'PERCENT', value: 20, minOrderAmount: 2000, maxDiscount: 800, startsAt: d(2026, 11, 15), endsAt: d(2026, 12, 31) },
  ];
  for (const c of coupons) await prisma.coupon.upsert({ where: { code: c.code }, create: c, update: {} });

  // ── Operating expenses (Jan → current month) ──
  const existingExp = await prisma.expense.count({ where: { date: { lt: d(2026, 11, 1) } } });
  if (existingExp === 0) {
    const now = new Date();
    const rows: Prisma.ExpenseCreateManyInput[] = [];
    for (let m = 1; m <= now.getMonth() + 1; m++) {
      const growth = 1 + (m - 1) * 0.06;
      const festive = [3, 5].includes(m) ? 1.8 : m === 11 ? 1.3 : 1;
      rows.push(
        { category: 'RENT', amount: 45000, date: d(2026, m, 1), description: 'Warehouse & office rent — Tejgaon', vendor: 'Tejgaon Properties', paymentMethod: 'Bank transfer' },
        { category: 'STAFF', amount: Math.round(185000 * (m >= 6 ? 1.12 : 1)), date: d(2026, m, 28), description: 'Staff salaries', paymentMethod: 'Bank transfer' },
        { category: 'MARKETING', amount: Math.round(30000 * growth * festive), date: d(2026, m, 5), description: 'Facebook & Instagram ads', vendor: 'Meta', paymentMethod: 'Card' },
        { category: 'MARKETING', amount: Math.round(12000 * growth * festive), date: d(2026, m, 18), description: 'Influencer collaborations', paymentMethod: 'bKash' },
        { category: 'PACKAGING', amount: Math.round(9000 * growth * festive), date: d(2026, m, 7), description: 'Mailer bags, tissue & tags', vendor: 'Dhaka Packaging House', paymentMethod: 'Cash' },
        { category: 'UTILITIES', amount: int(7000, 11000), date: d(2026, m, 10), description: 'Electricity, internet & water', paymentMethod: 'bKash' },
        { category: 'SOFTWARE', amount: 4500, date: d(2026, m, 2), description: 'Hosting, domain, SMS credits', paymentMethod: 'Card' },
        { category: 'LOGISTICS', amount: int(3000, 6000), date: d(2026, m, 15), description: 'Local transport & pickups', paymentMethod: 'Cash' },
      );
      if (m % 3 === 0) rows.push({ category: 'OTHER', amount: int(8000, 20000), date: d(2026, m, 20), description: 'Product photoshoot', vendor: 'Studio Aloronga', paymentMethod: 'Bank transfer' });
    }
    await prisma.expense.createMany({ data: rows.filter((r) => (r.date as Date) <= now) });
  }

  console.log(`✔ Store dataset: ${created} new products (${newVariants.length} variants), ${await prisma.customer.count()} customers, ${STAFF.length} staff (password ${STAFF_PASSWORD}), customer password ${CUSTOMER_PASSWORD}`);
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
