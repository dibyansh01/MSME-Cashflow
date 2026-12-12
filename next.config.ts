import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  experimental: {
    // Import uploads (P3-T4) are sent through a server action; files are capped at 5 MB by
    // lib/services/importService.ts, plus room for the form fields.
    serverActions: { bodySizeLimit: "6mb" },
  },
};

export default nextConfig;
