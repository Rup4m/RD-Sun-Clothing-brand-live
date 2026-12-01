/**
 * PRODUCT PHOTOS — attaches free, commercially-usable clothing photos to every product.
 *
 * Providers, in order of preference:
 *   PEXELS_API_KEY        https://www.pexels.com/api/       colour-matched photos, downloaded & stored by you
 *   UNSPLASH_ACCESS_KEY   https://unsplash.com/developers   colour-matched photos, hot-linked per Unsplash API rules
 *   (no key)              Openverse — CC0 / public-domain PHOTOGRAPHS only (StockSnap, rawpixel, Wikimedia),
 *                         no attribution required. Generic garment photos, not colour-matched.
 *
 *   pnpm --filter api seed:images              # products without images
 *   pnpm --filter api seed:images -- --replace # replace existing images too
 *
 * All photos are centre-cropped to 900×1200 (3:4) so cards line up. Credits → docs/IMAGE_CREDITS.md.
 * Photos are matched by keyword — review them in Admin → Products and replace with your own photography.
 */
import '../config/load-env';
import { PrismaClient } from '@prisma/client';
import sharp from 'sharp';
import fs from 'node:fs';
import path from 'node:path';
import { StorageService } from '../modules/storage/storage.service';

const prisma = new PrismaClient();
const storage = new StorageService();
const PEXELS = process.env.PEXELS_API_KEY;
const UNSPLASH = process.env.UNSPLASH_ACCESS_KEY;
const PROVIDER = PEXELS ? 'Pexels' : UNSPLASH ? 'Unsplash' : 'Openverse';
const REPLACE = process.argv.includes('--replace');
const MAX_COLOURS = Number(process.env.IMAGES_PER_PRODUCT ?? 3);
const UA = 'RD-Sun-catalog-setup/1.0 (product photo import)';

interface Photo { id: string; url: string; hotlink: boolean; credit: string; link: string; title: string; license: string }

