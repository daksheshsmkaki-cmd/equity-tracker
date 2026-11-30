import type { NextConfig } from "next";

/**
 * Two build flavours:
 *  - default: full app with server routes (Claude proxy, live SEC, cron, workbook recalc) — Vercel / Node / Docker
 *  - STATIC_EXPORT=1: static site for GitHub Pages (see .github/workflows/pages.yml); server routes are excluded
 */
const staticExport = process.env.STATIC_EXPORT === "1";
const basePath = process.env.NEXT_PUBLIC_BASE_PATH || undefined;

const securityHeaders = [
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
];

const nextConfig: NextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,
  ...(staticExport
    ? { output: "export", basePath, trailingSlash: true, images: { unoptimized: true } }
    : {
        outputFileTracingIncludes: { "/api/**": ["./fixtures/**/*", "./public/sample-models/**/*"] },
        async headers() {
          return [{ source: "/(.*)", headers: securityHeaders }];
        },
      }),
};

export default nextConfig;
