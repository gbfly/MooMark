export type SupportedMimeType = 'image/png' | 'image/jpeg'

export interface WatermarkSettings {
  text: string
  fontSize: number
  color: string
  opacity: number
  rotation: number
}

export interface WatermarkPattern {
  fontSize: number
  rotationRadians: number
  fillStyle: string
  textWidth: number
  textHeight: number
  stepX: number
  stepY: number
  startX: number
  startY: number
  columns: number
  rows: number
  rowOffset: number
}

export interface PreviewCanvasSize {
  width: number
  height: number
  scale: number
}

export const SUPPORTED_EXTENSIONS = ['png', 'jpg', 'jpeg'] as const

export const DEFAULT_WATERMARK_SETTINGS: WatermarkSettings = {
  text: '内部资料',
  fontSize: 64,
  color: '#f8fafc',
  opacity: 0.18,
  rotation: -28,
}

export const WATERMARK_COLOR_PRESETS = [
  '#f8fafc',
  '#ffffff',
  '#e2e8f0',
  '#fbbf24',
  '#f87171',
  '#34d399',
  '#38bdf8',
  '#0f172a',
] as const

export const IMAGE_FILTERS = [
  {
    name: 'Images',
    extensions: [...SUPPORTED_EXTENSIONS],
  },
] as const

export const MAX_BATCH_IMAGES = 100
export const MAX_IMAGE_BYTES = 40 * 1024 * 1024
export const THUMBNAIL_MAX_EDGE = 160


const FONT_STACK =
  '"Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif'

function clamp(value: number, min: number, max: number) {
  return Math.min(Math.max(value, min), max)
}

export function getFileExtension(fileName: string) {
  const normalized = fileName.split(/[\\/]/).pop() ?? fileName
  const dotIndex = normalized.lastIndexOf('.')
  return dotIndex >= 0 ? normalized.slice(dotIndex + 1) : ''
}

export function getFileName(filePath: string) {
  return filePath.split(/[\\/]/).pop() ?? filePath
}

export function getBaseFileName(fileName: string) {
  const normalized = getFileName(fileName)
  const dotIndex = normalized.lastIndexOf('.')
  return dotIndex >= 0 ? normalized.slice(0, dotIndex) : normalized
}

export function inferMimeType(fileName: string): SupportedMimeType {
  const extension = getFileExtension(fileName).toLowerCase()

  if (extension === 'png') {
    return 'image/png'
  }

  return 'image/jpeg'
}

export function isSupportedImage(fileName: string) {
  const extension = getFileExtension(fileName).toLowerCase()
  return SUPPORTED_EXTENSIONS.includes(
    extension as (typeof SUPPORTED_EXTENSIONS)[number],
  )
}

export function toDisplayFormat(fileName: string) {
  const extension = getFileExtension(fileName).toLowerCase()

  if (extension === 'jpg' || extension === 'jpeg') {
    return 'JPG'
  }

  if (extension === 'png') {
    return 'PNG'
  }

  return extension.toUpperCase()
}

export function createObjectUrl(
  bytes: Uint8Array,
  mimeType: SupportedMimeType | string,
) {
  const copy = new Uint8Array(bytes.byteLength)
  copy.set(bytes)
  const blob = new Blob([copy.buffer], { type: mimeType })
  return URL.createObjectURL(blob)
}

export function loadImage(src: string) {
  return new Promise<HTMLImageElement>((resolve, reject) => {
    const image = new Image()
    image.onload = () => resolve(image)
    image.onerror = () => reject(new Error('Unable to decode image'))
    image.src = src
  })
}

export async function loadImageFromBytes(
  bytes: Uint8Array,
  mimeType: SupportedMimeType | string,
) {
  const objectUrl = createObjectUrl(bytes, mimeType)

  try {
    return await loadImage(objectUrl)
  } finally {
    URL.revokeObjectURL(objectUrl)
  }
}

