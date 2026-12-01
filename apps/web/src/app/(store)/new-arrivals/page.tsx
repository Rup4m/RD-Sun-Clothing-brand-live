import { ShopView } from '@/components/store/shop-view';

export const metadata = { title: 'New arrivals' };

export default function NewArrivals() {
  return <ShopView title="New arrivals" subtitle="The latest pieces, just in." preset={{ sort: 'new' }} />;
}
