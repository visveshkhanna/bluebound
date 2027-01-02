import { createHash } from 'node:crypto'
import { readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { deflateSync, crc32 } from 'node:zlib'

const output = process.argv[2] ?? 'dist'

function word(n) {
  const b = Buffer.alloc(4)
  b.writeUInt32BE(n)
  return b
}

function chunk(name, data) {
  const body = Buffer.concat([Buffer.from(name), data])
  return Buffer.concat([word(data.length), body, word(crc32(body))])
}

for (const size of [192, 512]) {
  const pixels = Buffer.alloc(size * (size * 3 + 1))
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const u = x / size, v = y / size
      const water = v + 0.045 * Math.sin(4 * Math.PI * u)
      const sun = Math.hypot(u - 0.58, v - 0.41) < 0.16
      const rgb = water > 0.65 ? 0x0e3e5c : water > 0.53 ? 0x177d92 : water > 0.50 || sun ? 0xecd9ae : 0x10526b
      pixels.writeUIntBE(rgb, y * (size * 3 + 1) + 1 + 3 * x, 3)
    }
  }
  writeFileSync(`${output}/icon-${size}.png`, Buffer.concat([
    Buffer.from('89504e470d0a1a0a', 'hex'),
    chunk('IHDR', Buffer.concat([word(size), word(size), Buffer.from([8, 2, 0, 0, 0])])),
    chunk('IDAT', deflateSync(pixels)), chunk('IEND', Buffer.alloc(0)),
  ]))
}

const hash = bytes => createHash('sha256').update(bytes).digest('hex')
const html = readFileSync(output + '/index.html', 'utf8')
const marker = '<meta name="bluebound-offline" content="enabled">'
if (!html.includes(marker)) writeFileSync(output + '/index.html', html.replace('</head>', marker + '</head>'))
const files = {}
for (const file of readdirSync(output, { recursive: true }).sort()) {
  if (!file.includes('.') || file.startsWith('.') || file === '404.html' || file === 'sw.js' || file === 'reset.html') continue
  const data = readFileSync(output + '/' + file)
  files[file === 'index.html' ? '/' : '/' + file] = { hash: hash(data), size: data.length }
}
const worker = readFileSync('scripts/worker.js', 'utf8')
const manifest = JSON.stringify(files)
writeFileSync(output + '/sw.js', `const version = "${hash(worker + manifest)}", files = ${manifest}\n` + worker)
