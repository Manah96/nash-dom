// Рисует иконку приложения (домик на зелёном градиенте) и сохраняет PNG разных размеров в public/.
import { writeFileSync } from 'node:fs'
import { deflateSync, crc32 } from 'node:zlib'

const lerp = (a, b, t) => a + (b - a) * t
const hex = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16))
const C1 = hex('#34C759'), C2 = hex('#0FA3A0')

function inTri(x, y, [ax, ay], [bx, by], [cx, cy]) {
  const s = (px, py, qx, qy, rx, ry) => (px - rx) * (qy - ry) - (qx - rx) * (py - ry)
  const d1 = s(x, y, ax, ay, bx, by), d2 = s(x, y, bx, by, cx, cy), d3 = s(x, y, cx, cy, ax, ay)
  return !((d1 < 0 || d2 < 0 || d3 < 0) && (d1 > 0 || d2 > 0 || d3 > 0))
}
const inRect = (x, y, x0, y0, x1, y1) => x >= x0 && x <= x1 && y >= y0 && y <= y1

// true — белый пиксель (домик)
function shape(x, y) {
  const door = inRect(x, y, 0.44, 0.6, 0.56, 0.79)
  if (door) return false
  return inTri(x, y, [0.5, 0.19], [0.14, 0.5], [0.86, 0.5]) ||
    inRect(x, y, 0.25, 0.47, 0.75, 0.79) ||
    inRect(x, y, 0.64, 0.25, 0.72, 0.42)
}

function render(size) {
  const SS = 4
  const raw = Buffer.alloc((size * 4 + 1) * size)
  for (let py = 0; py < size; py++) {
    raw[py * (size * 4 + 1)] = 0
    for (let px = 0; px < size; px++) {
      let cover = 0
      for (let sy = 0; sy < SS; sy++) for (let sx = 0; sx < SS; sx++) {
        if (shape((px + (sx + 0.5) / SS) / size, (py + (sy + 0.5) / SS) / size)) cover++
      }
      const a = cover / (SS * SS)
      const t = (px + py) / (2 * size)
      const bg = C1.map((c, i) => lerp(c, C2[i], t))
      const o = py * (size * 4 + 1) + 1 + px * 4
      for (let i = 0; i < 3; i++) raw[o + i] = Math.round(lerp(bg[i], 255, a))
      raw[o + 3] = 255
    }
  }
  const chunk = (type, data) => {
    const len = Buffer.alloc(4); len.writeUInt32BE(data.length)
    const td = Buffer.concat([Buffer.from(type), data])
    const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(td) >>> 0)
    return Buffer.concat([len, td, crc])
  }
  const ihdr = Buffer.alloc(13)
  ihdr.writeUInt32BE(size, 0); ihdr.writeUInt32BE(size, 4)
  ihdr[8] = 8; ihdr[9] = 6; ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0)),
  ])
}

for (const [file, size] of [['apple-touch-icon.png', 180], ['icon-192.png', 192], ['icon-512.png', 512], ['favicon.png', 64]]) {
  writeFileSync(new URL(`../public/${file}`, import.meta.url), render(size))
  console.log('public/' + file)
}
