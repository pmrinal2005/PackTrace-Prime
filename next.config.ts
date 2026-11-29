import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
  distDir: '.next',
  reactStrictMode: true,
  allowedDevOrigins: ['*'],
};

export default nextConfig;
