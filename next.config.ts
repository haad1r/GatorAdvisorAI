import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Dev-only "N" button; bottom-left covered the sidebar's account button.
  devIndicators: { position: "bottom-right" },
  // pdfjs loads its worker file at run time, so it must stay an ordinary Node package.
  serverExternalPackages: ["pdfjs-dist"],
  // Files read at run time that deployment tracing can't see: the engines' catalog data and the PDF worker.
  outputFileTracingIncludes: {
    "/api/**": ["./data/{catalog,programs,soc,exam_credit}/*.csv"],
    "/api/import/parse": ["./node_modules/pdfjs-dist/legacy/build/*.mjs"],
  },
};

export default nextConfig;
