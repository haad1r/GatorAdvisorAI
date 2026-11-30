/*
 * The upload limit, shared by the import page and the server. Vercel refuses a
 * request body over 4.5 MB before the app sees it, so the file stays under that
 * with room for the form's own bytes.
 */
export const MAX_BYTES = 4 * 1024 * 1024
export const TOO_BIG = "That file is too big. The limit is 4 MB."
