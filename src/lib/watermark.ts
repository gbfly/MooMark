import { AppError } from './errors'

export type SupportedMimeType = 'image/png' | 'image/jpeg'

export type WatermarkFontId =
  | 'heiti'
  | 'songti'
  | 'kaiti'
  | 'fangsong'
  | 'yuanti'
  | 'lishu'
  | 'arial'
  | 'times'
  | 'georgia'
  | 'verdana'
  | 'impact'
  | 'mono'

export interface WatermarkFontPreset {
  id: WatermarkFontId
  fontFamily: string
}

export interface WatermarkSettings {
  text: string
  fontSize: number
  fontPreset: WatermarkFontId
  fontBold: boolean
  fontItalic: boolean
  color: string
  opacity: number
  rotation: number
}

export interface WatermarkPattern {
  fontSize: number
  rotationRadians: number
  fillStyle: string
  shadowBlur: number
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

export const DEFAULT_FONT_PRESET: WatermarkFontId = 'heiti'

export const WATERMARK_FONT_PRESETS: readonly WatermarkFontPreset[] = [
  {
    id: 'heiti',
    fontFamily:
      '"Segoe UI", "PingFang SC", "Microsoft YaHei", "Heiti SC", "SimHei", "Noto Sans CJK SC", sans-serif',
  },
  {
    id: 'songti',
    fontFamily:
      'Georgia, "Songti SC", "STSong", "SimSun", "NSimSun", "Noto Serif CJK SC", serif',
  },
  {
    id: 'kaiti',
    fontFamily:
      '"Kaiti SC", "STKaiti", "KaiTi", "KaiTi_GB2312", "AR PL UKai CN", "Noto Serif CJK SC", serif',
  },
  {
    id: 'fangsong',
    fontFamily:
      '"STFangsong", "FangSong", "FangSong_GB2312", "Songti SC", "Noto Serif CJK SC", serif',
  },
  {
    id: 'yuanti',
    fontFamily:
      '"Yuanti SC", "YouYuan", "STYuanti", "Hiragino Maru Gothic ProN", "PingFang SC", "Microsoft YaHei", sans-serif',
  },
  {
    id: 'lishu',
    fontFamily:
      '"LiSu", "STLiti", "Baoli SC", "Songti SC", "Noto Serif CJK SC", serif',
  },
  {
    id: 'arial',
    fontFamily:
      '"Helvetica Neue", Arial, "Liberation Sans", "PingFang SC", "Microsoft YaHei", sans-serif',
  },
  {
    id: 'times',
    fontFamily:
      '"Times New Roman", Times, "Liberation Serif", "Songti SC", "SimSun", serif',
  },
  {
    id: 'georgia',
    fontFamily:
      'Georgia, "Palatino Linotype", Palatino, "Liberation Serif", "Songti SC", "SimSun", serif',
  },
  {
    id: 'verdana',
    fontFamily:
      'Verdana, Geneva, "DejaVu Sans", "PingFang SC", "Microsoft YaHei", sans-serif',
  },
  {
    id: 'impact',
    fontFamily:
      'Impact, "Arial Narrow", "Franklin Gothic Heavy", "Heiti SC", "SimHei", sans-serif',
  },
  {
    id: 'mono',
    fontFamily:
      '"SFMono-Regular", Consolas, "Courier New", "Liberation Mono", "PingFang SC", "Microsoft YaHei", monospace',
  },
] as const

export const DEFAULT_WATERMARK_SETTINGS: WatermarkSettings = {
  text: 'Confidential',
  fontSize: 64,
  fontPreset: DEFAULT_FONT_PRESET,
  fontBold: true,
  fontItalic: false,
  color: '#f8fafc',
  opacity: 0.18,
  rotation: -28,
}

export const WATERMARK_COLOR_PRESETS = [
  '#0f172a',
  '#334155',
  '#ffffff',
  '#f8fafc',
  '#dc2626',
  '#d97706',
  '#059669',
  '#2563eb',
] as const

export const MAX_BATCH_IMAGES = 100
export const MAX_IMAGE_BYTES = 40 * 1024 * 1024
export const MAX_BATCH_BYTES = 200 * 1024 * 1024
export const MAX_IMAGE_PIXELS = 40_000_000
export const THUMBNAIL_MAX_EDGE = 160

const MAX_PATTERN_EDGE = 2048
const MAX_BASE_FILENAME_LENGTH = 120
const MAX_FALLBACK_DRAWS = 2500
const WINDOWS_RESERVED_NAME = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])$/i
const HEX_COLOR_PATTERN = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i

