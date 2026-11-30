/**
 * Deployment flavour. The GitHub Pages build is a static export (no server routes):
 *   - NEXT_PUBLIC_BASE_PATH is the repository sub-path (e.g. "/equity-tracker")
 *   - NEXT_PUBLIC_STATIC_SITE=1 switches API-backed features to bundled data / labelled demo fallbacks
 */
export const BASE_PATH = process.env.NEXT_PUBLIC_BASE_PATH ?? "";
export const STATIC_SITE = process.env.NEXT_PUBLIC_STATIC_SITE === "1";

/** Prefix a public-folder path (fetch / <a href>) with the base path. next/link and router handle it automatically. */
export const asset = (path: string) => `${BASE_PATH}${path}`;
