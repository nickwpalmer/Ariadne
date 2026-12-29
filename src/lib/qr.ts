/**
 * Compact zero-dependency QR Code generator (Byte mode, ECC Level L, Versions 1..12).
 * Renders purely locally as an SVG so sensitive setup URLs/tokens are NEVER sent to third-party APIs.
 */

// Version capacities in bytes for Byte mode, ECC Level L (ISO/IEC 18004 Table 7).
// Each entry: [version, totalDataCodewords, ecCodewordsPerBlock, numBlocksGroup1, dataCodewordsGroup1, numBlocksGroup2, dataCodewordsGroup2]
const VERSION_SPECS: readonly [number, number, number, number, number, number, number][] = [
  [1, 19, 7, 1, 19, 0, 0],
  [2, 34, 10, 1, 34, 0, 0],
  [3, 55, 15, 1, 55, 0, 0],
  [4, 80, 20, 1, 80, 0, 0],
  [5, 108, 26, 1, 108, 0, 0],
  [6, 136, 18, 2, 68, 0, 0],
  [7, 156, 20, 2, 78, 0, 0],
  [8, 194, 24, 2, 97, 0, 0],
  [9, 232, 30, 2, 116, 0, 0],
  [10, 274, 18, 2, 68, 2, 69],
  [11, 324, 20, 4, 81, 0, 0],
  [12, 370, 24, 2, 92, 2, 93],
]

// Alignment pattern center positions per version (ISO/IEC 18004 Annex E).
const ALIGNMENT_CENTERS: Record<number, number[]> = {
  1: [],
  2: [6, 18],
  3: [6, 22],
  4: [6, 26],
  5: [6, 30],
  6: [6, 34],
  7: [6, 22, 38],
  8: [6, 24, 42],
  9: [6, 26, 46],
  10: [6, 28, 50],
  11: [6, 30, 54],
  12: [6, 32, 58],
}

// GF(256) with primitive polynomial 0x11D
const GF_EXP = new Uint8Array(512)
const GF_LOG = new Uint8Array(256)
{
  let x = 1
  for (let i = 0; i < 255; i++) {
    GF_EXP[i] = x
    GF_LOG[x] = i
    x <<= 1
    if (x & 0x100) x ^= 0x11d
  }
  for (let i = 255; i < 512; i++) GF_EXP[i] = GF_EXP[i - 255]
}

const gfMul = (a: number, b: number) => (a === 0 || b === 0 ? 0 : GF_EXP[GF_LOG[a] + GF_LOG[b]])

function rsGeneratorPoly(degree: number): Uint8Array {
  let poly = new Uint8Array([1])
  for (let i = 0; i < degree; i++) {
    const next = new Uint8Array(poly.length + 1)
    const root = GF_EXP[i]
    for (let j = 0; j < poly.length; j++) {
      next[j] ^= poly[j]
      next[j + 1] ^= gfMul(poly[j], root)
    }
    poly = next
  }
  return poly
}

function rsRemainder(data: Uint8Array, ecLen: number): Uint8Array {
  const gen = rsGeneratorPoly(ecLen)
  const buf = new Uint8Array(data.length + ecLen)
  buf.set(data, 0)
  for (let i = 0; i < data.length; i++) {
    const factor = buf[i]
    if (factor !== 0) {
      for (let j = 1; j < gen.length; j++) {
        buf[i + j] ^= gfMul(gen[j], factor)
      }
    }
  }
  return buf.slice(data.length)
}

function bchFormatBits(mask: number): number {
  // ECC L = 01
  const data = (0b01 << 3) | mask
  let rem = data << 10
  for (let i = 14; i >= 10; i--) {
    if ((rem >> i) & 1) rem ^= 0x537 << (i - 10)
  }
  return ((data << 10) | rem) ^ 0x5412
}

function bchVersionBits(version: number): number {
  let rem = version << 12
  for (let i = 17; i >= 12; i--) {
    if ((rem >> i) & 1) rem ^= 0x1f25 << (i - 12)
  }
  return (version << 12) | rem
}

