import { Exifr } from 'exifr/src/core.mjs'
import 'exifr/src/file-readers/BlobReader.mjs'
import 'exifr/src/file-parsers/jpeg.mjs'
import 'exifr/src/file-parsers/png.mjs'
import 'exifr/src/segment-parsers/tiff-exif.mjs'
import 'exifr/src/segment-parsers/xmp.mjs'
import 'exifr/src/segment-parsers/iptc.mjs'
import 'exifr/src/dicts/tiff-ifd0-keys.mjs'
import 'exifr/src/dicts/tiff-exif-keys.mjs'
import 'exifr/src/dicts/tiff-gps-keys.mjs'
import 'exifr/src/dicts/tiff-revivers.mjs'

import { detectMimeTypeFromBytes } from './files'
import type { Messages } from './i18n'
import type { SupportedMimeType } from './watermark'

const PNG_SIGNATURE = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
const PNG_IEND_CHUNK = new Uint8Array([
  0x00, 0x00, 0x00, 0x00, 0x49, 0x45, 0x4e, 0x44, 0xae, 0x42, 0x60, 0x82,
])
const MAX_PNG_CHUNKS = 512
const MAX_PNG_META_CHUNK_BYTES = 2 * 1024 * 1024
const MAX_JPEG_NODE_SLICE_BYTES = 384 * 1024
const PNG_META_TYPES = new Set(['IHDR', 'eXIf', 'iTXt', 'tEXt'])

const INSPECT_OPTIONS = {
  tiff: true,
  ifd0: true,
  ifd1: false,
  exif: true,
  gps: true,
  interop: false,
  xmp: false,
  iptc: false,
  icc: false,
  jfif: false,
  ihdr: false,
  makerNote: false,
  userComment: false,
  translateKeys: true,
  translateValues: false,
  reviveValues: true,
  sanitize: true,
  mergeOutput: true,
  silentErrors: true,
  chunked: true,
  firstChunkSizeBrowser: 65536,
  chunkSize: 65536,
  chunkLimit: 5,
}

const VERIFY_OPTIONS = {
  tiff: true,
  ifd0: true,
  ifd1: true,
  exif: true,
  gps: true,
  interop: false,
  xmp: true,
  iptc: true,
  icc: false,
  jfif: false,
  ihdr: false,
  makerNote: false,
  userComment: false,
  translateKeys: true,
  translateValues: false,
  reviveValues: false,
  sanitize: true,
  mergeOutput: false,
  silentErrors: true,
  chunked: true,
  firstChunkSizeBrowser: 65536,
  chunkSize: 65536,
  chunkLimit: 5,
}

export interface ExifGpsData {
  latitude: number
  longitude: number
  altitudeMeters?: number
}

export interface ExifMetadataSummary {
  camera?: string
  lens?: string
  dateTaken?: string
  artist?: string
  copyright?: string
  exposureTimeSeconds?: number
  fNumber?: number
  iso?: number
  focalLengthMm?: number
  focalLength35mm?: number
  exposureCompensation?: number
  whiteBalance?: number | string
  flash?: number | string
  software?: string
  orientation?: number
  exifWidth?: number
  exifHeight?: number
  gps?: ExifGpsData
  fieldCount: number
  rawTagCount: number
}

export type ExportVerificationResult =
  | { status: 'clean'; fieldCount: 0 }
  | { status: 'residual'; fieldCount: number }
  | { status: 'unavailable' }

function cleanString(value: unknown): string | undefined {
  if (typeof value !== 'string') {
    return undefined
  }
  const trimmed = value.replace(/\0+/g, ' ').trim()
  return trimmed.length > 0 ? trimmed : undefined
}

function toFiniteNumber(value: unknown): number | undefined {
  if (typeof value === 'number' && Number.isFinite(value)) {
    return value
  }
  if (
    Array.isArray(value) ||
    ArrayBuffer.isView(value)
  ) {
    const first = (value as ArrayLike<unknown>)[0]
    if (typeof first === 'number' && Number.isFinite(first)) {
      return first
    }
  }
  return undefined
}

