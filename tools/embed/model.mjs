/*
 * Runs the embedding model on this machine's CPU (transformers.js). Loaded only
 * by scripts/build-course-vectors.ts. It lives in its own package so that the
 * app's install, CI and deployment never carry the model runtime.
 *
 *   npm ci --prefix tools/embed
 *
 * The first run downloads the model files (about 130 MB) from huggingface.co
 * into tools/embed/.cache. Nothing is sent anywhere.
 */
import { fileURLToPath } from "node:url"
import { env, pipeline } from "@huggingface/transformers"

env.cacheDir = fileURLToPath(new URL("./.cache/", import.meta.url))

/** Returns texts -> L2-normalized vectors. BGE models use the [CLS] token. */
export async function loadModel({ repo, revision, dtype }) {
  const extract = await pipeline("feature-extraction", repo, { revision, dtype })
  return async (texts) => (await extract(texts, { pooling: "cls", normalize: true })).tolist()
}
