import { ShopView } from '@/components/store/shop-view';

export const metadata = { title: 'Best sellers' };

export default function BestSellers() {
  return <ShopView title="Best sellers" subtitle="What everyone keeps coming back for." preset={{ sort: 'popular' }} />;
}
