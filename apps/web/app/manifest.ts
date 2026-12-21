import type { MetadataRoute } from 'next';
import { businessBrand } from '@/lib/business-server';

/** Lets customers and the team add the booking page to a phone's home screen. */
export default async function manifest(): Promise<MetadataRoute.Manifest> {
  const { name } = await businessBrand();
  return {
    name: `Book a visit at ${name}`,
    short_name: name.length > 12 ? 'Book' : name,
    start_url: '/',
    display: 'standalone',
    background_color: '#F1F2EE',
    theme_color: '#20262A',
    icons: [
      { src: '/icon.svg', type: 'image/svg+xml', sizes: 'any' },
      { src: '/apple-icon', type: 'image/png', sizes: '180x180' },
    ],
  };
}
