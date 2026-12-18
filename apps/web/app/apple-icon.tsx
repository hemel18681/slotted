import { ImageResponse } from 'next/og';

// The home-screen icon: the same berry tile and marigold slot as the favicon, with room around it.
export const size = { width: 180, height: 180 };
export const contentType = 'image/png';

export default function AppleIcon() {
  return new ImageResponse(
    (
      <div style={{ width: '100%', height: '100%', display: 'flex', alignItems: 'flex-end', justifyContent: 'center', paddingBottom: 42, background: '#7A2E55' }}>
        <div style={{ width: 100, height: 26, borderRadius: 13, background: '#F2B84B' }} />
      </div>
    ),
    size,
  );
}
