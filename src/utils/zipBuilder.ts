export interface ZipFileEntry {
  path: string;
  content: string;
}

export interface ZipBinaryEntry {
  path: string;
  content: string | Uint8Array;
}

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) {
      c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[i] = c >>> 0;
  }
  return table;
})();

export function computeCrc32(bytes: Uint8Array): number {
  let crc = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) {
    crc = CRC_TABLE[(crc ^ bytes[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function writeUint16(view: DataView, offset: number, value: number) {
  view.setUint16(offset, value & 0xffff, true);
}

function writeUint32(view: DataView, offset: number, value: number) {
  view.setUint32(offset, value >>> 0, true);
}

/**
 * Pure, dependency-free PKZIP (STORE method 0) archive builder for UTF-8 text and binary files.
 * Produces a standard .zip binary readable by macOS, Windows, Linux, Unity, and unzip tools.
 */
export function buildZipBytes(files: readonly ZipBinaryEntry[]): Uint8Array {
  const encoder = new TextEncoder();
  const localParts: Uint8Array[] = [];
  const centralParts: Uint8Array[] = [];
  let offset = 0;

  for (const file of files) {
    const cleanPath = file.path.replace(/^\/+/, '');
    const nameBytes = encoder.encode(cleanPath);
    const dataBytes =
      typeof file.content === 'string' ? encoder.encode(file.content) : file.content;
    const crc = computeCrc32(dataBytes);

    // Local file header (30 bytes + filename + data)
    const localHeader = new Uint8Array(30 + nameBytes.length);
    const lv = new DataView(localHeader.buffer);
    writeUint32(lv, 0, 0x04034b50); // Local file header signature
    writeUint16(lv, 4, 20); // Version needed to extract (2.0)
    writeUint16(lv, 6, 0x0800); // UTF-8 filename flag
    writeUint16(lv, 8, 0); // Compression method: 0 (STORE)
    writeUint16(lv, 10, 0); // Mod time
    writeUint16(lv, 12, 0); // Mod date
    writeUint32(lv, 14, crc);
    writeUint32(lv, 18, dataBytes.length);
    writeUint32(lv, 22, dataBytes.length);
    writeUint16(lv, 26, nameBytes.length);
    writeUint16(lv, 28, 0); // Extra field length
    localHeader.set(nameBytes, 30);

    localParts.push(localHeader, dataBytes);

    // Central directory header (46 bytes + filename)
    const centralHeader = new Uint8Array(46 + nameBytes.length);
    const cv = new DataView(centralHeader.buffer);
    writeUint32(cv, 0, 0x02014b50); // Central directory signature
    writeUint16(cv, 4, 20); // Version made by
    writeUint16(cv, 6, 20); // Version needed
    writeUint16(cv, 8, 0x0800); // UTF-8 flag
    writeUint16(cv, 10, 0); // Compression: STORE
    writeUint16(cv, 12, 0); // Mod time
    writeUint16(cv, 14, 0); // Mod date
    writeUint32(cv, 16, crc);
    writeUint32(cv, 20, dataBytes.length);
    writeUint32(cv, 24, dataBytes.length);
    writeUint16(cv, 28, nameBytes.length);
    writeUint16(cv, 30, 0); // Extra length
    writeUint16(cv, 32, 0); // Comment length
    writeUint16(cv, 34, 0); // Disk number start
    writeUint16(cv, 36, 0); // Internal attrs
    writeUint32(cv, 38, 0); // External attrs
    writeUint32(cv, 42, offset); // Relative offset of local header
    centralHeader.set(nameBytes, 46);

    centralParts.push(centralHeader);
    offset += localHeader.length + dataBytes.length;
  }

  const centralDirOffset = offset;
  let centralDirSize = 0;
  for (const part of centralParts) {
    centralDirSize += part.length;
  }

  // End of central directory record (22 bytes)
  const eocd = new Uint8Array(22);
  const ev = new DataView(eocd.buffer);
  writeUint32(ev, 0, 0x06054b50); // EOCD signature
  writeUint16(ev, 4, 0); // Disk number
  writeUint16(ev, 6, 0); // Start disk
  writeUint16(ev, 8, files.length); // Entries on disk
  writeUint16(ev, 10, files.length); // Total entries
  writeUint32(ev, 12, centralDirSize);
  writeUint32(ev, 16, centralDirOffset);
  writeUint16(ev, 20, 0); // Comment length

  const totalSize = centralDirOffset + centralDirSize + eocd.length;
  const output = new Uint8Array(totalSize);
  let cursor = 0;

  for (const part of localParts) {
    output.set(part, cursor);
    cursor += part.length;
  }
  for (const part of centralParts) {
    output.set(part, cursor);
    cursor += part.length;
  }
  output.set(eocd, cursor);

  return output;
}

export function triggerZipDownload(files: ZipFileEntry[], zipFilename: string) {
  const bytes = buildZipBytes(files);
  const buffer = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
  const blob = new Blob([buffer], { type: 'application/zip' });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = zipFilename;
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  URL.revokeObjectURL(url);
}
