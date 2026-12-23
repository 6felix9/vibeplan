/** @type {import('next').NextConfig} */
const nextConfig = {
  images: {
    // Deal photos never change at the same URL, so keep the resized copies for 31 days.
    // This also limits downloads from Neon, whose free plan has a monthly transfer limit.
    minimumCacheTTL: 2678400,
    remotePatterns: [
      {
        protocol: 'https',
        hostname: '**',
      },
    ],
  },
}

module.exports = nextConfig