export async function getImageDimensions(
  bytes: Uint8Array,
  mimeType: SupportedMimeType,
) {
  const image = await loadImageFromBytes(bytes, mimeType)

  return {
    width: image.naturalWidth,
    height: image.naturalHeight,
  }
}

export async function createThumbnailUrl(
  image: CanvasImageSource,
  sourceWidth: number,
  sourceHeight: number,
  maxEdge = THUMBNAIL_MAX_EDGE,
) {
  const fitted = fitImageIntoBox(sourceWidth, sourceHeight, maxEdge, maxEdge)
  const canvas = document.createElement('canvas')
  canvas.width = fitted.width
  canvas.height = fitted.height

  const context = canvas.getContext('2d')

  if (!context) {
    throw new Error('Canvas 2D context is unavailable')
  }

  context.drawImage(image, 0, 0, fitted.width, fitted.height)

  const blob = await new Promise<Blob | null>((resolve) => {
    canvas.toBlob(resolve, 'image/jpeg', 0.82)
  })

  if (!blob) {
    throw new Error('Unable to encode thumbnail')
  }

  return URL.createObjectURL(blob)
}

export function fitImageIntoBox(
  width: number,
  height: number,
  maxWidth: number,
  maxHeight: number,
): PreviewCanvasSize {
  const scale = Math.min(maxWidth / width, maxHeight / height, 1)

  return {
    width: Math.max(1, Math.round(width * scale)),
    height: Math.max(1, Math.round(height * scale)),
    scale,
  }
}

export function toRgba(hexColor: string, opacity: number) {
  const normalized = hexColor.replace('#', '')
  const safeOpacity = clamp(opacity, 0.05, 1)
  const value =
    normalized.length === 3
      ? normalized
          .split('')
          .map((part) => `${part}${part}`)
          .join('')
      : normalized.padEnd(6, '0').slice(0, 6)

  const red = Number.parseInt(value.slice(0, 2), 16)
  const green = Number.parseInt(value.slice(2, 4), 16)
  const blue = Number.parseInt(value.slice(4, 6), 16)

  return `rgba(${red}, ${green}, ${blue}, ${safeOpacity})`
}

export function buildWatermarkPattern(
  canvasWidth: number,
  canvasHeight: number,
  textWidth: number,
  textHeight: number,
  settings: WatermarkSettings,
  scale = 1,
): WatermarkPattern {
  const fontSize = Math.round(
    clamp(settings.fontSize * scale, 12, Math.max(canvasWidth, canvasHeight)),
  )
  const rotationRadians = (settings.rotation * Math.PI) / 180
  const safeTextWidth = Math.max(textWidth, fontSize * 1.6)
  const safeTextHeight = Math.max(textHeight, fontSize * 0.9)
  const diagonal = Math.hypot(canvasWidth, canvasHeight)
  const angleFactor = Math.abs(Math.sin(rotationRadians * 2))
  const horizontalGap = clamp(
    safeTextWidth * 0.2 + fontSize * 0.95,
    fontSize * 1.15,
    safeTextWidth * 0.8,
  )
  const verticalGap = clamp(
    safeTextHeight * 0.75 + fontSize * 0.95,
    fontSize * 1.55,
    safeTextHeight * 2.8,
  )
  const stepX = safeTextWidth + horizontalGap * (0.94 + angleFactor * 0.14)
  const stepY = safeTextHeight + verticalGap * (1.08 - angleFactor * 0.12)
  const padding = Math.max(safeTextWidth, safeTextHeight) * 2
  const span = diagonal + padding
  const startX = -span
  const startY = -span
  const columns = Math.ceil((span * 2) / stepX) + 3
  const rows = Math.ceil((span * 2) / stepY) + 3

  return {
    fontSize,
    rotationRadians,
    fillStyle: toRgba(settings.color, settings.opacity),
    textWidth: safeTextWidth,
    textHeight: safeTextHeight,
    stepX,
    stepY,
    startX,
    startY,
    columns,
    rows,
    rowOffset: stepX / 2,
  }
}

