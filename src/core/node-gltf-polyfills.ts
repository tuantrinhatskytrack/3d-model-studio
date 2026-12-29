import zlib from 'node:zlib'
import * as THREE from 'three'

const PNG_SIGNATURE = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10])

const CRC_TABLE = (() => {
  const table = new Uint32Array(256)
  for (let n = 0; n < 256; n++) {
    let c = n
    for (let k = 0; k < 8; k++) {
      c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
    }
    table[n] = c >>> 0
  }
  return table
})()

function crc32(bytes: Uint8Array): number {
  let c = 0xffffffff
  for (let i = 0; i < bytes.length; i++) {
    c = CRC_TABLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8)
  }
  return (c ^ 0xffffffff) >>> 0
}

function makePngChunk(typeAscii: string, data: Uint8Array): Uint8Array {
  const chunk = new Uint8Array(12 + data.length)
  const view = new DataView(chunk.buffer)
  view.setUint32(0, data.length, false)
  for (let i = 0; i < 4; i++) {
    chunk[4 + i] = typeAscii.charCodeAt(i) & 0xff
  }
  chunk.set(data, 8)
  const crcInput = chunk.subarray(4, 8 + data.length)
  view.setUint32(8 + data.length, crc32(crcInput), false)
  return chunk
}

/**
 * Pure zero-dependency RGBA -> PNG encoder using Node's built-in `node:zlib`.
 */
export function encodeRgbaToPngBuffer(
  rgba: Uint8Array | Uint8ClampedArray,
  width: number,
  height: number
): Uint8Array {
  const w = Math.max(1, Math.floor(width))
  const h = Math.max(1, Math.floor(height))

  const ihdr = new Uint8Array(13)
  const ihdrView = new DataView(ihdr.buffer)
  ihdrView.setUint32(0, w, false)
  ihdrView.setUint32(4, h, false)
  ihdr[8] = 8 // 8-bit per channel
  ihdr[9] = 6 // RGBA
  ihdr[10] = 0 // deflate
  ihdr[11] = 0 // standard filtering
  ihdr[12] = 0 // non-interlaced

  const stride = w * 4
  const rawScanlines = new Uint8Array(h * (stride + 1))
  for (let y = 0; y < h; y++) {
    const dstRow = y * (stride + 1)
    rawScanlines[dstRow] = 0 // Filter type 0 (None)
    const srcOffset = y * stride
    rawScanlines.set(rgba.subarray(srcOffset, srcOffset + stride), dstRow + 1)
  }

  const compressed = zlib.deflateSync(rawScanlines, { level: 6 })
  const ihdrChunk = makePngChunk('IHDR', ihdr)
  const idatChunk = makePngChunk('IDAT', new Uint8Array(compressed))
  const iendChunk = makePngChunk('IEND', new Uint8Array(0))

  const totalLen = PNG_SIGNATURE.length + ihdrChunk.length + idatChunk.length + iendChunk.length
  const out = new Uint8Array(totalLen)
  let offset = 0
  out.set(PNG_SIGNATURE, offset)
  offset += PNG_SIGNATURE.length
  out.set(ihdrChunk, offset)
  offset += ihdrChunk.length
  out.set(idatChunk, offset)
  offset += idatChunk.length
  out.set(iendChunk, offset)
  return out
}

function parseHexOrCssColor(style: string): [number, number, number, number] {
  const s = style.trim().toLowerCase()
  if (s.startsWith('#')) {
    const hex = s.slice(1)
    if (hex.length === 3) {
      return [
        parseInt(hex[0] + hex[0], 16),
        parseInt(hex[1] + hex[1], 16),
        parseInt(hex[2] + hex[2], 16),
        255,
      ]
    }
    if (hex.length >= 6) {
      return [
        parseInt(hex.slice(0, 2), 16),
        parseInt(hex.slice(2, 4), 16),
        parseInt(hex.slice(4, 6), 16),
        hex.length === 8 ? parseInt(hex.slice(6, 8), 16) : 255,
      ]
    }
  }
  return [255, 255, 255, 255]
}

class HeadlessImageData {
  data: Uint8ClampedArray
  width: number
  height: number