function formatDateValue(value: unknown): string | undefined {
  if (value instanceof Date && !Number.isNaN(value.getTime())) {
    const yyyy = String(value.getFullYear()).padStart(4, '0')
    const mm = String(value.getMonth() + 1).padStart(2, '0')
    const dd = String(value.getDate()).padStart(2, '0')
    const hh = String(value.getHours()).padStart(2, '0')
    const min = String(value.getMinutes()).padStart(2, '0')
    const ss = String(value.getSeconds()).padStart(2, '0')
    return `${yyyy}-${mm}-${dd} ${hh}:${min}:${ss}`
  }
  const text = cleanString(value)
  if (!text) {
    return undefined
  }
  const match = text.match(/^(\d{4}):(\d{2}):(\d{2})[ T](\d{2}:\d{2}:\d{2})/)
  if (match) {
    return `${match[1]}-${match[2]}-${match[3]} ${match[4]}`
  }
  const dateOnlyMatch = text.match(/^(\d{4}):(\d{2}):(\d{2})$/)
  if (dateOnlyMatch) {
    return `${dateOnlyMatch[1]}-${dateOnlyMatch[2]}-${dateOnlyMatch[3]}`
  }
  return text
}

function combineCameraName(make?: string, model?: string): string | undefined {
  if (make && model) {
    const lowerMake = make.toLowerCase()
    const lowerModel = model.toLowerCase()
    const firstWord = lowerMake.split(/\s+/)[0] ?? ''
    if (
      lowerModel.startsWith(lowerMake) ||
      (firstWord.length >= 3 && lowerModel.startsWith(firstWord))
    ) {
      return model
    }
    return `${make} ${model}`
  }
  return model ?? make
}

export function formatCompactNumber(value: number, maxDecimals = 2): string {
  const factor = 10 ** maxDecimals
  const rounded = Math.round(value * factor) / factor
  return Object.is(rounded, -0) ? '0' : String(rounded)
}

export function formatExposureTime(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds <= 0) {
    return ''
  }
  if (seconds < 1) {
    const reciprocal = Math.round(1 / seconds)
    if (reciprocal >= 2 && Math.abs(1 / reciprocal - seconds) / seconds < 0.03) {
      return `1/${reciprocal} s`
    }
    return `${formatCompactNumber(seconds, 2)} s`
  }
  return `${formatCompactNumber(seconds, 2)} s`
}

export function formatDmsCoordinate(
  value: number,
  positiveHemisphere: string,
  negativeHemisphere: string,
): string {
  const hemisphere = value >= 0 ? positiveHemisphere : negativeHemisphere
  const abs = Math.abs(value)
  let degrees = Math.floor(abs)
  const minutesFloat = (abs - degrees) * 60
  let minutes = Math.floor(minutesFloat)
  let seconds = (minutesFloat - minutes) * 60

  if (seconds >= 59.995) {
    seconds = 0
    minutes += 1
  }
  if (minutes >= 60) {
    minutes = 0
    degrees += 1
  }

  return `${degrees}°${String(minutes).padStart(2, '0')}'${seconds.toFixed(2).padStart(5, '0')}" ${hemisphere}`
}

const DERIVED_GPS_KEYS = new Set(['latitude', 'longitude'])

export function countRawExifTags(
  raw: Record<string, unknown> | undefined,
): number {
  if (!isPlainRecord(raw)) {
    return 0
  }

  const hasRawGpsCoords =
    raw.GPSLatitude !== undefined || raw.GPSLongitude !== undefined
  let count = 0
  for (const [key, value] of Object.entries(raw)) {
    if (key === 'errors' || value === undefined || value === null) {
      continue
    }
    if (hasRawGpsCoords && DERIVED_GPS_KEYS.has(key)) {
      continue
    }
    count += 1
  }
  return count
}

