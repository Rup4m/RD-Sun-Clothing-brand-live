import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { ProductView, type ProductDetail } from '@/components/store/product-view';
import { serverApi } from '@/lib/server-api';

export const revalidate = 30;

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const { slug } = await params;
  const p = await serverApi<ProductDetail>(`/store/products/${slug}`, 30);
  if (!p) return { title: 'Product' };
  return { title: p.name, description: p.description.slice(0, 160), openGraph: { title: p.name, images: p.images[0] ? [p.images[0].url] : [] } };
}

export default async function ProductPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const p = await serverApi<ProductDetail>(`/store/products/${slug}`, 30);
  if (!p) notFound();
  const jsonLd = {
    '@context': 'https://schema.org',
    '@type': 'Product',
    name: p.name,
    description: p.description,
    image: p.images.map((i) => i.url),
    brand: { '@type': 'Brand', name: p.brand },
    offers: p.variants.map((v) => ({ '@type': 'Offer', sku: v.sku, priceCurrency: 'BDT', price: Number(v.price), availability: v.stock === 'out' ? 'https://schema.org/OutOfStock' : 'https://schema.org/InStock' })),
    ...(p.ratingCount ? { aggregateRating: { '@type': 'AggregateRating', ratingValue: p.rating, reviewCount: p.ratingCount } } : {}),
  };
  return (
    <>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd).replace(/</g, '\\u003c') }} />
      <ProductView p={p} />
    </>
  );
}