  constructor(
    dataOrWidth: Uint8ClampedArray | number,
    widthOrHeight: number,
    maybeHeight?: number
  ) {
    if (typeof dataOrWidth === 'number') {
      this.width = Math.max(1, Math.floor(dataOrWidth))
      this.height = Math.max(1, Math.floor(widthOrHeight))
      this.data = new Uint8ClampedArray(this.width * this.height * 4)
    } else {
      this.data =
        dataOrWidth instanceof Uint8ClampedArray ? dataOrWidth : new Uint8ClampedArray(dataOrWidth)
      this.width = Math.max(1, Math.floor(widthOrHeight))
      this.height = Math.max(
        1,
        Math.floor(maybeHeight ?? this.data.length / Math.max(4, this.width * 4))
      )
    }
  }
}

class HeadlessCanvas2DContext {
  private canvas: HeadlessOffscreenCanvas
  fillStyle = '#000000'
  private flipY = false

  constructor(canvas: HeadlessOffscreenCanvas) {
    this.canvas = canvas
  }

  translate(_tx: number, _ty: number): void {
    // Tracked via scale(1, -1) for GLTFExporter flipY
  }

  scale(_sx: number, sy: number): void {
    if (sy < 0) this.flipY = !this.flipY
  }

  fillRect(x: number, y: number, w: number, h: number): void {
    const [r, g, b, a] = parseHexOrCssColor(this.fillStyle)
    const x0 = Math.max(0, Math.floor(x))
    const y0 = Math.max(0, Math.floor(y))
    const x1 = Math.min(this.canvas.width, Math.ceil(x + w))
    const y1 = Math.min(this.canvas.height, Math.ceil(y + h))
    const buf = this.canvas.pixels
    for (let py = y0; py < y1; py++) {
      for (let px = x0; px < x1; px++) {
        const idx = (py * this.canvas.width + px) * 4
        buf[idx] = r
        buf[idx + 1] = g
        buf[idx + 2] = b
        buf[idx + 3] = a
      }
    }
  }

  getImageData(x: number, y: number, w: number, h: number): HeadlessImageData {
    const cw = Math.max(1, Math.floor(w))
    const ch = Math.max(1, Math.floor(h))
    const out = new Uint8ClampedArray(cw * ch * 4)
    const src = this.canvas.pixels
    for (let row = 0; row < ch; row++) {
      const sy = y + row
      if (sy < 0 || sy >= this.canvas.height) continue
      for (let col = 0; col < cw; col++) {
        const sx = x + col
        if (sx < 0 || sx >= this.canvas.width) continue
        const sIdx = (sy * this.canvas.width + sx) * 4
        const dIdx = (row * cw + col) * 4
        out[dIdx] = src[sIdx]
        out[dIdx + 1] = src[sIdx + 1]
        out[dIdx + 2] = src[sIdx + 2]
        out[dIdx + 3] = src[sIdx + 3]
      }
    }
    return new HeadlessImageData(out, cw, ch)
  }

  putImageData(imgData: HeadlessImageData, dx: number, dy: number): void {
    const dst = this.canvas.pixels
    const src = imgData.data
    for (let row = 0; row < imgData.height; row++) {
      const targetRow = this.flipY ? imgData.height - 1 - row : row
      const ty = dy + targetRow
      if (ty < 0 || ty >= this.canvas.height) continue
      for (let col = 0; col < imgData.width; col++) {
        const tx = dx + col
        if (tx < 0 || tx >= this.canvas.width) continue
        const sIdx = (row * imgData.width + col) * 4
        const dIdx = (ty * this.canvas.width + tx) * 4
        dst[dIdx] = src[sIdx]
        dst[dIdx + 1] = src[sIdx + 1]
        dst[dIdx + 2] = src[sIdx + 2]
        dst[dIdx + 3] = src[sIdx + 3]
      }
    }
  }

  drawImage(
    source: { width: number; height: number; data?: Uint8Array | Uint8ClampedArray; pixels?: Uint8ClampedArray },
    dx: number,
    dy: number,
    dw?: number,
    dh?: number
  ): void {
    const srcBuf = source.pixels ?? source.data
    if (!srcBuf || !source.width || !source.height) return
    const targetW = Math.max(1, Math.floor(dw ?? source.width))
    const targetH = Math.max(1, Math.floor(dh ?? source.height))
    const dst = this.canvas.pixels
    for (let row = 0; row < targetH; row++) {
      const mappedRow = this.flipY ? targetH - 1 - row : row
      const ty = Math.floor(dy + mappedRow)
      if (ty < 0 || ty >= this.canvas.height) continue
      const sy = Math.min(source.height - 1, Math.floor((row / targetH) * source.height))
      for (let col = 0; col < targetW; col++) {
        const tx = Math.floor(dx + col)
        if (tx < 0 || tx >= this.canvas.width) continue
        const sx = Math.min(source.width - 1, Math.floor((col / targetW) * source.width))
        const sIdx = (sy * source.width + sx) * 4
        const dIdx = (ty * this.canvas.width + tx) * 4
        dst[dIdx] = srcBuf[sIdx]
        dst[dIdx + 1] = srcBuf[sIdx + 1]
        dst[dIdx + 2] = srcBuf[sIdx + 2]
        dst[dIdx + 3] = srcBuf[sIdx + 3]
      }
    }
  }
}

