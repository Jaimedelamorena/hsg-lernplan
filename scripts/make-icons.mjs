// Erzeugt die App-Icons (PNG) ohne zusätzliche Abhängigkeiten: dunkelblaues Feld mit Kalenderblatt und Haken.
import { mkdirSync, writeFileSync } from 'node:fs';
import { deflateSync } from 'node:zlib';

function crc32(buf) {
  let c;
  const table = [];
  for (let n = 0; n < 256; n++) {
    c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  let crc = 0xffffffff;
  for (const b of buf) crc = table[(crc ^ b) & 0xff] ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}

function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(td));
  return Buffer.concat([len, td, crc]);
}

function png(size, pixel) {
  const raw = Buffer.alloc((size * 4 + 1) * size);
  for (let y = 0; y < size; y++) {
    raw[y * (size * 4 + 1)] = 0;
    for (let x = 0; x < size; x++) {
      const [r, g, b, a] = pixel(x / size, y / size);
      const i = y * (size * 4 + 1) + 1 + x * 4;
      raw[i] = r;
      raw[i + 1] = g;
      raw[i + 2] = b;
      raw[i + 3] = a;
    }
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(raw)),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

const BG = [31, 58, 95, 255];
const WHITE = [255, 255, 255, 255];
const HEAD = [42, 120, 214, 255];
const CHECK = [0, 131, 0, 255];

function distToSegment(px, py, ax, ay, bx, by) {
  const dx = bx - ax;
  const dy = by - ay;
  const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy)));
  return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
}

function pixel(x, y) {
  // Kalenderblatt
  const inPaper = x > 0.22 && x < 0.78 && y > 0.24 && y < 0.78;
  const inHead = inPaper && y < 0.36;
  const ring = (Math.abs(x - 0.36) < 0.025 || Math.abs(x - 0.64) < 0.025) && y > 0.18 && y < 0.3;
  const d = Math.min(distToSegment(x, y, 0.34, 0.57, 0.46, 0.68), distToSegment(x, y, 0.46, 0.68, 0.67, 0.45));
  if (ring) return WHITE;
  if (inPaper && d < 0.045) return CHECK;
  if (inHead) return HEAD;
  if (inPaper) return WHITE;
  return BG;
}

mkdirSync('public/icons', { recursive: true });
for (const size of [180, 192, 512]) writeFileSync(`public/icons/icon-${size}.png`, png(size, pixel));
console.log('Icons geschrieben: public/icons/icon-{180,192,512}.png');
