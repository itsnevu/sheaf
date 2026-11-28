/** @type {import('next').NextConfig} */
// NEXT_DIST_DIR lets preview builds use their own folder so they never clash with `next dev`.
export default { reactStrictMode: true, poweredByHeader: false, distDir: process.env.NEXT_DIST_DIR || ".next" };