export function summarizeExifTags(
  raw: Record<string, unknown> | undefined,
): ExifMetadataSummary {
  if (!raw || typeof raw !== 'object') {
    return { fieldCount: 0, rawTagCount: 0 }
  }

  const camera = combineCameraName(cleanString(raw.Make), cleanString(raw.Model))
  const lens = cleanString(raw.LensModel) ?? cleanString(raw.Lens)
  const dateTaken =
    formatDateValue(raw.DateTimeOriginal) ??
    formatDateValue(raw.CreateDate) ??
    formatDateValue(raw.ModifyDate) ??
    formatDateValue(raw.DateTime)
  const artist = cleanString(raw.Artist) ?? cleanString(raw.XPAuthor)
  const copyright = cleanString(raw.Copyright)

  const exposureRaw = toFiniteNumber(raw.ExposureTime)
  const exposureTimeSeconds =
    exposureRaw !== undefined && exposureRaw > 0 ? exposureRaw : undefined

  const fNumberRaw = toFiniteNumber(raw.FNumber)
  const fNumber =
    fNumberRaw !== undefined && fNumberRaw > 0 ? fNumberRaw : undefined

  const isoRaw = toFiniteNumber(
    raw.ISO ?? raw.ISOSpeed ?? raw.RecommendedExposureIndex,
  )
  const iso =
    isoRaw !== undefined && isoRaw > 0 ? Math.round(isoRaw) : undefined

  const focalRaw = toFiniteNumber(raw.FocalLength)
  const focalLengthMm =
    focalRaw !== undefined && focalRaw > 0 ? focalRaw : undefined

  const focal35Raw = toFiniteNumber(raw.FocalLengthIn35mmFormat)
  const focalLength35mm =
    focal35Raw !== undefined && focal35Raw > 0 ? Math.round(focal35Raw) : undefined

  const exposureCompRaw = toFiniteNumber(raw.ExposureCompensation)
  const exposureCompensation = exposureCompRaw

  const whiteBalance =
    typeof raw.WhiteBalance === 'number' && Number.isFinite(raw.WhiteBalance)
      ? raw.WhiteBalance
      : cleanString(raw.WhiteBalance)

  const flash =
    typeof raw.Flash === 'number' && Number.isFinite(raw.Flash)
      ? raw.Flash
      : cleanString(raw.Flash)

  const software = cleanString(raw.Software)

  const orientationRaw = toFiniteNumber(raw.Orientation)
  const orientation =
    orientationRaw !== undefined &&
    orientationRaw >= 1 &&
    orientationRaw <= 8 &&
    Number.isInteger(orientationRaw)
      ? orientationRaw
      : undefined

  const exifWidthRaw = toFiniteNumber(raw.ExifImageWidth ?? raw.ImageWidth)
  const exifHeightRaw = toFiniteNumber(raw.ExifImageHeight ?? raw.ImageHeight)
  const exifWidth =
    exifWidthRaw !== undefined && exifWidthRaw > 0
      ? Math.round(exifWidthRaw)
      : undefined
  const exifHeight =
    exifHeightRaw !== undefined && exifHeightRaw > 0
      ? Math.round(exifHeightRaw)
      : undefined

  const lat = toFiniteNumber(raw.latitude)
  const lon = toFiniteNumber(raw.longitude)
  let gps: ExifGpsData | undefined
  if (
    lat !== undefined &&
    lon !== undefined &&
    Math.abs(lat) <= 90 &&
    Math.abs(lon) <= 180
  ) {
    const altRaw = toFiniteNumber(raw.GPSAltitude)
    const altRef = toFiniteNumber(raw.GPSAltitudeRef)
    const altitudeMeters =
      altRaw !== undefined ? (altRef === 1 ? -altRaw : altRaw) : undefined
    gps = {
      latitude: lat,
      longitude: lon,
      altitudeMeters,
    }
  }

  let fieldCount = 0
  if (camera) fieldCount += 1
  if (lens) fieldCount += 1
  if (dateTaken) fieldCount += 1
  if (artist) fieldCount += 1
  if (copyright) fieldCount += 1
  if (exposureTimeSeconds !== undefined) fieldCount += 1
  if (fNumber !== undefined) fieldCount += 1
  if (iso !== undefined) fieldCount += 1
  if (focalLengthMm !== undefined) fieldCount += 1
  if (exposureCompensation !== undefined) fieldCount += 1
  if (whiteBalance !== undefined) fieldCount += 1
  if (flash !== undefined) fieldCount += 1
  if (software) fieldCount += 1
  if (orientation !== undefined) fieldCount += 1
  if (exifWidth !== undefined && exifHeight !== undefined) fieldCount += 1
  if (gps) fieldCount += 1

  const rawTagCount = countRawExifTags(raw)

  return {
    camera,
    lens,
    dateTaken,
    artist,
    copyright,
    exposureTimeSeconds,
    fNumber,
    iso,
    focalLengthMm,
    focalLength35mm,
    exposureCompensation,
    whiteBalance,
    flash,
    software,
    orientation,
    exifWidth,
    exifHeight,
    gps,
    fieldCount,
    rawTagCount,
  }
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  if (!value || typeof value !== 'object') {
    return false
  }
  if (
    Array.isArray(value) ||
    value instanceof Date ||
    ArrayBuffer.isView(value) ||
    value instanceof ArrayBuffer
  ) {
    return false
  }
  return true
}

