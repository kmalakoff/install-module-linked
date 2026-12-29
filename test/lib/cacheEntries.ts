import fs from 'fs';
import path from 'path';

// Entries live in the cache's 'v2' folder (src/lib/cache.ts ENTRIES_DIR); `folder` is relative to it, for scoped names.
export default function cacheEntries(cachePath: string, folder = ''): string[] {
  return fs.readdirSync(path.join(cachePath, 'v2', folder)).filter((entry) => !/\.lock$/.test(entry));
}
