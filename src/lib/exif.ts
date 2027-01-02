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
import 'exifr/src/dicts/iptc-keys.mjs'

import { detectMimeTypeFromBytes } from './files'
import type { Messages } from './i18n'
import type { SupportedMimeType } from './watermark'

const PNG_SIGNATURE = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
const PNG_IEND_CHUNK = new Uint8Array([
  0x00, 0x00, 0x00, 0x00, 0x49, 0x45, 0x4e, 0x44, 0xae, 0x42, 0x60, 0x82,
])
const PNG_XMP_KEYWORD = 'XML:com.adobe.xmp'
const MAX_PNG_CHUNKS = 2048
const MAX_PNG_META_CHUNK_BYTES = 2 * 1024 * 1024
const MAX_PNG_TEXT_CHUNK_BYTES = 512 * 1024
const MAX_PNG_TOTAL_META_BYTES = 4 * 1024 * 1024
const MAX_JPEG_NODE_SLICE_BYTES = 576 * 1024
const MAX_DISPLAY_TEXT_LENGTH = 240

const INSPECT_OPTIONS = {
  tiff: true,
  ifd0: true,
  ifd1: false,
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
  reviveValues: true,
  sanitize: true,
  mergeOutput: true,
  silentErrors: true,
  chunked: true,
  firstChunkSizeBrowser: 65536,
  chunkSize: 65536,
  chunkLimit: 8,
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
  chunkLimit: 8,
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
  location?: string
  description?: string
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

const utf8FatalDecoder =
  typeof TextDecoder !== 'undefined'
    ? new TextDecoder('utf-8', { fatal: true })
    : null
const utf8LenientDecoder =
  typeof TextDecoder !== 'undefined'
    ? new TextDecoder('utf-8', { fatal: false })
    : null
const latin1Decoder =
  typeof TextDecoder !== 'undefined' ? new TextDecoder('latin1') : null

function cleanString(value: unknown): string | undefined {
  if (typeof value !== 'string') {
    return undefined
  }
  const trimmed = value.replace(/\0+/g, ' ').trim()
  return trimmed.length > 0 ? trimmed : undefined
}

function decodeXmlEntities(text: string): string {
  if (!text.includes('&')) {
    return text
  }
  return text.replace(
    /&(amp|lt|gt|quot|apos|#\d+|#x[0-9a-fA-F]+);/g,
    (match, entity: string) => {
      switch (entity) {
        case 'amp':
          return '&'
        case 'lt':
          return '<'
        case 'gt':
          return '>'
        case 'quot':
          return '"'
        case 'apos':
          return "'"
        default: {
          const codePoint = entity.startsWith('#x')
            ? Number.parseInt(entity.slice(2), 16)
            : Number.parseInt(entity.slice(1), 10)
          if (
            Number.isInteger(codePoint) &&
            codePoint >= 0x20 &&
            codePoint <= 0x10ffff
          ) {
            return String.fromCodePoint(codePoint)
          }
          return match
        }
      }
    },
  )
}

function repairLatin1Utf8(text: string): string {
  if (!utf8FatalDecoder) {
    return text
  }
  let hasHighLatin1 = false
  for (let i = 0; i < text.length; i += 1) {
    const code = text.charCodeAt(i)
    if (code > 0xff) {
      return text
    }
    if (code >= 0x80) {
      hasHighLatin1 = true
    }
  }
  if (!hasHighLatin1) {
    return text
  }
  const bytes = new Uint8Array(text.length)
  for (let i = 0; i < text.length; i += 1) {
    bytes[i] = text.charCodeAt(i)
  }
  try {
    return utf8FatalDecoder.decode(bytes)
  } catch {
    return text
  }
}

interface TextExtractOptions {
  decodeXml?: boolean
  repairIptc?: boolean
}

function extractTextValue(
  value: unknown,
  options: TextExtractOptions = {},
): string | undefined {
  if (typeof value === 'string') {
    let text = value
    if (options.repairIptc) {
      text = repairLatin1Utf8(text)
    }
    if (options.decodeXml) {
      text = decodeXmlEntities(text)
    }
    return cleanString(text)
  }

  if (Array.isArray(value)) {
    const altDefault = value.find(
      (item) =>
        isPlainRecord(item) &&
        typeof item.lang === 'string' &&
        item.lang.toLowerCase() === 'x-default' &&
        extractTextValue(item.value, options) !== undefined,
    )
    if (altDefault) {
      return extractTextValue((altDefault as Record<string, unknown>).value, options)
    }

    const parts: string[] = []
    const seen = new Set<string>()
    for (const item of value) {
      const extracted = extractTextValue(item, options)
      if (extracted && !seen.has(extracted)) {
        seen.add(extracted)
        parts.push(extracted)
      }
    }
    return parts.length > 0 ? parts.join(', ') : undefined
  }

  if (isPlainRecord(value) && 'value' in value) {
    return extractTextValue(value.value, options)
  }

  return undefined
}

function truncateText(text: string | undefined, maxLength: number): string | undefined {
  if (!text) {
    return undefined
  }
  if (text.length <= maxLength) {
    return text
  }
  return `${text.slice(0, maxLength - 1).trimEnd()}…`
}

function toFiniteNumber(value: unknown): number | undefined {
  if (typeof value === 'number' && Number.isFinite(value)) {
    return value
  }
  if (typeof value === 'string') {
    const trimmed = value.trim()
    if (!trimmed) {
      return undefined
    }
    if (/^[+-]?\d+(?:\.\d+)?$/.test(trimmed)) {
      const parsed = Number(trimmed)
      return Number.isFinite(parsed) ? parsed : undefined
    }
    const rationalMatch = trimmed.match(
      /^([+-]?\d+(?:\.\d+)?)\s*\/\s*([+-]?\d+(?:\.\d+)?)$/,
    )
    if (rationalMatch) {
      const num = Number(rationalMatch[1])
      const den = Number(rationalMatch[2])
      if (Number.isFinite(num) && Number.isFinite(den) && den !== 0) {
        const quotient = num / den
        return Number.isFinite(quotient) ? quotient : undefined
      }
    }
    return undefined
  }
  if (Array.isArray(value) || ArrayBuffer.isView(value)) {
    const first = (value as ArrayLike<unknown>)[0]
    if (typeof first === 'number' && Number.isFinite(first)) {
      return first
    }
  }
  return undefined
}

function isValidCalendarParts(
  year: number,
  month: number,
  day: number,
  hour = 0,
  minute = 0,
  second = 0,
): boolean {
  return (
    year >= 1800 &&
    year <= 2999 &&
    month >= 1 &&
    month <= 12 &&
    day >= 1 &&
    day <= 31 &&
    hour >= 0 &&
    hour <= 23 &&
    minute >= 0 &&
    minute <= 59 &&
    second >= 0 &&
    second <= 59
  )
}

function formatDateObject(date: Date): string | undefined {
  if (Number.isNaN(date.getTime())) {
    return undefined
  }
  const yyyy = String(date.getFullYear()).padStart(4, '0')
  const mm = String(date.getMonth() + 1).padStart(2, '0')
  const dd = String(date.getDate()).padStart(2, '0')
  const hh = String(date.getHours()).padStart(2, '0')
  const min = String(date.getMinutes()).padStart(2, '0')
  const ss = String(date.getSeconds()).padStart(2, '0')
  return `${yyyy}-${mm}-${dd} ${hh}:${min}:${ss}`
}

const RFC_MONTH_MAP: Record<string, string> = {
  jan: '01',
  feb: '02',
  mar: '03',
  apr: '04',
  may: '05',
  jun: '06',
  jul: '07',
  aug: '08',
  sep: '09',
  oct: '10',
  nov: '11',
  dec: '12',
}

function formatDateValue(value: unknown): string | undefined {
  if (value instanceof Date) {
    return formatDateObject(value)
  }
  const text = extractTextValue(value)
  if (!text) {
    return undefined
  }
  if (/^0{4}[-:]0{2}[-:]0{2}(?:[T ]0{2}:0{2}:0{2})?$/.test(text)) {
    return undefined
  }

  const isoOrExifMatch = text.match(
    /^(\d{4})[-:](\d{2})[-:](\d{2})(?:[T ](\d{2}):(\d{2})(?::(\d{2}))?(?:\.\d+)?(?:Z|[+-]\d{2}:?\d{2})?)?$/i,
  )
  if (isoOrExifMatch) {
    const [, yyyy, mm, dd, hh, min, ss] = isoOrExifMatch
    const hasTime = hh !== undefined && min !== undefined
    if (
      isValidCalendarParts(
        Number(yyyy),
        Number(mm),
        Number(dd),
        hasTime ? Number(hh) : 0,
        hasTime ? Number(min) : 0,
        ss !== undefined ? Number(ss) : 0,
      )
    ) {
      if (hasTime) {
        return `${yyyy}-${mm}-${dd} ${hh}:${min}:${ss ?? '00'}`
      }
      return `${yyyy}-${mm}-${dd}`
    }
  }

  const compactMatch = text.match(/^(\d{4})(\d{2})(\d{2})$/)
  if (compactMatch) {
    const [, yyyy, mm, dd] = compactMatch
    if (isValidCalendarParts(Number(yyyy), Number(mm), Number(dd))) {
      return `${yyyy}-${mm}-${dd}`
    }
  }

  const rfcMatch = text.match(
    /^(?:[A-Za-z]{3},\s*)?(\d{1,2})\s+(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)\s+(\d{4})(?:\s+(\d{2}):(\d{2})(?::(\d{2}))?)?(?:\s+(?:GMT|UTC|[+-]\d{4}|[A-Z]{2,4}))?$/i,
  )
  if (rfcMatch) {
    const [, dayRaw, monthWord, yyyy, hh, min, ss] = rfcMatch
    const mm = RFC_MONTH_MAP[monthWord.toLowerCase()]
    const dd = dayRaw.padStart(2, '0')
    const hasTime = hh !== undefined && min !== undefined
    if (
      mm &&
      isValidCalendarParts(
        Number(yyyy),
        Number(mm),
        Number(dd),
        hasTime ? Number(hh) : 0,
        hasTime ? Number(min) : 0,
        ss !== undefined ? Number(ss) : 0,
      )
    ) {
      if (hasTime) {
        return `${yyyy}-${mm}-${dd} ${hh}:${min}:${ss ?? '00'}`
      }
      return `${yyyy}-${mm}-${dd}`
    }
  }

  return text
}

function formatIptcDateTime(dateRaw: unknown, timeRaw: unknown): string | undefined {
  const formattedDate = formatDateValue(dateRaw)
  if (!formattedDate) {
    return undefined
  }
  if (formattedDate.includes(':')) {
    return formattedDate
  }
  const timeText = extractTextValue(timeRaw)
  if (timeText && /^\d{4}-\d{2}-\d{2}$/.test(formattedDate)) {
    const timeMatch = timeText.match(/^(\d{2})(\d{2})(\d{2})/)
    if (timeMatch) {
      const [, hh, min, ss] = timeMatch
      if (
        Number(hh) <= 23 &&
        Number(min) <= 59 &&
        Number(ss) <= 59
      ) {
        return `${formattedDate} ${hh}:${min}:${ss}`
      }
    }
  }
  return formattedDate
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

function combineLocationParts(parts: Array<string | undefined>): string | undefined {
  const unique: string[] = []
  const seen = new Set<string>()
  for (const part of parts) {
    if (!part) {
      continue
    }
    const normalized = part.toLowerCase()
    if (!seen.has(normalized)) {
      seen.add(normalized)
      unique.push(part)
    }
  }
  return unique.length > 0 ? unique.join(', ') : undefined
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

function normalizeHemisphere(
  raw: unknown,
  kind: 'lat' | 'lon',
): 'N' | 'S' | 'E' | 'W' | undefined {
  const text = extractTextValue(raw)?.toUpperCase()
  if (!text) {
    return undefined
  }
  const ch = text[0]
  if (kind === 'lat' && (ch === 'N' || ch === 'S')) {
    return ch
  }
  if (kind === 'lon' && (ch === 'E' || ch === 'W')) {
    return ch
  }
  return undefined
}

export function parseGpsCoordinateValue(
  value: unknown,
  kind: 'lat' | 'lon',
  refValue?: unknown,
): number | undefined {
  const maxAbs = kind === 'lat' ? 90 : 180
  const negativeHemisphere = kind === 'lat' ? 'S' : 'W'
  const refHemisphere = normalizeHemisphere(refValue, kind)

  if (typeof value === 'number') {
    if (!Number.isFinite(value) || Math.abs(value) > maxAbs) {
      return undefined
    }
    if (refHemisphere) {
      const signed = refHemisphere === negativeHemisphere ? -Math.abs(value) : Math.abs(value)
      return Object.is(signed, -0) ? 0 : signed
    }
    return Object.is(value, -0) ? 0 : value
  }

  if (Array.isArray(value) || ArrayBuffer.isView(value)) {
    const arr = value as ArrayLike<unknown>
    if (arr.length < 2 || arr.length > 3) {
      return undefined
    }
    const deg = toFiniteNumber(arr[0])
    const min = toFiniteNumber(arr[1])
    const sec = arr.length === 3 ? toFiniteNumber(arr[2]) : 0
    if (
      deg === undefined ||
      min === undefined ||
      sec === undefined ||
      deg < 0 ||
      min < 0 ||
      min >= 60 ||
      sec < 0 ||
      sec >= 60
    ) {
      return undefined
    }
    const magnitude = deg + min / 60 + sec / 3600
    if (!Number.isFinite(magnitude) || magnitude > maxAbs) {
      return undefined
    }
    const signed = refHemisphere === negativeHemisphere ? -magnitude : magnitude
    return Object.is(signed, -0) ? 0 : signed
  }

  const rawText = extractTextValue(value)
  if (!rawText) {
    return undefined
  }

  let body = rawText.trim()
  let explicitHemisphere: 'N' | 'S' | 'E' | 'W' | undefined

  const trailingHemi = body.match(/([NSEW])$/i)
  if (trailingHemi) {
    const hemi = trailingHemi[1].toUpperCase()
    if (
      (kind === 'lat' && hemi !== 'N' && hemi !== 'S') ||
      (kind === 'lon' && hemi !== 'E' && hemi !== 'W')
    ) {
      return undefined
    }
    explicitHemisphere = hemi as 'N' | 'S' | 'E' | 'W'
    body = body.slice(0, -1).trim()
  } else {
    const leadingHemi = body.match(/^([NSEW])\s+/i)
    if (leadingHemi) {
      const hemi = leadingHemi[1].toUpperCase()
      if (
        (kind === 'lat' && hemi !== 'N' && hemi !== 'S') ||
        (kind === 'lon' && hemi !== 'E' && hemi !== 'W')
      ) {
        return undefined
      }
      explicitHemisphere = hemi as 'N' | 'S' | 'E' | 'W'
      body = body.slice(leadingHemi[0].length).trim()
    }
  }

  let hasLeadingMinus = false
  if (body.startsWith('-')) {
    if (explicitHemisphere) {
      return undefined
    }
    hasLeadingMinus = true
    body = body.slice(1).trim()
  } else if (body.startsWith('+')) {
    body = body.slice(1).trim()
  }

  let magnitude: number | undefined

  const commaMatch = body.match(
    /^(\d{1,3})\s*,\s*(\d{1,2}(?:\.\d+)?)(?:\s*,\s*(\d{1,2}(?:\.\d+)?))?$/,
  )
  if (commaMatch) {
    const deg = Number(commaMatch[1])
    const min = Number(commaMatch[2])
    const sec = commaMatch[3] !== undefined ? Number(commaMatch[3]) : 0
    const secPresent = commaMatch[3] !== undefined
    if (
      Number.isInteger(deg) &&
      Number.isFinite(min) &&
      Number.isFinite(sec) &&
      min >= 0 &&
      min < 60 &&
      sec >= 0 &&
      sec < 60 &&
      (!secPresent || Number.isInteger(min))
    ) {
      magnitude = deg + min / 60 + sec / 3600
    }
  } else {
    const dmsSymbolMatch = body.match(
      /^(\d{1,3})\s*(?:°|deg|d)\s*(\d{1,2}(?:\.\d+)?)\s*(?:'|′|m)?(?:\s*(\d{1,2}(?:\.\d+)?)\s*(?:"|″|s)?)?$/i,
    )
    if (dmsSymbolMatch) {
      const deg = Number(dmsSymbolMatch[1])
      const min = Number(dmsSymbolMatch[2])
      const sec = dmsSymbolMatch[3] !== undefined ? Number(dmsSymbolMatch[3]) : 0
      const secPresent = dmsSymbolMatch[3] !== undefined
      if (
        Number.isInteger(deg) &&
        Number.isFinite(min) &&
        Number.isFinite(sec) &&
        min >= 0 &&
        min < 60 &&
        sec >= 0 &&
        sec < 60 &&
        (!secPresent || Number.isInteger(min))
      ) {
        magnitude = deg + min / 60 + sec / 3600
      }
    } else {
      const decimalMatch = body.match(/^(\d{1,3}(?:\.\d+)?)\s*°?$/)
      if (decimalMatch) {
        const deg = Number(decimalMatch[1])
        if (Number.isFinite(deg)) {
          magnitude = deg
        }
      }
    }
  }

  if (magnitude === undefined || !Number.isFinite(magnitude) || magnitude > maxAbs) {
    return undefined
  }

  const effectiveHemisphere = explicitHemisphere ?? refHemisphere
  let signed: number
  if (effectiveHemisphere) {
    signed = effectiveHemisphere === negativeHemisphere ? -magnitude : magnitude
  } else {
    signed = hasLeadingMinus ? -magnitude : magnitude
  }

  return Object.is(signed, -0) ? 0 : signed
}

function parseAltitudeMeters(altRaw: unknown, altRefRaw: unknown): number | undefined {
  const alt = toFiniteNumber(altRaw)
  if (alt === undefined) {
    return undefined
  }
  const altRefNum = toFiniteNumber(altRefRaw)
  if (altRefNum === 1) {
    return -Math.abs(alt)
  }
  if (typeof altRefRaw === 'string' && altRefRaw.toLowerCase().includes('below')) {
    return -Math.abs(alt)
  }
  return alt
}

const DERIVED_GPS_KEYS = new Set(['latitude', 'longitude'])
const NON_METADATA_KEYS = new Set(['errors', 'xmlns'])

const SEMANTIC_ALIAS_GROUP: Record<string, string> = {
  Artist: 'author',
  XPAuthor: 'author',
  creator: 'author',
  Byline: 'author',
  'By-line': 'author',
  Author: 'author',

  Copyright: 'copyright',
  rights: 'copyright',
  CopyrightNotice: 'copyright',

  Software: 'software',
  CreatorTool: 'software',
  OriginatingProgram: 'software',

  ImageDescription: 'description',
  description: 'description',
  Caption: 'description',
  Description: 'description',
  Comment: 'description',
  XPComment: 'description',

  DocumentName: 'title',
  title: 'title',
  Title: 'title',
  Headline: 'title',
  ObjectName: 'title',
  XPTitle: 'title',

  State: 'state',
  'Province-State': 'state',
  Country: 'country',
  'Country-PrimaryLocationName': 'country',
}

function hasMeaningfulTagValue(value: unknown): boolean {
  if (value === undefined || value === null) {
    return false
  }
  if (typeof value === 'string') {
    return cleanString(value) !== undefined
  }
  if (Array.isArray(value)) {
    return value.some((item) => hasMeaningfulTagValue(item))
  }
  if (ArrayBuffer.isView(value)) {
    return value.byteLength > 0
  }
  if (value instanceof Date) {
    return !Number.isNaN(value.getTime())
  }
  if (isPlainRecord(value)) {
    return Object.values(value).some((nested) => hasMeaningfulTagValue(nested))
  }
  return true
}

function normalizeTagFingerprint(key: string, value: unknown): string | undefined {
  if (
    key === 'DateTimeOriginal' ||
    key === 'CreateDate' ||
    key === 'DateCreated' ||
    key === 'Creation Time' ||
    key === 'CreationTime'
  ) {
    const formatted = formatDateValue(value)
    return formatted ? formatted.toLowerCase() : undefined
  }
  const text = extractTextValue(value, { decodeXml: true, repairIptc: true })
  if (text) {
    return text.replace(/\s+/g, ' ').trim().toLowerCase()
  }
  if (typeof value === 'number' && Number.isFinite(value)) {
    return String(value)
  }
  return undefined
}

export function countRawExifTags(
  raw: Record<string, unknown> | undefined,
): number {
  if (!isPlainRecord(raw)) {
    return 0
  }

  const hasRawGpsCoords =
    raw.GPSLatitude !== undefined || raw.GPSLongitude !== undefined
  const seenSemanticValues = new Map<string, Set<string>>()
  const seenDateTimes = new Set<string>()
  let count = 0

  for (const [key, value] of Object.entries(raw)) {
    if (NON_METADATA_KEYS.has(key) || !hasMeaningfulTagValue(value)) {
      continue
    }
    if (hasRawGpsCoords && DERIVED_GPS_KEYS.has(key)) {
      continue
    }

    if (key === 'DateTimeOriginal' || key === 'CreateDate') {
      const dateFp = normalizeTagFingerprint(key, value)
      if (dateFp) {
        seenDateTimes.add(dateFp)
      }
    } else if (
      key === 'DateCreated' ||
      key === 'Creation Time' ||
      key === 'CreationTime'
    ) {
      const dateFp = normalizeTagFingerprint(key, value)
      if (dateFp && seenDateTimes.has(dateFp)) {
        continue
      }
    }

    const semanticGroup = SEMANTIC_ALIAS_GROUP[key]
    if (semanticGroup) {
      const fp = normalizeTagFingerprint(key, value)
      if (fp) {
        let seen = seenSemanticValues.get(semanticGroup)
        if (!seen) {
          seen = new Set<string>()
          seenSemanticValues.set(semanticGroup, seen)
        }
        if (seen.has(fp)) {
          continue
        }
        seen.add(fp)
      }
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

  const camera = combineCameraName(
    extractTextValue(raw.Make, { decodeXml: true }),
    extractTextValue(raw.Model, { decodeXml: true }),
  )
  const lens =
    extractTextValue(raw.LensModel, { decodeXml: true }) ??
    extractTextValue(raw.Lens, { decodeXml: true })
  const dateTaken =
    formatDateValue(raw.DateTimeOriginal) ??
    formatDateValue(raw.CreateDate) ??
    formatIptcDateTime(raw.DateCreated, raw.TimeCreated) ??
    formatDateValue(raw.DateCreated) ??
    formatDateValue(raw.ModifyDate) ??
    formatDateValue(raw.DateTime) ??
    formatDateValue(raw['Creation Time']) ??
    formatDateValue(raw.CreationTime)
  const artist =
    extractTextValue(raw.Artist) ??
    extractTextValue(raw.XPAuthor) ??
    extractTextValue(raw.creator, { decodeXml: true }) ??
    extractTextValue(raw.Byline, { repairIptc: true }) ??
    extractTextValue(raw['By-line'], { repairIptc: true }) ??
    extractTextValue(raw.Author)
  const copyright =
    extractTextValue(raw.Copyright) ??
    extractTextValue(raw.rights, { decodeXml: true }) ??
    extractTextValue(raw.CopyrightNotice, { repairIptc: true })

  const location = combineLocationParts([
    extractTextValue(raw.Sublocation, { decodeXml: true, repairIptc: true }) ??
      extractTextValue(raw.Location, { decodeXml: true }) ??
      extractTextValue(raw.ContentLocationName, { repairIptc: true }),
    extractTextValue(raw.City, { decodeXml: true, repairIptc: true }),
    extractTextValue(raw.State, { decodeXml: true, repairIptc: true }) ??
      extractTextValue(raw['Province-State'], { repairIptc: true }),
    extractTextValue(raw.Country, { decodeXml: true, repairIptc: true }) ??
      extractTextValue(raw['Country-PrimaryLocationName'], { repairIptc: true }) ??
      extractTextValue(raw.CountryCode, { decodeXml: true, repairIptc: true }),
  ])

  const description = truncateText(
    extractTextValue(raw.ImageDescription) ??
      extractTextValue(raw.description, { decodeXml: true }) ??
      extractTextValue(raw.Caption, { repairIptc: true }) ??
      extractTextValue(raw.Description) ??
      extractTextValue(raw.Comment) ??
      extractTextValue(raw.XPComment) ??
      extractTextValue(raw.title, { decodeXml: true }) ??
      extractTextValue(raw.Title) ??
      extractTextValue(raw.Headline, { repairIptc: true }) ??
      extractTextValue(raw.ObjectName, { repairIptc: true }),
    MAX_DISPLAY_TEXT_LENGTH,
  )

  const exposureRaw = toFiniteNumber(raw.ExposureTime)
  const exposureTimeSeconds =
    exposureRaw !== undefined && exposureRaw > 0 ? exposureRaw : undefined

  const fNumberRaw = toFiniteNumber(raw.FNumber)
  const fNumber =
    fNumberRaw !== undefined && fNumberRaw > 0 ? fNumberRaw : undefined

  const isoRaw = toFiniteNumber(
    raw.ISO ?? raw.ISOSpeed ?? raw.RecommendedExposureIndex ?? raw.ISOSpeedRatings,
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

  const software =
    extractTextValue(raw.Software) ??
    extractTextValue(raw.CreatorTool, { decodeXml: true }) ??
    extractTextValue(raw.OriginatingProgram, { repairIptc: true })

  const orientationRaw = toFiniteNumber(raw.Orientation)
  const orientation =
    orientationRaw !== undefined &&
    orientationRaw >= 1 &&
    orientationRaw <= 8 &&
    Number.isInteger(orientationRaw)
      ? orientationRaw
      : undefined

  const exifWidthRaw = toFiniteNumber(
    raw.ExifImageWidth ?? raw.ImageWidth ?? raw.PixelXDimension,
  )
  const exifHeightRaw = toFiniteNumber(
    raw.ExifImageHeight ?? raw.ImageHeight ?? raw.PixelYDimension,
  )
  const exifWidth =
    exifWidthRaw !== undefined && exifWidthRaw > 0
      ? Math.round(exifWidthRaw)
      : undefined
  const exifHeight =
    exifHeightRaw !== undefined && exifHeightRaw > 0
      ? Math.round(exifHeightRaw)
      : undefined

  let lat = toFiniteNumber(raw.latitude)
  let lon = toFiniteNumber(raw.longitude)
  if (
    lat === undefined ||
    lon === undefined ||
    Math.abs(lat) > 90 ||
    Math.abs(lon) > 180
  ) {
    lat = parseGpsCoordinateValue(raw.GPSLatitude, 'lat', raw.GPSLatitudeRef)
    lon = parseGpsCoordinateValue(raw.GPSLongitude, 'lon', raw.GPSLongitudeRef)
  }

  let gps: ExifGpsData | undefined
  if (
    lat !== undefined &&
    lon !== undefined &&
    Math.abs(lat) <= 90 &&
    Math.abs(lon) <= 180
  ) {
    const altitudeMeters = parseAltitudeMeters(raw.GPSAltitude, raw.GPSAltitudeRef)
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
  if (location) fieldCount += 1
  if (description) fieldCount += 1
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
    location,
    description,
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

function decodeLatin1Bytes(bytes: Uint8Array): string {
  if (latin1Decoder) {
    return latin1Decoder.decode(bytes)
  }
  let out = ''
  for (let i = 0; i < bytes.length; i += 1) {
    out += String.fromCharCode(bytes[i])
  }
  return out
}

function decodePngTextBytes(bytes: Uint8Array, preferUtf8 = false): string {
  if (bytes.length === 0) {
    return ''
  }
  if (utf8FatalDecoder) {
    try {
      return utf8FatalDecoder.decode(bytes)
    } catch {
      if (preferUtf8 && utf8LenientDecoder) {
        return utf8LenientDecoder.decode(bytes)
      }
      return decodeLatin1Bytes(bytes)
    }
  }
  return decodeLatin1Bytes(bytes)
}

async function inflateDeflateBytes(
  compressed: Uint8Array,
  maxOutputBytes: number,
): Promise<Uint8Array | null> {
  if (typeof DecompressionStream !== 'function' || compressed.byteLength === 0) {
    return null
  }
  try {
    const stream = new Blob([new Uint8Array(compressed)])
      .stream()
      .pipeThrough(new DecompressionStream('deflate'))
    const reader = stream.getReader()
    const chunks: Uint8Array[] = []
    let total = 0

    while (true) {
      const { value, done } = await reader.read()
      if (done) {
        break
      }
      if (value) {
        total += value.byteLength
        if (total > maxOutputBytes) {
          await reader.cancel().catch(() => {})
          return null
        }
        chunks.push(value)
      }
    }

    const combined = new Uint8Array(total)
    let cursor = 0
    for (const chunk of chunks) {
      combined.set(chunk, cursor)
      cursor += chunk.byteLength
    }
    return combined
  } catch {
    return null
  }
}

function buildPngChunkBytes(type: string, data: Uint8Array): Uint8Array {
  const chunk = new Uint8Array(12 + data.length)
  const view = new DataView(chunk.buffer)
  view.setUint32(0, data.length, false)
  for (let i = 0; i < 4; i += 1) {
    chunk[4 + i] = type.charCodeAt(i)
  }
  chunk.set(data, 8)
  return chunk
}

function buildSyntheticUncompressedItxtChunk(
  keyword: string,
  textBytes: Uint8Array,
): Uint8Array {
  const prefix = new TextEncoder().encode(`${keyword}\0\0\0\0\0`)
  const data = new Uint8Array(prefix.length + textBytes.length)
  data.set(prefix, 0)
  data.set(textBytes, prefix.length)
  return buildPngChunkBytes('iTXt', data)
}

interface PngMetadataInspection {
  isPng: boolean
  exifrSlice: Uint8Array | null
  textTags: Record<string, string>
}

async function inspectPngMetadata(blob: Blob): Promise<PngMetadataInspection> {
  if (blob.size < PNG_SIGNATURE.length) {
    return { isPng: false, exifrSlice: null, textTags: {} }
  }

  const sigBytes = new Uint8Array(
    await blob.slice(0, PNG_SIGNATURE.length).arrayBuffer(),
  )
  if (!PNG_SIGNATURE.every((byte, idx) => sigBytes[idx] === byte)) {
    return { isPng: false, exifrSlice: null, textTags: {} }
  }

  const exifrChunks: Uint8Array[] = []
  let hasExifrPayload = false
  let ihdrChunk: Uint8Array | null = null
  const textTags: Record<string, string> = {}
  let offset = PNG_SIGNATURE.length
  let chunkCount = 0
  let totalMetaBytes = 0

  const recordTextTag = (keywordRaw: string, valueRaw: string) => {
    const keyword = cleanString(keywordRaw)
    const value = cleanString(valueRaw)
    if (!keyword || !value) {
      return
    }
    const existing = textTags[keyword]
    if (!existing) {
      textTags[keyword] = value
    } else if (existing !== value) {
      textTags[keyword] = `${existing}; ${value}`
    }
  }

  while (offset + 8 <= blob.size && chunkCount < MAX_PNG_CHUNKS) {
    chunkCount += 1
    const headerBuf = await blob.slice(offset, offset + 8).arrayBuffer()
    if (headerBuf.byteLength < 8) {
      break
    }
    const headerView = new DataView(headerBuf)
    const length = headerView.getUint32(0, false)
    const headerBytes = new Uint8Array(headerBuf)
    const type = String.fromCharCode(
      headerBytes[4],
      headerBytes[5],
      headerBytes[6],
      headerBytes[7],
    )

    if (length > 0x7fffffff || length > blob.size - offset - 12) {
      break
    }
    const totalLength = 12 + length

    if (type === 'IHDR' && length === 13 && !ihdrChunk) {
      ihdrChunk = new Uint8Array(
        await blob.slice(offset, offset + totalLength).arrayBuffer(),
      )
    } else if (
      type === 'eXIf' &&
      length > 0 &&
      length <= MAX_PNG_META_CHUNK_BYTES &&
      totalMetaBytes + length <= MAX_PNG_TOTAL_META_BYTES
    ) {
      totalMetaBytes += length
      const chunkBytes = new Uint8Array(
        await blob.slice(offset, offset + totalLength).arrayBuffer(),
      )
      exifrChunks.push(chunkBytes)
      hasExifrPayload = true
    } else if (
      type === 'iTXt' &&
      length > 0 &&
      length <= MAX_PNG_META_CHUNK_BYTES &&
      totalMetaBytes + length <= MAX_PNG_TOTAL_META_BYTES
    ) {
      totalMetaBytes += length
      const chunkBytes = new Uint8Array(
        await blob.slice(offset, offset + totalLength).arrayBuffer(),
      )
      const payload = chunkBytes.subarray(8, 8 + length)
      const keywordEnd = payload.indexOf(0)
      if (keywordEnd > 0 && keywordEnd <= 79 && keywordEnd + 3 <= payload.length) {
        const keyword = decodeLatin1Bytes(payload.subarray(0, keywordEnd))
        const compressionFlag = payload[keywordEnd + 1]
        const compressionMethod = payload[keywordEnd + 2]
        const langEnd = payload.indexOf(0, keywordEnd + 3)
        const transKwEnd = langEnd !== -1 ? payload.indexOf(0, langEnd + 1) : -1

        if (transKwEnd !== -1) {
          const textBytes = payload.subarray(transKwEnd + 1)
          if (keyword === PNG_XMP_KEYWORD) {
            if (compressionFlag === 0) {
              exifrChunks.push(chunkBytes)
              hasExifrPayload = true
            } else if (compressionFlag === 1 && compressionMethod === 0) {
              const inflated = await inflateDeflateBytes(
                textBytes,
                MAX_PNG_META_CHUNK_BYTES,
              )
              if (inflated && inflated.byteLength > 0) {
                exifrChunks.push(
                  buildSyntheticUncompressedItxtChunk(keyword, inflated),
                )
                hasExifrPayload = true
              }
            }
          } else if (textBytes.byteLength <= MAX_PNG_TEXT_CHUNK_BYTES) {
            if (compressionFlag === 0) {
              recordTextTag(keyword, decodePngTextBytes(textBytes, true))
            } else if (compressionFlag === 1 && compressionMethod === 0) {
              const inflated = await inflateDeflateBytes(
                textBytes,
                MAX_PNG_TEXT_CHUNK_BYTES,
              )
              if (inflated) {
                recordTextTag(keyword, decodePngTextBytes(inflated, true))
              }
            }
          }
        }
      }
    } else if (
      type === 'tEXt' &&
      length > 0 &&
      length <= MAX_PNG_TEXT_CHUNK_BYTES &&
      totalMetaBytes + length <= MAX_PNG_TOTAL_META_BYTES
    ) {
      totalMetaBytes += length
      const payload = new Uint8Array(
        await blob.slice(offset + 8, offset + 8 + length).arrayBuffer(),
      )
      const nullIdx = payload.indexOf(0)
      if (nullIdx > 0 && nullIdx <= 79) {
        const keyword = decodeLatin1Bytes(payload.subarray(0, nullIdx))
        const value = decodePngTextBytes(payload.subarray(nullIdx + 1), false)
        recordTextTag(keyword, value)
      }
    } else if (
      type === 'zTXt' &&
      length > 0 &&
      length <= MAX_PNG_TEXT_CHUNK_BYTES &&
      totalMetaBytes + length <= MAX_PNG_TOTAL_META_BYTES
    ) {
      totalMetaBytes += length
      const payload = new Uint8Array(
        await blob.slice(offset + 8, offset + 8 + length).arrayBuffer(),
      )
      const nullIdx = payload.indexOf(0)
      if (
        nullIdx > 0 &&
        nullIdx <= 79 &&
        nullIdx + 2 <= payload.length &&
        payload[nullIdx + 1] === 0
      ) {
        const keyword = decodeLatin1Bytes(payload.subarray(0, nullIdx))
        const inflated = await inflateDeflateBytes(
          payload.subarray(nullIdx + 2),
          MAX_PNG_TEXT_CHUNK_BYTES,
        )
        if (inflated) {
          recordTextTag(keyword, decodePngTextBytes(inflated, false))
        }
      }
    }

    if (type === 'IEND') {
      break
    }

    offset += totalLength
  }

  if (!hasExifrPayload) {
    return { isPng: true, exifrSlice: null, textTags }
  }

  const orderedChunks = ihdrChunk ? [ihdrChunk, ...exifrChunks] : exifrChunks
  let totalBytes = PNG_SIGNATURE.length + PNG_IEND_CHUNK.length
  for (const chunk of orderedChunks) {
    totalBytes += chunk.byteLength
  }

  const combined = new Uint8Array(totalBytes)
  combined.set(PNG_SIGNATURE, 0)
  let cursor = PNG_SIGNATURE.length
  for (const chunk of orderedChunks) {
    combined.set(chunk, cursor)
    cursor += chunk.byteLength
  }
  combined.set(PNG_IEND_CHUNK, cursor)

  return { isPng: true, exifrSlice: combined, textTags }
}

async function resolveNonPngInputForExifr(
  blob: Blob,
): Promise<Blob | Uint8Array> {
  if (typeof FileReader !== 'undefined') {
    return blob
  }

  const sliceEnd = Math.min(blob.size, MAX_JPEG_NODE_SLICE_BYTES)
  const buffer = await blob.slice(0, sliceEnd).arrayBuffer()
  return new Uint8Array(buffer)
}

async function detectBlobMimeType(
  blob: Blob,
  mimeTypeHint?: SupportedMimeType,
): Promise<SupportedMimeType | undefined> {
  if (mimeTypeHint) {
    return mimeTypeHint
  }
  const head = new Uint8Array(await blob.slice(0, 12).arrayBuffer())
  return detectMimeTypeFromBytes(head) ?? undefined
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
    const resolvedMime = await detectBlobMimeType(blob, mimeType)

    if (resolvedMime === 'image/png') {
      const pngInfo = await inspectPngMetadata(blob)
      const hasTextTags = Object.keys(pngInfo.textTags).length > 0
      if (!pngInfo.exifrSlice && !hasTextTags) {
        return { fieldCount: 0, rawTagCount: 0 }
      }
      const exifrRaw = pngInfo.exifrSlice
        ? await runExifr(pngInfo.exifrSlice, INSPECT_OPTIONS)
        : undefined
      const mergedRaw: Record<string, unknown> = { ...pngInfo.textTags }
      if (exifrRaw) {
        for (const [key, value] of Object.entries(exifrRaw)) {
          if (key !== 'errors' && hasMeaningfulTagValue(value)) {
            mergedRaw[key] = value
          }
        }
      }
      return summarizeExifTags(mergedRaw)
    }

    const input = await resolveNonPngInputForExifr(blob)
    const raw = await runExifr(input, INSPECT_OPTIONS)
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
  if (summary.location) {
    items.push({ key: 'location', label: labels.location, value: summary.location })
  }
  if (summary.description) {
    items.push({
      key: 'description',
      label: labels.description,
      value: summary.description,
    })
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
    const resolvedMime = await detectBlobMimeType(blob, mimeType)

    if (resolvedMime === 'image/png') {
      const pngInfo = await inspectPngMetadata(blob)
      const pngTextCount = Object.keys(pngInfo.textTags).length
      const exifrParsed = pngInfo.exifrSlice
        ? await runExifr(pngInfo.exifrSlice, VERIFY_OPTIONS)
        : undefined
      const fieldCount = countExifMetadataFields(exifrParsed) + pngTextCount
      return fieldCount === 0
        ? { status: 'clean', fieldCount: 0 }
        : { status: 'residual', fieldCount }
    }

    const input = await resolveNonPngInputForExifr(blob)
    const parsed = await runExifr(input, VERIFY_OPTIONS)
    const fieldCount = countExifMetadataFields(parsed)
    return fieldCount === 0
      ? { status: 'clean', fieldCount: 0 }
      : { status: 'residual', fieldCount }
  } catch {
    return { status: 'unavailable' }
  }
}
