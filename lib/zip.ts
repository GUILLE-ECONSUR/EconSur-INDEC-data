// ZIP sin compresión (los PNG ya vienen comprimidos). Evita sumar una dependencia.
import { crc32 } from './png';

export function zip(files: { name: string; data: Uint8Array }[], date = new Date()) {
  const encoder = new TextEncoder();
  const time = (date.getHours() << 11) | (date.getMinutes() << 5) | (date.getSeconds() >> 1);
  const day = ((date.getFullYear() - 1980) << 9) | ((date.getMonth() + 1) << 5) | date.getDate();
  const parts: Uint8Array[] = [];
  const central: Uint8Array[] = [];
  let offset = 0;
  const record = (size: number, fill: (v: DataView) => void) => {
    const bytes = new Uint8Array(size);
    fill(new DataView(bytes.buffer));
    return bytes;
  };
  for (const file of files) {
    const name = encoder.encode(file.name);
    const crc = crc32(file.data);
    // Campos comunes de la cabecera local y de la central, a partir de `at`.
    const common = (v: DataView, at: number) => {
      v.setUint16(at, 20, true); v.setUint16(at + 2, 0x0800, true); v.setUint16(at + 6, time, true); v.setUint16(at + 8, day, true);
      v.setUint32(at + 10, crc, true); v.setUint32(at + 14, file.data.length, true); v.setUint32(at + 18, file.data.length, true);
      v.setUint16(at + 22, name.length, true);
    };
    const local = record(30, v => { v.setUint32(0, 0x04034b50, true); common(v, 4); });
    central.push(record(46, v => { v.setUint32(0, 0x02014b50, true); v.setUint16(4, 20, true); common(v, 6); v.setUint32(42, offset, true); }), name);
    parts.push(local, name, file.data);
    offset += 30 + name.length + file.data.length;
  }
  const size = central.reduce((n, c) => n + c.length, 0);
  const end = record(22, v => { v.setUint32(0, 0x06054b50, true); v.setUint16(8, files.length, true); v.setUint16(10, files.length, true); v.setUint32(12, size, true); v.setUint32(16, offset, true); });
  const out = new Uint8Array(offset + size + 22);
  let at = 0;
  for (const part of [...parts, ...central, end]) { out.set(part, at); at += part.length; }
  return out;
}
