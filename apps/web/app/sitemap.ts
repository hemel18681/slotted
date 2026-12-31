import type { MetadataRoute } from 'next';
import { SITE_URL } from '@/lib/seo';

// The booking page is the one public page; everything else is the owner's or a customer's own.
export default function sitemap(): MetadataRoute.Sitemap {
  return [{ url: SITE_URL, changeFrequency: 'weekly', priority: 1 }];
}
