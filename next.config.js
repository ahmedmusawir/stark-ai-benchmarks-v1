/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  // Keep local development from rewriting historical repository instructions.
  agentRules: false,
  images: {
    remotePatterns: [
      {
        protocol: "https",
        hostname: "res.cloudinary.com",
      },
    ],
  },
  async headers() {
    return [
      {
        source: "/(.*)",
        headers: [
          {
            key: "Cache-Control",
            value:
              "no-store, no-cache, must-revalidate, proxy-revalidate, max-age=0",
          },
          {
            key: "Pragma",
            value: "no-cache",
          },
          {
            key: "Expires",
            value: "0",
          },
        ],
      },
    ];
  },
};

const { labMode } = require('./config/stark-lab');
const { PHASE_DEVELOPMENT_SERVER } = require('next/constants');

module.exports = phase => {
  if (!labMode()) return nextConfig;
  if (phase !== PHASE_DEVELOPMENT_SERVER) throw new Error('LAB MODE requires next dev.');
  return { ...nextConfig, devIndicators: false };
};
