import type { NextConfig } from "next";
import { buildCsp } from "./lib/csp";

const nextConfig: NextConfig = {
  serverExternalPackages: ["cheerio"],
  poweredByHeader: false,
  // Le Tri rapide n'existe plus (11 décembre 2026) : un ancien favori, le raccourci de l'appli installée ou un lien d'e-mail arrive dans Recommandées.
  async redirects() {
    return [{ source: "/recommandees/tri", destination: "/recommandees", permanent: false }];
  },
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          { key: "Content-Security-Policy", value: buildCsp({ supabaseUrl: process.env.NEXT_PUBLIC_SUPABASE_URL, dev: process.env.NODE_ENV !== "production" }) },
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "X-Frame-Options", value: "DENY" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(), payment=()" },
        ],
      },
    ];
  },
};

export default nextConfig;