function toUtf8Bytes(text: string): Uint8Array {
  if (typeof TextEncoder !== 'undefined') return new TextEncoder().encode(text)
  const out: number[] = []
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i)
    if (c < 0x80) out.push(c)
    else if (c < 0x800) out.push(0xc0 | (c >> 6), 0x80 | (c & 0x3f))
    else out.push(0xe0 | (c >> 12), 0x80 | ((c >> 6) & 0x3f), 0x80 | (c & 0x3f))
  }
  return new Uint8Array(out)
}

function buildCodewords(payload: Uint8Array, spec: (typeof VERSION_SPECS)[number]): Uint8Array {
  const [version, totalData, ecPerBlock, g1Blocks, g1Data, g2Blocks, g2Data] = spec
  const countBits = version <= 9 ? 8 : 16
  const bits: number[] = []
  const pushBits = (val: number, len: number) => {
    for (let i = len - 1; i >= 0; i--) bits.push((val >> i) & 1)
  }

  // Byte mode indicator 0100 + byte length + payload bytes
  pushBits(0b0100, 4)
  pushBits(payload.length, countBits)
  for (let i = 0; i < payload.length; i++) pushBits(payload[i], 8)

  const maxBits = totalData * 8
  const term = Math.min(4, maxBits - bits.length)
  for (let i = 0; i < term; i++) bits.push(0)
  while (bits.length % 8 !== 0) bits.push(0)

  const dataBytes = new Uint8Array(totalData)
  const byteCount = bits.length / 8
  for (let i = 0; i < byteCount; i++) {
    let b = 0
    for (let j = 0; j < 8; j++) b = (b << 1) | bits[i * 8 + j]
    dataBytes[i] = b
  }
  const pads = [0xec, 0x11]
  for (let i = byteCount; i < totalData; i++) dataBytes[i] = pads[(i - byteCount) % 2]

  const dataBlocks: Uint8Array[] = []
  const ecBlocks: Uint8Array[] = []
  let offset = 0
  for (let b = 0; b < g1Blocks; b++) {
    const blk = dataBytes.slice(offset, offset + g1Data)
    offset += g1Data
    dataBlocks.push(blk)
    ecBlocks.push(rsRemainder(blk, ecPerBlock))
  }
  for (let b = 0; b < g2Blocks; b++) {
    const blk = dataBytes.slice(offset, offset + g2Data)
    offset += g2Data
    dataBlocks.push(blk)
    ecBlocks.push(rsRemainder(blk, ecPerBlock))
  }

  const out: number[] = []
  const maxDataLen = Math.max(g1Data, g2Data)
  for (let i = 0; i < maxDataLen; i++) {
    for (const blk of dataBlocks) if (i < blk.length) out.push(blk[i])
  }
  for (let i = 0; i < ecPerBlock; i++) {
    for (const blk of ecBlocks) out.push(blk[i])
  }
  return new Uint8Array(out)
}