export function countExifMetadataFields(parsed: unknown): number {
  if (!isPlainRecord(parsed)) {
    return 0
  }

  let count = 0
  for (const [key, value] of Object.entries(parsed)) {
    if (key === 'errors' || value === undefined || value === null) {
      continue
    }
    if (isPlainRecord(value)) {
      for (const nestedValue of Object.values(value)) {
        if (nestedValue !== undefined && nestedValue !== null) {
          count += 1
        }
      }
    } else {
      count += 1
    }
  }
  return count
}

async function extractPngMetadataSlice(
  blob: Blob,
): Promise<{ isPng: boolean; hasRelevantMeta: boolean; slice: Uint8Array | null }> {
  if (blob.size < PNG_SIGNATURE.length) {
    return { isPng: false, hasRelevantMeta: false, slice: null }
  }

  const sigBytes = new Uint8Array(await blob.slice(0, PNG_SIGNATURE.length).arrayBuffer())
  if (!PNG_SIGNATURE.every((byte, idx) => sigBytes[idx] === byte)) {
    return { isPng: false, hasRelevantMeta: false, slice: null }
  }

  const chunks: Uint8Array[] = []
  let hasRelevantMeta = false
  let offset = PNG_SIGNATURE.length
  let chunkCount = 0

  while (offset + 8 <= blob.size && chunkCount < MAX_PNG_CHUNKS) {
    chunkCount += 1
    const headerBuf = await blob.slice(offset, offset + 8).arrayBuffer()
    const headerView = new DataView(headerBuf)
    const length = headerView.getUint32(0, false)
    const headerBytes = new Uint8Array(headerBuf)
    const type = String.fromCharCode(
      headerBytes[4],
      headerBytes[5],
      headerBytes[6],
      headerBytes[7],
    )

    const totalLength = 12 + length
    if (length > 0x7fffffff || offset + totalLength > blob.size) {
      break
    }

    if (PNG_META_TYPES.has(type) && length <= MAX_PNG_META_CHUNK_BYTES) {
      const chunkBytes = new Uint8Array(
        await blob.slice(offset, offset + totalLength).arrayBuffer(),
      )
      chunks.push(chunkBytes)
      if (type === 'eXIf' || type === 'iTXt') {
        hasRelevantMeta = true
      }
    }

    if (type === 'IEND') {
      break
    }

    offset += totalLength
  }

  if (!hasRelevantMeta) {
    return { isPng: true, hasRelevantMeta: false, slice: null }
  }

  let totalBytes = PNG_SIGNATURE.length + PNG_IEND_CHUNK.length
  for (const chunk of chunks) {
    totalBytes += chunk.byteLength
  }

  const combined = new Uint8Array(totalBytes)
  combined.set(PNG_SIGNATURE, 0)
  let cursor = PNG_SIGNATURE.length
  for (const chunk of chunks) {
    combined.set(chunk, cursor)
    cursor += chunk.byteLength
  }
  combined.set(PNG_IEND_CHUNK, cursor)

  return { isPng: true, hasRelevantMeta: true, slice: combined }
}

