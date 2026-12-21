import { ImageResponse } from 'next/og';
import { businessBrand } from '@/lib/business-server';

// The picture shown when someone shares the booking link in a chat or on social media.
export const size = { width: 1200, height: 630 };
export const contentType = 'image/png';
export const alt = 'Book a visit';

export default async function OpenGraphImage() {
  const { name, tagline } = await businessBrand();
  return new ImageResponse(
    (
      <div style={{ width: '100%', height: '100%', display: 'flex', flexDirection: 'column', justifyContent: 'space-between', padding: 80, background: '#F1F2EE', color: '#20262A' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 24 }}>
          <div style={{ width: 88, height: 88, borderRadius: 22, background: '#7A2E55', display: 'flex', alignItems: 'flex-end', justifyContent: 'center', paddingBottom: 20 }}>
            <div style={{ width: 50, height: 14, borderRadius: 7, background: '#F2B84B' }} />
          </div>
          <div style={{ fontSize: 44, fontWeight: 700 }}>{name}</div>
        </div>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
          <div style={{ fontSize: 96, fontWeight: 700, lineHeight: 1 }}>Book a visit</div>
          <div style={{ fontSize: 36, color: '#4A5256' }}>{tagline ?? 'Pick a service, a person and a time.'}</div>
        </div>
        <div style={{ width: 360, height: 26, borderRadius: 13, background: '#F2B84B' }} />
      </div>
    ),
    size,
  );
}
