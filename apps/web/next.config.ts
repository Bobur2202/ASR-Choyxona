import type { NextConfig } from "next";
import createNextIntlPlugin from "next-intl/plugin";

const withNextIntl = createNextIntlPlugin("./src/i18n/request.ts");

const nextConfig: NextConfig = {
  output: "standalone",
  transpilePackages: ["@asr/shared", "@asr/ui"],
  reactStrictMode: true,
  images: {
    formats: ["image/avif", "image/webp"],
    remotePatterns: [
      { protocol: "http", hostname: "localhost" },
      { protocol: "http", hostname: "127.0.0.1" },
      { protocol: "https", hostname: "**" },
    ],
  },
  async redirects() {
    return [
      { source: "/asosiy", destination: "/uz", permanent: true },
      { source: "/menu", destination: "/uz/menyu", permanent: true },
      {
        source: "/xonalar-va-banket-zal",
        destination: "/uz/joylar",
        permanent: true,
      },
      { source: "/avtoturargoxlar", destination: "/uz/parkovka", permanent: true },
      // Legacy prefixes if linked with locale
      { source: "/:locale/asosiy", destination: "/:locale", permanent: true },
      { source: "/:locale/menu", destination: "/:locale/menyu", permanent: true },
      {
        source: "/:locale/xonalar-va-banket-zal",
        destination: "/:locale/joylar",
        permanent: true,
      },
      {
        source: "/:locale/avtoturargoxlar",
        destination: "/:locale/parkovka",
        permanent: true,
      },
    ];
  },
  async rewrites() {
    const apiTarget = (
      process.env.INTERNAL_API_URL ||
      process.env.NEXT_PUBLIC_API_URL ||
      "http://localhost:8000"
    ).replace(/\/+$/, "");
    const mediaTarget = (
      process.env.S3_ENDPOINT_URL || "http://localhost:9000"
    ).replace(/\/+$/, "");
    return [
      {
        source: "/api/v1/:path*",
        destination: `${apiTarget}/api/v1/:path*`,
      },
      {
        source: "/asr-media/:path*",
        destination: `${mediaTarget}/asr-media/:path*`,
      },
    ];
  },
};

export default withNextIntl(nextConfig);
