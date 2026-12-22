/** Escapes LIKE wildcards so a search for "50%" or "_" is literal (PostgreSQL default escape: backslash). */
export const escapeLike = (s: string) => s.replace(/[\\%_]/g, (c) => `\\${c}`);
