import type { NextConfig } from 'next';
import { PRIVATE_PATHS } from './lib/seo';

// The browser only ever talks to this app. Requests to /api/* are passed to the API,
// so the session cookie is first-party and no CORS setup is needed.
const apiOrigin = (process.env.API_ORIGIN ?? 'http://localhost:3001').replace(/\/$/, '');

const nextConfig: NextConfig = {
  // A self-contained server for Docker; Vercel ignores this and deploys as usual.
  output: 'standalone',
  poweredByHeader: false,
  reactStrictMode: true,
  // The dev badge sat over the phone booking bar and Sign out; errors still show in the overlay.
  devIndicators: false,
  // Keep `next dev` from writing an AGENTS.md file into the project.
  agentRules: false,
  experimental: { agentUpgrade: false },
  async rewrites() {
    return [{ source: '/api/:path*', destination: `${apiOrigin}/api/:path*` }];
  },
  async headers() {
    return [
      {
        source: '/:path*',
        headers: [
          { key: 'X-Frame-Options', value: 'DENY' },
          { key: 'X-Content-Type-Options', value: 'nosniff' },
          { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
        ],
      },
      // Sign-in, password, dashboard and personal booking links stay out of search. Client pages
      // can't set metadata, so the header does it.
      ...PRIVATE_PATHS.map((source) => ({ source, headers: [{ key: 'X-Robots-Tag', value: 'noindex, follow' }] })),
    ];
  },
};

export default nextConfig;