export function isWatermarkFontId(value: unknown): value is WatermarkFontId {
  return (
    typeof value === 'string' &&
    WATERMARK_FONT_PRESETS.some((preset) => preset.id === value)
  )
}

export function resolveWatermarkFont(
  fontPreset?: WatermarkFontId | string,
): WatermarkFontPreset {
  return (
    WATERMARK_FONT_PRESETS.find((preset) => preset.id === fontPreset) ??
    WATERMARK_FONT_PRESETS[0]
  )
}

export function buildCanvasFont(
  fontSize: number,
  fontPreset?: WatermarkFontId,
  options?: { bold?: boolean; italic?: boolean },
) {
  const preset = resolveWatermarkFont(fontPreset)
  const style = options?.italic ? 'italic ' : ''
  const weight = options?.bold === false ? '400' : '700'
  return `${style}${weight} ${fontSize}px ${preset.fontFamily}`
}

function clamp(value: number, min: number, max: number) {
  return Math.min(Math.max(value, min), max)
}

function toFiniteNumber(value: number, fallback: number) {
  return Number.isFinite(value) ? value : fallback
}

function stripControlChars(value: string) {
  let result = ''
  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i)
    if (code >= 32 && code !== 127) {
      result += value[i]
    }
  }
  return result
}

export function sanitizeFileNamePart(raw: string) {
  const cleaned = stripControlChars(raw)
    .replace(/[<>:"/\\|?*]+/g, '_')
    .trim()
    .replace(/^[.\s]+|[.\s]+$/g, '')

  if (!cleaned) {
    return 'image'
  }

  const truncated = cleaned.slice(0, MAX_BASE_FILENAME_LENGTH).replace(/[.\s]+$/g, '') || 'image'
  return WINDOWS_RESERVED_NAME.test(truncated) ? `_${truncated}` : truncated
}

export function getFileName(filePath: string) {
  return filePath.split(/[\\/]/).pop() ?? filePath
}

export function getFileExtension(fileName: string) {
  const normalized = getFileName(fileName)
  const dotIndex = normalized.lastIndexOf('.')
  if (dotIndex < 0) {
    return ''
  }
  return normalized.slice(dotIndex + 1)
}

export function getBaseFileName(fileName: string) {
  const normalized = getFileName(fileName)
  const dotIndex = normalized.lastIndexOf('.')
  if (dotIndex <= 0) {
    return dotIndex === 0 ? '' : normalized
  }
  return normalized.slice(0, dotIndex)
}

export function inferMimeType(fileName: string): SupportedMimeType {
  const extension = getFileExtension(fileName).toLowerCase()
  return extension === 'png' ? 'image/png' : 'image/jpeg'
}

export function extensionForMimeType(mimeType: SupportedMimeType) {
  return mimeType === 'image/png' ? 'png' : 'jpg'
}

export function isSupportedImage(fileName: string) {
  const extension = getFileExtension(fileName).toLowerCase()
  return SUPPORTED_EXTENSIONS.includes(
    extension as (typeof SUPPORTED_EXTENSIONS)[number],
  )
}

export function toDisplayFormat(mimeOrName: SupportedMimeType | string) {
  if (mimeOrName === 'image/png') {
    return 'PNG'
  }
  if (mimeOrName === 'image/jpeg') {
    return 'JPG'
  }

  const extension = getFileExtension(mimeOrName).toLowerCase()
  if (extension === 'jpg' || extension === 'jpeg') {
    return 'JPG'
  }
  if (extension === 'png') {
    return 'PNG'
  }
  return extension.toUpperCase()
}

export function fitImageIntoBox(
  width: number,
  height: number,
  maxWidth: number,
  maxHeight: number,
): PreviewCanvasSize {
  const safeWidth = Math.max(1, toFiniteNumber(width, 1))
  const safeHeight = Math.max(1, toFiniteNumber(height, 1))
  const safeMaxWidth = Math.max(1, toFiniteNumber(maxWidth, 1))
  const safeMaxHeight = Math.max(1, toFiniteNumber(maxHeight, 1))
  const scale = Math.min(safeMaxWidth / safeWidth, safeMaxHeight / safeHeight, 1)

  return {
    width: Math.max(1, Math.round(safeWidth * scale)),
    height: Math.max(1, Math.round(safeHeight * scale)),
    scale,
  }
}

export function toRgba(hexColor: string, opacity: number) {
  const trimmed = hexColor.trim()
  const match = HEX_COLOR_PATTERN.exec(trimmed)
  const rawHex = match ? match[1] : 'f8fafc'
  const fullHex =
    rawHex.length === 3
      ? rawHex
          .split('')
          .map((part) => `${part}${part}`)
          .join('')
      : rawHex

  const red = Number.parseInt(fullHex.slice(0, 2), 16)
  const green = Number.parseInt(fullHex.slice(2, 4), 16)
  const blue = Number.parseInt(fullHex.slice(4, 6), 16)
  const safeOpacity = clamp(
    toFiniteNumber(opacity, DEFAULT_WATERMARK_SETTINGS.opacity),
    0.05,
    1,
  )

  return `rgba(${red}, ${green}, ${blue}, ${safeOpacity})`
}

export function computeScaledFontSize(
  baseFontSize: number,
  canvasWidth: number,
  canvasHeight: number,
  scale = 1,
) {
  const safeBase = clamp(
    toFiniteNumber(baseFontSize, DEFAULT_WATERMARK_SETTINGS.fontSize),
    8,
    512,
  )
  const safeScale = clamp(toFiniteNumber(scale, 1), 0.01, 10)
  const maxDimension = Math.max(
    1,
    toFiniteNumber(canvasWidth, 1),
    toFiniteNumber(canvasHeight, 1),
  )

  return clamp(safeBase * safeScale, 0.5, maxDimension)
}

export function buildWatermarkPattern(
  canvasWidth: number,
  canvasHeight: number,
  textWidth: number,
  textHeight: number,
  settings: WatermarkSettings,
  scale = 1,
): WatermarkPattern {
  const safeCanvasWidth = Math.max(1, toFiniteNumber(canvasWidth, 1))
  const safeCanvasHeight = Math.max(1, toFiniteNumber(canvasHeight, 1))
  const fontSize = computeScaledFontSize(
    settings.fontSize,
    safeCanvasWidth,
    safeCanvasHeight,
    scale,
  )
  const safeRotation = clamp(
    toFiniteNumber(settings.rotation, DEFAULT_WATERMARK_SETTINGS.rotation),
    -180,
    180,
  )
  const rotationRadians = (safeRotation * Math.PI) / 180
  const safeTextWidth = Math.max(toFiniteNumber(textWidth, 0), fontSize * 1.6)
  const safeTextHeight = Math.max(toFiniteNumber(textHeight, 0), fontSize * 0.9)
  const diagonal = Math.hypot(safeCanvasWidth, safeCanvasHeight)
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
  const stepX = Math.max(1, safeTextWidth + horizontalGap * (0.94 + angleFactor * 0.14))
  const stepY = Math.max(1, safeTextHeight + verticalGap * (1.08 - angleFactor * 0.12))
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
    shadowBlur: fontSize * 0.08,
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
  fontSpec: string,
) {
  context.font = fontSpec
  const metrics = context.measureText(text)
  const width = toFiniteNumber(metrics.width, 0)
  const ascent = toFiniteNumber(metrics.actualBoundingBoxAscent, 0)
  const descent = toFiniteNumber(metrics.actualBoundingBoxDescent, 0)
  const height = Math.max(ascent + descent, fontSize)

  return { width, height }
}

function createTiledWatermarkCanvas(
  text: string,
  pattern: WatermarkPattern,
  fontPreset: WatermarkFontId,
  fontOptions: { bold: boolean; italic: boolean },
): { canvas: HTMLCanvasElement; oversample: number } | null {
  if (typeof document === 'undefined') {
    return null
  }

  const rawTileW = Math.max(1, pattern.stepX)
  const rawTileH = Math.max(1, pattern.stepY * 2)
  const maxRaw = Math.max(rawTileW, rawTileH)
  const minRaw = Math.min(rawTileW, rawTileH)

  // Oversample tiny preview tiles so glyphs stay crisp; cap huge tiles for safety.
  let oversample = 1
  if (minRaw < 48) {
    oversample = clamp(48 / minRaw, 1, 3)
  }
  if (maxRaw * oversample > MAX_PATTERN_EDGE) {
    oversample = Math.max(0.25, MAX_PATTERN_EDGE / maxRaw)
  }

  const tileWidth = Math.max(1, Math.round(rawTileW * oversample))
  const tileHeight = Math.max(1, Math.round(rawTileH * oversample))
  const effectiveScaleX = tileWidth / rawTileW
  const effectiveScaleY = tileHeight / rawTileH
  const effectiveScale = (effectiveScaleX + effectiveScaleY) / 2

  const tileCanvas = document.createElement('canvas')
  tileCanvas.width = tileWidth
  tileCanvas.height = tileHeight

  const tileContext = tileCanvas.getContext('2d')
  if (!tileContext) {
    return null
  }

  const fontSize = pattern.fontSize * effectiveScale
  const shadowBlur = pattern.shadowBlur * effectiveScale
  const shadowPad = Math.ceil(shadowBlur * 3) + 2
  const halfTextW = (pattern.textWidth * effectiveScaleX) / 2 + shadowPad
  const halfTextH = (pattern.textHeight * effectiveScaleY) / 2 + shadowPad

  tileContext.textAlign = 'center'
  tileContext.textBaseline = 'middle'
  tileContext.font = buildCanvasFont(fontSize, fontPreset, fontOptions)
  tileContext.fillStyle = pattern.fillStyle
  tileContext.shadowColor = 'rgba(15, 23, 42, 0.22)'
  tileContext.shadowBlur = shadowBlur

  const anchors: Array<[number, number]> = [
    [0, tileHeight * 0.25],
    [tileWidth * 0.5, tileHeight * 0.75],
  ]

  const wrapX = clamp(Math.ceil(halfTextW / tileWidth), 1, 2)
  const wrapY = clamp(Math.ceil(halfTextH / tileHeight), 1, 2)

  // Wrap-around draws keep glyphs and shadow blur seamless across tile borders.
  for (const [ax, ay] of anchors) {
    for (let dy = -wrapY; dy <= wrapY; dy += 1) {
      const y = ay + dy * tileHeight
      if (y + halfTextH < 0 || y - halfTextH > tileHeight) {
        continue
      }

      for (let dx = -wrapX; dx <= wrapX; dx += 1) {
        const x = ax + dx * tileWidth
        if (x + halfTextW < 0 || x - halfTextW > tileWidth) {
          continue
        }
        tileContext.fillText(text, x, y)
      }
    }
  }

  return { canvas: tileCanvas, oversample: effectiveScale }
}

export function drawWatermark(
  context: CanvasRenderingContext2D,
  settings: WatermarkSettings,
  canvasWidth: number,
  canvasHeight: number,
  scale = 1,
) {
  if (!settings.text.trim()) {
    return
  }

  const fontSize = computeScaledFontSize(
    settings.fontSize,
    canvasWidth,
    canvasHeight,
    scale,
  )
  const fontPreset = resolveWatermarkFont(settings.fontPreset).id
  const fontOptions = {
    bold: settings.fontBold,
    italic: settings.fontItalic,
  }
  const measureFont = buildCanvasFont(fontSize, fontPreset, fontOptions)
  const textMetrics = measureTextBlock(
    context,
    settings.text,
    fontSize,
    measureFont,
  )
  const pattern = buildWatermarkPattern(
    canvasWidth,
    canvasHeight,
    textMetrics.width,
    textMetrics.height,
    settings,
    scale,
  )

  const diagonal = Math.hypot(canvasWidth, canvasHeight)
  const halfSpan = diagonal / 2 + Math.max(pattern.stepX, pattern.stepY) * 2
  const tile = createTiledWatermarkCanvas(
    settings.text,
    pattern,
    fontPreset,
    fontOptions,
  )
  const canvasPattern =
    tile && typeof context.createPattern === 'function'
      ? context.createPattern(tile.canvas, 'repeat')
      : null

  context.save()
  context.translate(canvasWidth / 2, canvasHeight / 2)
  context.rotate(pattern.rotationRadians)

  if (tile && canvasPattern) {
    const invScale = 1 / tile.oversample
    context.scale(invScale, invScale)
    context.fillStyle = canvasPattern
    context.fillRect(
      -halfSpan * tile.oversample,
      -halfSpan * tile.oversample,
      halfSpan * 2 * tile.oversample,
      halfSpan * 2 * tile.oversample,
    )
    context.restore()
    tile.canvas.width = 0
    tile.canvas.height = 0
    return
  }

  if (tile) {
    tile.canvas.width = 0
    tile.canvas.height = 0
  }

  // Fallback for environments where createPattern is unavailable (e.g. mocks).
  const totalDraws = pattern.rows * pattern.columns
  if (totalDraws > MAX_FALLBACK_DRAWS) {
    context.restore()
    return
  }

  context.textAlign = 'left'
  context.textBaseline = 'middle'
  context.font = buildCanvasFont(pattern.fontSize, fontPreset, fontOptions)
  context.fillStyle = pattern.fillStyle
  context.shadowColor = 'rgba(15, 23, 42, 0.22)'
  context.shadowBlur = pattern.shadowBlur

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

export async function createThumbnailUrl(
  image: CanvasImageSource,
  sourceWidth: number,
  sourceHeight: number,
  mimeType: SupportedMimeType = 'image/png',
  maxEdge = THUMBNAIL_MAX_EDGE,
) {
  const fitted = fitImageIntoBox(sourceWidth, sourceHeight, maxEdge, maxEdge)
  const canvas = document.createElement('canvas')
  canvas.width = fitted.width
  canvas.height = fitted.height

  try {
    const context = canvas.getContext('2d')
    if (!context) {
      throw new AppError(
        'canvasContextUnavailable',
        'Canvas 2D context is unavailable.',
      )
    }

    context.imageSmoothingEnabled = true
    context.imageSmoothingQuality = 'high'

    if (mimeType === 'image/jpeg') {
      context.fillStyle = '#ffffff'
      context.fillRect(0, 0, fitted.width, fitted.height)
    }

    context.drawImage(image, 0, 0, fitted.width, fitted.height)

    // Preserve alpha for PNG thumbnails so transparent areas never turn black.
    const outputMime = mimeType === 'image/png' ? 'image/png' : 'image/jpeg'
    const blob = await new Promise<Blob | null>((resolve) => {
      canvas.toBlob(resolve, outputMime, outputMime === 'image/jpeg' ? 0.84 : undefined)
    })

    if (!blob) {
      throw new AppError(
        'thumbnailEncodeFailed',
        'Failed to generate thumbnail.',
      )
    }

    return URL.createObjectURL(blob)
  } finally {
    canvas.width = 0
    canvas.height = 0
  }
}

export async function renderWatermarkedBlob(
  image: CanvasImageSource,
  sourceWidth: number,
  sourceHeight: number,
  mimeType: SupportedMimeType,
  settings: WatermarkSettings,
) {
  if (sourceWidth <= 0 || sourceHeight <= 0) {
    throw new AppError('invalidImageSize', 'Invalid image dimensions.')
  }

  if (sourceWidth * sourceHeight > MAX_IMAGE_PIXELS) {
    const limitMp = Math.round(MAX_IMAGE_PIXELS / 1_000_000)
    throw new AppError(
      'exportResolutionTooHigh',
      `Resolution too high (${sourceWidth}×${sourceHeight}); exceeds safe browser export limit (~${limitMp}MP).`,
      { width: sourceWidth, height: sourceHeight, limitMp },
    )
  }

  const canvas = document.createElement('canvas')
  canvas.width = sourceWidth
  canvas.height = sourceHeight

  try {
    const context = canvas.getContext('2d')
    if (!context) {
      throw new AppError(
        'canvasContextUnavailable',
        'Canvas 2D context is unavailable.',
      )
    }

    drawWatermarkedFrame(
      context,
      image,
      sourceWidth,
      sourceHeight,
      settings,
      1,
    )

    const blob = await new Promise<Blob | null>((resolve) => {
      canvas.toBlob(resolve, mimeType, mimeType === 'image/jpeg' ? 0.92 : undefined)
    })

    if (!blob) {
      throw new AppError(
        'exportEncodeFailed',
        'Export failed: image dimensions may exceed your browser Canvas limit.',
      )
    }

    return blob
  } finally {
    canvas.width = 0
    canvas.height = 0
  }
}

export function buildExportFileName(
  originalName: string,
  reservedNames: Set<string>,
) {
  const rawBase = getBaseFileName(originalName)
  const base = sanitizeFileNamePart(rawBase)
  const extension = getFileExtension(originalName)
  const safeExtension = extension ? stripControlChars(extension).replace(/[<>:"/\\|?*]+/g, '') : ''
  const normalizedExtension = safeExtension ? `.${safeExtension}` : ''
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

export function getErrorMessage(error: unknown) {
  if (error instanceof Error) {
    return error.message
  }

  return String(error)
}
