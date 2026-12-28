/** Name ids: 1 family, 2 style, 4 full name, 6 PostScript name, 13 license. */
const names = (family: string, license: string): [number, string][] => [
  [1, family], [2, 'Regular'], [4, family], [6, family.replaceAll(' ', '')], [13, license],
];

/** A copy of a TrueType font whose name table says only this. Checksums are left for the subsetter, which redoes them. */
export function renameFont(font: Buffer, family: string, license: string): Buffer {
  const out = Buffer.from(font);
  const entries = Array.from({ length: out.readUInt16BE(4) }, (_, i) => 12 + 16 * i);
  const entry = entries.find((at) => out.toString('latin1', at, at + 4) === 'name');
  if (entry === undefined) throw new Error('No name table');
  const records = names(family, license).map(([id, text]) => ({ id, text: Buffer.from(text, 'utf16le').swap16() }));
  const header = Buffer.alloc(6 + 12 * records.length);
  header.writeUInt16BE(records.length, 2);
  header.writeUInt16BE(header.length, 4);
  let offset = 0;
  records.forEach(({ id, text }, i) => {
    // Windows, Unicode, US English.
    [3, 1, 0x409, id, text.length, offset].forEach((v, j) => header.writeUInt16BE(v, 6 + 12 * i + 2 * j));
    offset += text.length;
  });
  const table = Buffer.concat([header, ...records.map((r) => r.text)]);
  const [start, room] = [out.readUInt32BE(entry + 8), out.readUInt32BE(entry + 12)];
  if (table.length > room) throw new Error('The new names do not fit');
  out.fill(0, start, start + room);
  table.copy(out, start);
  out.writeUInt32BE(table.length, entry + 12);
  return out;
}
