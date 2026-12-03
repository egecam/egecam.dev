/** @type {import('next').NextConfig} */
const nextConfig = {
  // The writing desk (/masa) sends a text and its new plates in one action.
  // Plates are resized in the browser first; Vercel caps a request at 4.5 MB.
  experimental: {
    serverActions: { bodySizeLimit: "4mb" },
  },
  images: {
    // Book covers from Goodreads (lib/goodreads.ts), film posters from
    // Letterboxd (lib/letterboxd.ts).
    remotePatterns: [
      { protocol: "https", hostname: "i.gr-assets.com" },
      { protocol: "https", hostname: "a.ltrbxd.com" },
    ],
  },
};

export default nextConfig;