async function resolveInputForExifr(
  blob: Blob,
  mimeTypeHint?: SupportedMimeType,
): Promise<{ skip: boolean; input: Blob | Uint8Array }> {
  let mimeType = mimeTypeHint
  if (!mimeType) {
    const head = new Uint8Array(await blob.slice(0, 12).arrayBuffer())
    mimeType = detectMimeTypeFromBytes(head) ?? undefined
  }

  if (mimeType === 'image/png') {
    const pngInfo = await extractPngMetadataSlice(blob)
    if (!pngInfo.hasRelevantMeta || !pngInfo.slice) {
      return { skip: true, input: new Uint8Array(0) }
    }
    return { skip: false, input: pngInfo.slice }
  }

  if (typeof FileReader !== 'undefined') {
    return { skip: false, input: blob }
  }

  const sliceEnd = Math.min(blob.size, MAX_JPEG_NODE_SLICE_BYTES)
  const buffer = await blob.slice(0, sliceEnd).arrayBuffer()
  return { skip: false, input: new Uint8Array(buffer) }
}

async function runExifr(
  input: Blob | Uint8Array,
  options: Record<string, unknown>,
): Promise<Record<string, unknown> | undefined> {
  const parser = new Exifr(options)
  await parser.read(input)
  return parser.parse()
}

export async function readExifFromBlob(
  blob: Blob,
  mimeType?: SupportedMimeType,
): Promise<ExifMetadataSummary> {
  try {
    const resolved = await resolveInputForExifr(blob, mimeType)
    if (resolved.skip) {
      return { fieldCount: 0, rawTagCount: 0 }
    }
    const raw = await runExifr(resolved.input, INSPECT_OPTIONS)
    return summarizeExifTags(raw)
  } catch {
    return { fieldCount: 0, rawTagCount: 0 }
  }
}

export interface ExifFieldDisplay {
  key: keyof Messages['exif']['fields']
  label: string
  value: string
}

export function formatWhiteBalanceValue(
  value: number | string,
  labels: Messages['exif']['whiteBalanceValues'],
): string {
  if (typeof value === 'number') {
    if (value === 0) return labels.auto
    if (value === 1) return labels.manual
    return labels.unknown(String(value))
  }
  const normalized = value.trim().toLowerCase()
  if (normalized === '0' || normalized === 'auto') return labels.auto
  if (normalized === '1' || normalized === 'manual') return labels.manual
  return labels.unknown(value)
}

export function formatFlashValue(
  value: number | string,
  exifMessages: Messages['exif'],
): string {
  if (typeof value === 'string') {
    return value
  }

  const labels = exifMessages.flashValues
  if ((value & 0x20) !== 0) {
    return labels.noFunction
  }

  const fired = (value & 0x01) !== 0
  const base = fired ? labels.fired : labels.didNotFire
  const details: string[] = []

  const mode = (value >> 3) & 0x03
  if (mode === 1) {
    details.push(labels.compulsory)
  } else if (mode === 2) {
    details.push(labels.suppressed)
  } else if (mode === 3) {
    details.push(labels.autoMode)
  }

  if ((value & 0x40) !== 0) {
    details.push(labels.redEye)
  }

  const returnBits = (value >> 1) & 0x03
  if (returnBits === 2) {
    details.push(labels.returnNotDetected)
  } else if (returnBits === 3) {
    details.push(labels.returnDetected)
  }

  return exifMessages.formatWithDetails(base, details)
}

export function formatOrientationValue(
  orientation: number,
  exifMessages: Messages['exif'],
): string {
  const key = orientation as 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8
  const base = exifMessages.orientations[key] ?? String(orientation)
  if (orientation !== 1) {
    return `${base} · ${exifMessages.orientationAutoNote}`
  }
  return base
}