class HeadlessOffscreenCanvas {
  private _width: number
  private _height: number
  pixels: Uint8ClampedArray
  private ctx2d: HeadlessCanvas2DContext | null = null

  constructor(width = 1, height = 1) {
    this._width = Math.max(1, Math.floor(width))
    this._height = Math.max(1, Math.floor(height))
    this.pixels = new Uint8ClampedArray(this._width * this._height * 4)
  }

  get width(): number {
    return this._width
  }

  set width(v: number) {
    this._width = Math.max(1, Math.floor(v))
    this.pixels = new Uint8ClampedArray(this._width * this._height * 4)
  }

  get height(): number {
    return this._height
  }

  set height(v: number) {
    this._height = Math.max(1, Math.floor(v))
    this.pixels = new Uint8ClampedArray(this._width * this._height * 4)
  }

  getContext(contextId: string): HeadlessCanvas2DContext | null {
    if (contextId !== '2d') return null
    if (!this.ctx2d) this.ctx2d = new HeadlessCanvas2DContext(this)
    return this.ctx2d
  }

  async convertToBlob(options?: { type?: string }): Promise<Blob> {
    const pngBytes = encodeRgbaToPngBuffer(this.pixels, this._width, this._height)
    const copy = new Uint8Array(pngBytes.byteLength)
    copy.set(pngBytes)
    return new Blob([copy.buffer], { type: options?.type || 'image/png' })
  }
}

class HeadlessFileReader {
  onloadend: (() => void) | null = null
  onload: (() => void) | null = null
  onerror: ((err: unknown) => void) | null = null
  result: ArrayBuffer | string | null = null

  readAsArrayBuffer(blob: Blob): void {
    blob
      .arrayBuffer()
      .then(buf => {
        this.result = buf
        if (this.onload) this.onload()
        if (this.onloadend) this.onloadend()
      })
      .catch(err => {
        if (this.onerror) this.onerror(err)
      })
  }

  readAsDataURL(blob: Blob): void {
    blob
      .arrayBuffer()
      .then(buf => {
        const b64 = Buffer.from(buf).toString('base64')
        this.result = `data:${blob.type || 'application/octet-stream'};base64,${b64}`
        if (this.onload) this.onload()
        if (this.onloadend) this.onloadend()
      })
      .catch(err => {
        if (this.onerror) this.onerror(err)
      })
  }
}

let polyfillsInstalled = false

/**
 * Installs zero-dependency Node.js polyfills so `GLTFExporter` and `GLTFLoader`
 * serialize and parse embedded PNG textures cleanly without DOM or native C++ addons.
 */
export function installNodeGltfPolyfills(): void {
  if (polyfillsInstalled || typeof document !== 'undefined') return
  polyfillsInstalled = true

  const g = globalThis as Record<string, unknown>

  if (typeof g.self === 'undefined') {
    g.self = globalThis
  }
  if (typeof g.FileReader === 'undefined') {
    g.FileReader = HeadlessFileReader
  }
  if (typeof g.ImageData === 'undefined') {
    g.ImageData = HeadlessImageData
  }
  if (typeof g.OffscreenCanvas === 'undefined') {
    g.OffscreenCanvas = HeadlessOffscreenCanvas
  }

  // Stub THREE.ImageLoader in headless Node so GLTFLoader resolves embedded bufferView PNGs cleanly
  THREE.ImageLoader.prototype.load = function loadHeadlessImage(
    url: string,
    onLoad?: (image: HTMLImageElement) => void
  ): HTMLImageElement {
    const manager = this.manager
    manager.itemStart(url)
    const canvasImg = new HeadlessOffscreenCanvas(4, 4)
    const stubImg = Object.assign(canvasImg, {
      src: url,
      complete: true,
    }) as unknown as HTMLImageElement
    queueMicrotask(() => {
      if (onLoad) onLoad(stubImg)
      manager.itemEnd(url)
    })
    return stubImg
  }
}
