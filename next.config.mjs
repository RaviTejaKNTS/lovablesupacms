/** @type {import('next').NextConfig} */
const nextConfig = {
  ...(process.env.NEXT_E2E ? { distDir: '.next-e2e' } : {}),
  async rewrites() {
    const apiOrigin = process.env.API_ORIGIN || 'http://localhost:8787';
    return [
      {
        source: '/api/:path*',
        destination: `${apiOrigin}/api/:path*`,
      },
    ];
  },
};

export default nextConfig;
