import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import { businessBrand } from '@/lib/business-server';

// Customers see the business's name in the tab, not the product's.
export async function generateMetadata(): Promise<Metadata> {
  const { name } = await businessBrand();
  return { title: { absolute: `Your booking | ${name}` } };
}

export default function Layout({ children }: { children: ReactNode }) {
  return children;
}
