import Link from 'next/link';
import { LogoMark } from '@/components/brand/logo';
import { serverApi } from '@/lib/server-api';

export const metadata = { title: 'Categories' };
export const revalidate = 300;

type Cat = { id: string; name: string; slug: string; description: string | null; imageUrl: string | null; parentId: string | null; _count: { products: number } };

export default async function Categories() {
  const cats = (await serverApi<Cat[]>('/store/categories', 300)) ?? [];
  const top = cats.filter((c) => !c.parentId);
  return (
    <div className="container py-10">
      <h1 className="text-3xl font-light tracking-tight">Categories</h1>
      <div className="mt-8 grid grid-cols-2 gap-4 md:grid-cols-3 lg:grid-cols-4">
        {top.map((c) => (
          <Link key={c.id} href={`/categories/${c.slug}`} className="group">
            <div className="aspect-[4/5] overflow-hidden rounded-xl bg-muted">
              {c.imageUrl ? <img src={c.imageUrl} alt="" className="h-full w-full object-cover transition-transform duration-500 group-hover:scale-[1.03]" /> : <div className="grid h-full place-items-center bg-gradient-to-b from-subtle to-muted"><LogoMark className="h-10 w-10 opacity-50" /></div>}
            </div>
            <div className="mt-3 flex items-baseline justify-between">
              <span className="text-[15px]">{c.name}</span>
              <span className="text-xs text-muted-foreground">{c._count.products} items</span>
            </div>
            {cats.filter((s) => s.parentId === c.id).length > 0 && <div className="mt-1 text-xs text-muted-foreground">{cats.filter((s) => s.parentId === c.id).map((s) => s.name).join(' · ')}</div>}
          </Link>
        ))}
      </div>
      {top.length === 0 && <p className="mt-10 text-sm text-muted-foreground">No categories yet.</p>}
    </div>
  );
}