export function formatExifFields(
  summary: ExifMetadataSummary,
  exifMessages: Messages['exif'],
  canvasSize?: { width: number; height: number },
): ExifFieldDisplay[] {
  const items: ExifFieldDisplay[] = []
  const labels = exifMessages.fields

  if (summary.camera) {
    items.push({ key: 'camera', label: labels.camera, value: summary.camera })
  }
  if (summary.lens) {
    items.push({ key: 'lens', label: labels.lens, value: summary.lens })
  }
  if (summary.dateTaken) {
    items.push({ key: 'dateTaken', label: labels.dateTaken, value: summary.dateTaken })
  }
  if (summary.artist) {
    items.push({ key: 'artist', label: labels.artist, value: summary.artist })
  }
  if (summary.copyright) {
    items.push({ key: 'copyright', label: labels.copyright, value: summary.copyright })
  }
  if (summary.exposureTimeSeconds !== undefined) {
    items.push({
      key: 'exposureTime',
      label: labels.exposureTime,
      value: formatExposureTime(summary.exposureTimeSeconds),
    })
  }
  if (summary.fNumber !== undefined) {
    items.push({
      key: 'fNumber',
      label: labels.fNumber,
      value: `f/${formatCompactNumber(summary.fNumber, 2)}`,
    })
  }
  if (summary.iso !== undefined) {
    items.push({ key: 'iso', label: labels.iso, value: String(summary.iso) })
  }
  if (summary.focalLengthMm !== undefined) {
    const focalText = formatCompactNumber(summary.focalLengthMm, 1)
    const value =
      summary.focalLength35mm !== undefined &&
      Math.abs(summary.focalLength35mm - summary.focalLengthMm) >= 0.5
        ? exifMessages.focalLength35mm(focalText, summary.focalLength35mm)
        : `${focalText} mm`
    items.push({ key: 'focalLength', label: labels.focalLength, value })
  }
  if (summary.exposureCompensation !== undefined) {
    const comp = summary.exposureCompensation
    const value =
      Math.abs(comp) < 0.005
        ? '0 EV'
        : `${comp > 0 ? '+' : ''}${formatCompactNumber(comp, 2)} EV`
    items.push({
      key: 'exposureCompensation',
      label: labels.exposureCompensation,
      value,
    })
  }
  if (summary.whiteBalance !== undefined) {
    items.push({
      key: 'whiteBalance',
      label: labels.whiteBalance,
      value: formatWhiteBalanceValue(
        summary.whiteBalance,
        exifMessages.whiteBalanceValues,
      ),
    })
  }
  if (summary.flash !== undefined) {
    items.push({
      key: 'flash',
      label: labels.flash,
      value: formatFlashValue(summary.flash, exifMessages),
    })
  }
  if (summary.software) {
    items.push({ key: 'software', label: labels.software, value: summary.software })
  }
  if (summary.orientation !== undefined) {
    items.push({
      key: 'orientation',
      label: labels.orientation,
      value: formatOrientationValue(summary.orientation, exifMessages),
    })
  }
  if (summary.exifWidth !== undefined && summary.exifHeight !== undefined) {
    const sizeText = `${summary.exifWidth} × ${summary.exifHeight}`
    const differsFromCanvas =
      canvasSize !== undefined &&
      (summary.exifWidth !== canvasSize.width ||
        summary.exifHeight !== canvasSize.height)
    const value = differsFromCanvas
      ? `${sizeText} (${exifMessages.exifPreRotationNote})`
      : sizeText
    items.push({
      key: 'exifDimensions',
      label: labels.exifDimensions,
      value,
    })
  }

  return items
}

export async function verifyExportedBlob(
  blob: Blob,
  mimeType?: SupportedMimeType,
): Promise<ExportVerificationResult> {
  try {
    const resolved = await resolveInputForExifr(blob, mimeType)
    if (resolved.skip) {
      return { status: 'clean', fieldCount: 0 }
    }
    const parsed = await runExifr(resolved.input, VERIFY_OPTIONS)
    const fieldCount = countExifMetadataFields(parsed)
    return fieldCount === 0
      ? { status: 'clean', fieldCount: 0 }
      : { status: 'residual', fieldCount }
  } catch {
    return { status: 'unavailable' }
  }
}