/** Garment keyword per product name → [stock-photo search term, title must match, Openverse fallback terms] */
const GARMENT: Array<[RegExp, string, RegExp, string[]]> = [
  [/henley/i, 'henley shirt', /t-?shirt|tee|shirt/i, ['t-shirt', 'henley']],
  [/tee/i, 't-shirt', /t-?shirt|tee/i, ['t-shirt', 'tshirt']],
  [/denim shirt/i, 'denim shirt', /shirt|denim/i, ['denim shirt', 'shirt']],
  [/flannel/i, 'flannel shirt', /shirt|flannel/i, ['flannel shirt', 'shirt']],
  [/shirt dress/i, 'shirt dress', /dress/i, ['dress']],
  [/shirt/i, 'button shirt', /shirt/i, ['shirt', 'dress shirt', 'man shirt', 'woman shirt', 'shirts hanging']],
  [/polo/i, 'polo shirt', /polo|shirt/i, ['polo shirt', 'polo', 'shirt', 'shirts hanging']],
  [/jean|selvedge/i, 'jeans', /jean|denim/i, ['jeans']],
  [/chino|pant|trouser/i, 'chino pants', /trouser|pants|chino/i, ['trousers', 'pants', 'chinos', 'wide leg pants', 'cargo pants']],
  [/kabli|panjabi/i, 'men kurta', /kurta|panjabi|punjabi/i, ['kurta', 'punjabi dress', 'kurta pajama', 'indian men traditional']],
  [/kurti|tunic/i, 'kurti', /kurt|tunic|blouse|top/i, ['kurti', 'kurta', 'blouse', 'tunic']],
  [/ruffle/i, 'ruffle blouse', /blouse|top/i, ['blouse', 'woman blouse', 'top']],
  [/windbreaker|bomber|quilted|overshirt|jacket/i, 'jacket', /jacket|coat/i, ['jacket', 'bomber jacket', 'windbreaker', 'coat', 'denim jacket']],
  [/hoodie/i, 'hoodie', /hood/i, ['hoodie', 'hooded sweatshirt', 'hoody']],
  [/sweatshirt|crewneck/i, 'sweatshirt', /sweat|sweater/i, ['sweatshirt', 'sweater']],
  [/jogger/i, 'joggers', /jogger|sweatpant|track|pants/i, ['sweatpants', 'joggers', 'jogging pants', 'track pants']],
  [/shorts/i, 'shorts', /shorts/i, ['shorts', 'men shorts', 'cargo shorts']],
  [/dress/i, 'dress', /dress/i, ['summer dress', 'dress', 'maxi dress', 'woman dress']],
  [/cap/i, 'baseball cap', /\bcap\b/i, ['baseball cap', 'cap']],
  [/bucket hat/i, 'bucket hat', /\bhat\b/i, ['hat']],
  [/beanie/i, 'beanie', /beanie/i, ['beanie']],
  [/tote/i, 'canvas tote bag', /bag|tote/i, ['tote bag', 'canvas bag']],
  [/scarf/i, 'cotton scarf', /scarf/i, ['scarf']],
];
/** Titles that indicate the photo is not a product-style garment shot. */
const EXCLUDE = /wedding|bride|gown|snowman|fungus|amanita|death|weevil|beetle|frog|soldier|museum|costume|\(\d{4}|\bc\.\s?\d{4}|1[6-9]\d\d|fireman|tattoo|sticker|clipart|illustration|drawing|png|vector|police|military|uniform|lingerie|underwear|swim|antique|historic|vintage|victorian|textile|fragment|embroider|portrait|trade card|postcard|shirtless|beer|whisk(e)?y|cigar|coca|logo|graffiti/i;
/** Source pages rejected on visual review — never re-imported. */
const BLOCKLIST_FILE = path.join(__dirname, 'image-blocklist.txt');
const BLOCKED = new Set(
  fs.existsSync(BLOCKLIST_FILE)
    ? fs.readFileSync(BLOCKLIST_FILE, 'utf8').split(/\r?\n/).map((l) => l.trim()).filter((l) => l && !l.startsWith('#'))
    : [],
);
/** Photos already attached on an earlier run (from the credits file) — never attach one twice. */
const CREDITS_FILE = path.resolve(__dirname, '../../../../docs/IMAGE_CREDITS.md');
const ALREADY_USED = new Set(fs.existsSync(CREDITS_FILE) ? fs.readFileSync(CREDITS_FILE, 'utf8').match(/https?:\/\/[^\s|]+/g) ?? [] : []);
const COLOUR_WORD: Record<string, string> = {
  'Grey Melange': 'grey', 'Off-White': 'white', 'Light Wash': 'light blue', 'Mid Wash': 'blue', 'Dark Wash': 'dark blue', Sand: 'beige', Stone: 'beige', Sky: 'light blue',
  Blush: 'pink', Sage: 'sage green', Mint: 'mint green', Rust: 'rust', Mustard: 'mustard yellow', Charcoal: 'charcoal grey', Cream: 'cream', Burgundy: 'burgundy',
};
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

// ── providers ──
async function pexels(query: string): Promise<Photo[]> {
  const r = await fetch(`https://api.pexels.com/v1/search?query=${encodeURIComponent(query)}&per_page=15&orientation=portrait`, { headers: { Authorization: PEXELS! } });
  if (r.status === 429) throw new Error('Pexels rate limit reached (200/hour). Re-run later — finished products are skipped.');
  if (!r.ok) throw new Error(`Pexels ${r.status}: ${await r.text()}`);
  const j = (await r.json()) as { photos: Array<{ id: number; url: string; photographer: string; alt: string; src: { large2x: string } }> };
  return j.photos.map((p) => ({ id: `px-${p.id}`, url: p.src.large2x, hotlink: false, credit: p.photographer, link: p.url, title: p.alt, license: 'Pexels License' }));
}
async function unsplash(query: string): Promise<Photo[]> {
  const r = await fetch(`https://api.unsplash.com/search/photos?query=${encodeURIComponent(query)}&per_page=15&orientation=portrait&content_filter=high`, { headers: { Authorization: `Client-ID ${UNSPLASH}`, 'Accept-Version': 'v1' } });
  if (r.status === 403 || r.status === 429) throw new Error('Unsplash rate limit reached (50/hour on demo keys). Re-run later — finished products are skipped.');
  if (!r.ok) throw new Error(`Unsplash ${r.status}: ${await r.text()}`);
  const j = (await r.json()) as { results: Array<{ id: string; alt_description: string | null; urls: { raw: string }; links: { html: string; download_location: string }; user: { name: string } }> };
  return j.results.map((p) => {
    void fetch(p.links.download_location, { headers: { Authorization: `Client-ID ${UNSPLASH}` } }).catch(() => undefined);
    return { id: `us-${p.id}`, url: `${p.urls.raw}&w=900&h=1200&fit=crop&crop=entropy&fm=jpg&q=80`, hotlink: true, credit: p.user.name, link: p.links.html, title: p.alt_description ?? '', license: 'Unsplash License' };
  });
}
const ovCache = new Map<string, Photo[]>();
async function openverse(query: string): Promise<Photo[]> {
  if (ovCache.has(query)) return ovCache.get(query)!;
  type R = { id: string; title: string | null; url: string; creator: string | null; foreign_landing_url: string; license: string; source: string; width: number | null; height: number | null };
  const all: R[] = [];
  for (const page of [1, 2]) {
    // Anonymous Openverse access allows 20 results per page.
    const url = `https://api.openverse.org/v1/images/?q=${encodeURIComponent(query)}&license=cc0,pdm&category=photograph&source=stocksnap,rawpixel,wikimedia&page_size=20&page=${page}&mature=false`;
    let ok = false;
    for (let attempt = 0; attempt < 3 && !ok; attempt++) {
      const r = await fetch(url, { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(30_000) }).catch(() => null);
      if (!r || r.status === 429 || r.status >= 500) {
        // rate limit or transient network/server error — back off and retry
        await sleep(20_000 * (attempt + 1));
        continue;
      }
      if (r.status === 400 || r.status === 404) { ok = true; break; } // no further pages
      if (!r.ok) throw new Error(`Openverse ${r.status}: ${(await r.text()).slice(0, 200)}`);
      const j = (await r.json()) as { results: R[]; page_count: number };
      all.push(...j.results);
      ok = true;
      await sleep(1500);
      if (j.page_count <= page) break;
    }
    if (!ok) throw new Error('Openverse rate limit reached. Re-run later — finished products are skipped.');
  }
  const photos = all
    .filter((p) => (p.width ?? 0) >= 900 && (p.height ?? 0) >= 900)
    .sort((a, b) => (a.source === 'stocksnap' ? -1 : 0) - (b.source === 'stocksnap' ? -1 : 0))
    .map((p) => ({ id: `ov-${p.id}`, url: p.url, hotlink: false, credit: p.creator ?? p.source, link: p.foreign_landing_url, title: p.title ?? '', license: p.license.toUpperCase() }));
  ovCache.set(query, photos);
  return photos;
}

/** Download → centre/attention crop to 900×1200 JPEG → store. */
async function storePhoto(url: string) {
  const res = await fetch(url, { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(60_000) });
  if (!res.ok) throw new Error(`download ${res.status}`);
  const len = Number(res.headers.get('content-length') ?? 0);
  if (len > 40 * 1024 * 1024) throw new Error('image too large');
  const input = Buffer.from(await res.arrayBuffer());
  const out = await sharp(input, { limitInputPixels: 80_000_000 }).rotate().resize(900, 1200, { fit: 'cover', position: sharp.strategy.attention }).jpeg({ quality: 82, mozjpeg: true }).toBuffer();
  return storage.putImage(out, 'products');
}

async function main() {
  console.log(`Provider: ${PROVIDER}${PROVIDER === 'Openverse' ? ' (no API key — CC0/public-domain photographs, not colour-matched)' : ''}`);
  const products = await prisma.product.findMany({
    where: { deletedAt: null, ...(REPLACE ? {} : { images: { none: {} } }) },
    include: { category: true, variants: { where: { deletedAt: null }, select: { color: true } }, images: true },
    orderBy: [{ isFeatured: 'desc' }, { soldCount: 'desc' }],
  });
  console.log(`${products.length} product(s) need photos`);
  const usedIds = new Set<string>();
  const usedUrls = new Set((await prisma.productImage.findMany({ select: { url: true } })).map((i) => i.url));
  const credits: Array<{ product: string; colour: string; credit: string; link: string; license: string }> = [];
  let stop = false;

  for (const p of products) {
    if (stop) break;
    const g = GARMENT.find(([re]) => re.test(p.name)) ?? [/./, p.category.name.toLowerCase(), /./, [p.category.name.toLowerCase()]];
    const [, term, titleRe, ovTerms] = g;
    const chosen: Array<{ photo: Photo; colour: string | null }> = [];
    try {
      if (PROVIDER === 'Openverse') {
        // Not colour-matched: attach up to 2 generic photos of the garment type, untagged (shown for every colour).
        for (const q of ovTerms) {
          for (const ph of await openverse(q)) {
            if (chosen.length >= 2) break;
            if (usedIds.has(ph.id) || BLOCKED.has(ph.link) || ALREADY_USED.has(ph.link) || !titleRe.test(ph.title) || EXCLUDE.test(ph.title)) continue;
            usedIds.add(ph.id);
            chosen.push({ photo: ph, colour: null });
          }
          if (chosen.length >= 2) break;
        }
      } else {
        const audience = p.gender === 'WOMEN' ? 'women ' : p.gender === 'MEN' && !/kurta/i.test(term) ? 'men ' : '';
        for (const colour of [...new Set(p.variants.map((v) => v.color))].slice(0, MAX_COLOURS)) {
          const search = PROVIDER === 'Pexels' ? pexels : unsplash;
          let res = await search(`${COLOUR_WORD[colour] ?? colour.toLowerCase()} ${audience}${term}`);
          await sleep(400);
          if (!res.some((r) => !usedIds.has(r.id))) res = await search(`${audience}${term}`);
          const ph = res.find((r) => !usedIds.has(r.id));
          if (!ph) continue;
          usedIds.add(ph.id);
          chosen.push({ photo: ph, colour });
        }
      }
    } catch (e) {
      console.error(`\n${(e as Error).message}`);
      stop = true;
    }
    if (!chosen.length) {
      console.log(`  – ${p.name}: no suitable photo found`);
      continue;
    }

    const toCreate: Array<{ url: string; storageKey: string | null; colour: string | null; photo: Photo }> = [];
    for (const { photo, colour } of chosen) {
      try {
        if (photo.hotlink) toCreate.push({ url: photo.url, storageKey: null, colour, photo });
        else {
          const stored = await storePhoto(photo.url);
          toCreate.push({ url: stored.url, storageKey: stored.key, colour, photo });
        }
      } catch (e) {
        console.log(`    skipped one photo (${(e as Error).message})`);
      }
    }
    if (!toCreate.length) continue;
    if (REPLACE) {
      for (const img of p.images) {
        const shared = await prisma.productImage.count({ where: { url: img.url, NOT: { id: img.id } } });
        if (!shared) await storage.remove(img.storageKey);
      }
      await prisma.productImage.deleteMany({ where: { productId: p.id } });
    }
    let order = 0;
    for (const c of toCreate) {
      if (usedUrls.has(c.url)) continue;
      usedUrls.add(c.url);
      await prisma.productImage.create({ data: { productId: p.id, url: c.url, storageKey: c.storageKey, alt: c.colour ? `${p.name} — ${c.colour}` : p.name, color: c.colour, sortOrder: order++ } });
      credits.push({ product: p.name, colour: c.colour ?? 'all', credit: c.photo.credit, link: c.photo.link, license: c.photo.license });
    }
    console.log(`  ✔ ${p.name}: ${order} photo(s)`);
  }

  // Category & collection tiles use a product photo
  const cats = await prisma.category.findMany({ include: { products: { where: { status: 'ACTIVE', deletedAt: null, images: { some: {} } }, orderBy: { soldCount: 'desc' }, take: 1, include: { images: { orderBy: { sortOrder: 'asc' }, take: 1 } } } } });
  for (const c of cats) if (c.products[0]?.images[0] && (!c.imageUrl || REPLACE)) await prisma.category.update({ where: { id: c.id }, data: { imageUrl: c.products[0].images[0].url } });
  const cols = await prisma.collection.findMany({ include: { products: { where: { images: { some: {} } }, take: 1, include: { images: { take: 1, orderBy: { sortOrder: 'asc' } } } } } });
  for (const c of cols) if (c.products[0]?.images[0] && (!c.imageUrl || REPLACE)) await prisma.collection.update({ where: { id: c.id }, data: { imageUrl: c.products[0].images[0].url } });

  if (credits.length) {
    const file = CREDITS_FILE;
    const header = fs.existsSync(file) ? '' : '# Product photo credits\n\nPhotos are free for commercial use under the licence listed (CC0 / Public Domain Mark / Pexels / Unsplash). Attribution is not legally required for these licences but is recorded here. Replace them with your own product photography before launch.\n\n| Product | Colour | Creator | Licence | Source |\n|---|---|---|---|---|\n';
    fs.appendFileSync(file, header + credits.map((c) => `| ${c.product} | ${c.colour} | ${c.credit.replace(/\|/g, '/')} | ${c.license} | ${c.link} |`).join('\n') + '\n');
  }
  console.log(`\nDone — ${credits.length} photos attached. Credits: docs/IMAGE_CREDITS.md. Restart the API (or wait ~2 min) to refresh the storefront cache.`);
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