function measureTextBlock(
  context: CanvasRenderingContext2D,
  text: string,
  fontSize: number,
) {
  context.font = `700 ${fontSize}px ${FONT_STACK}`
  const metrics = context.measureText(text)
  const width = metrics.width
  const height = Math.max(
    metrics.actualBoundingBoxAscent + metrics.actualBoundingBoxDescent,
    fontSize,
  )

  return {
    width,
    height,
  }
}

export function drawWatermark(
  context: CanvasRenderingContext2D,
  settings: WatermarkSettings,
  canvasWidth: number,
  canvasHeight: number,
  scale = 1,
) {
  const scaledFontSize = Math.round(
    clamp(settings.fontSize * scale, 12, Math.max(canvasWidth, canvasHeight)),
  )
  const textMetrics = measureTextBlock(context, settings.text, scaledFontSize)
  const pattern = buildWatermarkPattern(
    canvasWidth,
    canvasHeight,
    textMetrics.width,
    textMetrics.height,
    settings,
    scale,
  )

  context.save()
  context.translate(canvasWidth / 2, canvasHeight / 2)
  context.rotate(pattern.rotationRadians)
  context.textAlign = 'left'
  context.textBaseline = 'middle'
  context.font = `700 ${pattern.fontSize}px ${FONT_STACK}`
  context.fillStyle = pattern.fillStyle
  context.shadowColor = 'rgba(15, 23, 42, 0.22)'
  context.shadowBlur = Math.max(3, pattern.fontSize * 0.08)

  for (let row = 0; row < pattern.rows; row += 1) {
    const y = pattern.startY + row * pattern.stepY
    const offset = row % 2 === 0 ? 0 : pattern.rowOffset

    for (let column = 0; column < pattern.columns; column += 1) {
      const x = pattern.startX + column * pattern.stepX - offset
      context.fillText(settings.text, x, y)
    }
  }

  context.restore()
}

export function drawWatermarkedFrame(
  context: CanvasRenderingContext2D,
  image: CanvasImageSource,
  width: number,
  height: number,
  settings: WatermarkSettings,
  scale = 1,
) {
  context.clearRect(0, 0, width, height)
  context.drawImage(image, 0, 0, width, height)
  drawWatermark(context, settings, width, height, scale)
}

export async function renderWatermarkedBlob(
  image: HTMLImageElement,
  mimeType: SupportedMimeType,
  settings: WatermarkSettings,
) {
  const canvas = document.createElement('canvas')
  canvas.width = image.naturalWidth
  canvas.height = image.naturalHeight

  const context = canvas.getContext('2d')

  if (!context) {
    throw new Error('Canvas 2D context is unavailable')
  }

  drawWatermarkedFrame(
    context,
    image,
    image.naturalWidth,
    image.naturalHeight,
    settings,
  )

  const blob = await new Promise<Blob | null>((resolve) => {
    canvas.toBlob(resolve, mimeType, mimeType === 'image/jpeg' ? 0.92 : undefined)
  })

  if (!blob) {
    throw new Error('Unable to encode the watermarked image')
  }

  return blob
}

export function buildExportFileName(
  originalName: string,
  reservedNames: Set<string>,
) {
  const base = getBaseFileName(originalName)
  const extension = getFileExtension(originalName)
  const normalizedExtension = extension ? `.${extension}` : ''
  let attempt = 0

  while (true) {
    const candidate =
      attempt === 0
        ? `${base}_watermarked${normalizedExtension}`
        : `${base}_watermarked_${attempt}${normalizedExtension}`
    const key = candidate.toLowerCase()

    if (!reservedNames.has(key)) {
      reservedNames.add(key)
      return candidate
    }

    attempt += 1
  }
}

export function joinPath(directory: string, fileName: string) {
  const separator = directory.includes('\\') ? '\\' : '/'
  return directory.endsWith(separator)
    ? `${directory}${fileName}`
    : `${directory}${separator}${fileName}`
}

export function getErrorMessage(error: unknown) {
  if (error instanceof Error) {
    return error.message
  }

  return String(error)
}
