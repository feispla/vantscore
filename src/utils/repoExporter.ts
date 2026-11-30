import fs from 'fs';
import path from 'path';
import type { ZipBinaryEntry } from './zipBuilder';

const BLOCKED_DIRS = new Set([
  '.git',
  'node_modules',
  'dist',
  'build',
  'coverage',
  '.aistudio',
  '.playwright-cli',
  '.vscode',
  '.idea',
]);

const MAX_EXPORT_FILE_BYTES = 2 * 1024 * 1024; // 2 MB per file safety cap
const MAX_TOTAL_EXPORT_FILES = 250;

export function isSafeRepoExportPath(relativePosixPath: string): boolean {
  if (!relativePosixPath || relativePosixPath.startsWith('/') || relativePosixPath.includes('\\')) {
    return false;
  }

  const segments = relativePosixPath.split('/');
  if (segments.some((seg) => seg === '' || seg === '.' || seg === '..')) {
    return false;
  }

  if (segments.some((seg) => BLOCKED_DIRS.has(seg))) {
    return false;
  }

  const basename = segments[segments.length - 1];
  if (basename === '.DS_Store' || basename.endsWith('.log')) {
    return false;
  }

  // Strictly block any .env file except .env.example so private keys never leak
  if (basename.startsWith('.env') && basename !== '.env.example') {
    return false;
  }

  // Exclude unreferenced uploaded chat screenshots
  if (/^public\/assets\/aistudio\/image_[^/]+\.png$/i.test(relativePosixPath)) {
    return false;
  }

  return true;
}

export function collectFullRepoZipEntries(rootDir: string): ZipBinaryEntry[] {
  const resolvedRoot = path.resolve(rootDir);
  const entries: ZipBinaryEntry[] = [];

  function walk(currentDir: string, relativePrefix: string) {
    if (entries.length >= MAX_TOTAL_EXPORT_FILES) return;
    const dirEntries = fs.readdirSync(currentDir, { withFileTypes: true });
    dirEntries.sort((a, b) => a.name.localeCompare(b.name));

    for (const dirent of dirEntries) {
      if (entries.length >= MAX_TOTAL_EXPORT_FILES) break;
      if (dirent.isSymbolicLink()) continue;

      const relPosix = relativePrefix ? `${relativePrefix}/${dirent.name}` : dirent.name;
      if (dirent.isDirectory()) {
        if (BLOCKED_DIRS.has(dirent.name)) continue;
        walk(path.join(currentDir, dirent.name), relPosix);
        continue;
      }

      if (!dirent.isFile()) continue;
      if (!isSafeRepoExportPath(relPosix)) continue;

      const fullPath = path.join(currentDir, dirent.name);
      if (!fullPath.startsWith(`${resolvedRoot}${path.sep}`)) continue;

      const stat = fs.statSync(fullPath);
      if (stat.size > MAX_EXPORT_FILE_BYTES) continue;

      const bytes = fs.readFileSync(fullPath);
      entries.push({
        path: relPosix,
        content: new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength),
      });
    }
  }

  walk(resolvedRoot, '');
  return entries;
}
