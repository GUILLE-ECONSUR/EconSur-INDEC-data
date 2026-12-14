/** @type {import('next').NextConfig} */
const nextConfig = {
  poweredByHeader: false,
  // El binario X-13 no se detecta solo: hay que incluirlo en la función que lo usa.
  outputFileTracingIncludes: { '/api/x13': ['./bin/x13ashtml'] },
  async headers() {
    return [{ source: '/:path*', headers: [
      { key: 'X-Content-Type-Options', value: 'nosniff' },
      { key: 'X-Frame-Options', value: 'DENY' },
      { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' }
    ] }];
  }
};
module.exports = nextConfig;