/** Encodes text into a square boolean matrix (true = dark module) using QR ECC-L Byte mode. */
export function encodeQrMatrix(text: string): boolean[][] {
  const payload = toUtf8Bytes(text)
  const spec = VERSION_SPECS.find((s) => {
    const countBits = s[0] <= 9 ? 8 : 16
    const maxBytes = Math.floor((s[1] * 8 - 4 - countBits) / 8)
    return payload.length <= maxBytes
  })
  if (!spec) throw new Error('Setup link is too long for a compact QR code (max ~366 bytes).')

  const version = spec[0]
  const size = 17 + version * 4
  const mod: boolean[][] = Array.from({ length: size }, () => Array(size).fill(false))
  const isFunc: boolean[][] = Array.from({ length: size }, () => Array(size).fill(false))

  const setFunc = (r: number, c: number, dark: boolean) => {
    if (r < 0 || c < 0 || r >= size || c >= size) return
    mod[r][c] = dark
    isFunc[r][c] = true
  }

  const drawFinder = (r0: number, c0: number) => {
    for (let dr = -1; dr <= 7; dr++) {
      for (let dc = -1; dc <= 7; dc++) {
        const r = r0 + dr
        const c = c0 + dc
        if (r < 0 || c < 0 || r >= size || c >= size) continue
        const inOuter = dr >= 0 && dr <= 6 && dc >= 0 && dc <= 6
        const dark =
          inOuter &&
          (dr === 0 || dr === 6 || dc === 0 || dc === 6 || (dr >= 2 && dr <= 4 && dc >= 2 && dc <= 4))
        setFunc(r, c, dark)
      }
    }
  }

  drawFinder(0, 0)
  drawFinder(0, size - 7)
  drawFinder(size - 7, 0)

  // Timing patterns
  for (let i = 8; i < size - 8; i++) {
    setFunc(6, i, i % 2 === 0)
    setFunc(i, 6, i % 2 === 0)
  }

  // Alignment patterns
  const centers = ALIGNMENT_CENTERS[version] ?? []
  for (const r of centers) {
    for (const c of centers) {
      if ((r === 6 && c === 6) || (r === 6 && c === size - 7) || (r === size - 7 && c === 6)) continue
      for (let dr = -2; dr <= 2; dr++) {
        for (let dc = -2; dc <= 2; dc++) {
          const dark = Math.max(Math.abs(dr), Math.abs(dc)) !== 1
          setFunc(r + dr, c + dc, dark)
        }
      }
    }
  }

  // Reserve format info + dark module
  for (let i = 0; i < 9; i++) {
    if (i !== 6) {
      isFunc[8][i] = true
      isFunc[i][8] = true
    }
  }
  for (let i = 0; i < 8; i++) {
    isFunc[8][size - 1 - i] = true
    isFunc[size - 1 - i][8] = true
  }
  setFunc(size - 8, 8, true)

  // Version info for v >= 7
  if (version >= 7) {
    const bits = bchVersionBits(version)
    for (let i = 0; i < 18; i++) {
      const dark = ((bits >> i) & 1) === 1
      const r = Math.floor(i / 3)
      const c = size - 11 + (i % 3)
      setFunc(r, c, dark)
      setFunc(c, r, dark)
    }
  }

  // Place data codewords in zig-zag columns
  const codewords = buildCodewords(payload, spec)
  let bitIdx = 0
  const totalBits = codewords.length * 8
  for (let right = size - 1; right >= 1; right -= 2) {
    if (right === 6) right = 5
    const upward = ((right + 1) & 2) === 0
    for (let vert = 0; vert < size; vert++) {
      const r = upward ? size - 1 - vert : vert
      for (let j = 0; j < 2; j++) {
        const c = right - j
        if (!isFunc[r][c]) {
          let dark = false
          if (bitIdx < totalBits) {
            dark = ((codewords[bitIdx >> 3] >> (7 - (bitIdx & 7))) & 1) === 1
          }
          // Apply mask 0: (r + c) % 2 === 0
          if ((r + c) % 2 === 0) dark = !dark
          mod[r][c] = dark
          bitIdx++
        }
      }
    }
  }

  // Write format info for mask 0
  const fmt = bchFormatBits(0)
  for (let i = 0; i <= 5; i++) setFunc(8, i, ((fmt >> i) & 1) === 1)
  setFunc(8, 7, ((fmt >> 6) & 1) === 1)
  setFunc(8, 8, ((fmt >> 7) & 1) === 1)
  setFunc(7, 8, ((fmt >> 8) & 1) === 1)
  for (let i = 9; i < 15; i++) setFunc(14 - i, 8, ((fmt >> i) & 1) === 1)
  for (let i = 0; i < 8; i++) setFunc(size - 1 - i, 8, ((fmt >> i) & 1) === 1)
  for (let i = 8; i < 15; i++) setFunc(8, size - 15 + i, ((fmt >> i) & 1) === 1)
  setFunc(size - 8, 8, true)

  return mod
}

/** Converts a QR boolean matrix into a compact single-path SVG string with quiet zone. */
export function qrSvgPath(matrix: boolean[][]): string {
  const parts: string[] = []
  for (let r = 0; r < matrix.length; r++) {
    const row = matrix[r]
    for (let c = 0; c < row.length; c++) {
      if (row[c]) parts.push(`M${c},${r}h1v1h-1z`)
    }
  }
  return parts.join('')
}
