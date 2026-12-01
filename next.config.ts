import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // The signed-in e2e server builds into its own folder, so its live-API build never mixes with the mocked one.
  distDir: process.env.NEXT_DIST_DIR || ".next",
  // Dev-only "N" button; bottom-left covered the sidebar's account button.
  devIndicators: { position: "bottom-right" },
  // pdfjs loads its worker file at run time, so it must stay an ordinary Node package.
  serverExternalPackages: ["pdfjs-dist"],
  // Files read at run time that deployment tracing can't see: the engines' catalog data and the PDF worker.
  outputFileTracingIncludes: {
    // Plus the course vectors (read only when semantic interest matching is on).
    "/api/**": ["./data/{catalog,programs,soc,exam_credit}/*.csv", "./data/recommendations/course-vectors-v2.json", "./data/recommendations/models/*.json"],
    // The advisor's retrieval: the quoted passages and their vectors.
    "/api/conversations/**": ["./data/policies/passages.csv", "./data/advisor/policy-vectors-v1.json"],
    "/api/import/parse": ["./node_modules/pdfjs-dist/legacy/build/*.mjs"],
  },
};

export default nextConfig;
