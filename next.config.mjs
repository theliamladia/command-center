/** @type {import('next').NextConfig} */
export default {
  reactStrictMode: true,
  poweredByHeader: false,
  async rewrites() {
    return [
      { source: '/.well-known/oauth-authorization-server', destination: '/api/oauth/meta/as' },
      { source: '/.well-known/oauth-authorization-server/:path*', destination: '/api/oauth/meta/as' },
      { source: '/.well-known/openid-configuration', destination: '/api/oauth/meta/as' },
      { source: '/.well-known/oauth-protected-resource', destination: '/api/oauth/meta/resource' },
      { source: '/.well-known/oauth-protected-resource/:path*', destination: '/api/oauth/meta/resource' },
    ];
  },
};
