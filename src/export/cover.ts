import type { CoverImage } from "./manuscript";

/* ======================================================================
   EPUB COVER — which image file a cover is, and when to warn about it.
   ====================================================================== */

/** Over this size the book gets heavy on e-readers and is refused by some stores. */
export const COVER_WARN_BYTES = 3 * 1024 * 1024;

/** The image type from the file's first bytes (not its name), or null when it is neither JPEG nor PNG. */
export function coverType(data: Uint8Array): CoverImage["type"] | null {
  if (data.length > 3 && data[0] === 0xff && data[1] === 0xd8 && data[2] === 0xff) return "image/jpeg";
  if (data.length > 8 && data[0] === 0x89 && data[1] === 0x50 && data[2] === 0x4e && data[3] === 0x47) return "image/png";
  return null;
}

/** "[[covers/book.jpg]]", "![[book.jpg|300]]" or a plain path → the path or file name. */
export function coverLink(value: unknown): string {
  if (typeof value !== "string") return "";
  const m = /^!?\[\[([^\]|#]+)/.exec(value.trim());
  return (m ? m[1] : value).trim();
}

export function coverWarning(bytes: number): string {
  return bytes > COVER_WARN_BYTES ? `The cover is ${(bytes / 1048576).toFixed(1)} MB. Over 3 MB some e-readers and stores struggle with it; a smaller JPEG is safer.` : "";
}
