import { describe, expect, it } from 'vitest'

import {
  countExifMetadataFields,
  countRawExifTags,
  formatDmsCoordinate,
  formatExifFields,
  formatExposureTime,
  readExifFromBlob,
  summarizeExifTags,
  verifyExportedBlob,
} from './exif'
import { MESSAGES } from './i18n'

function buildSampleTiffPayload(): Uint8Array<ArrayBuffer> {
  // Little-endian TIFF payload with IFD0, ExifIFD, and GPSIFD.
  const buf = new ArrayBuffer(1024)
  const view = new DataView(buf)
  const bytes = new Uint8Array(buf)

  let dataCursor = 512
  function writeAscii(text: string): { offset: number; count: number } {
    const offset = dataCursor
    for (let i = 0; i < text.length; i += 1) {
      bytes[dataCursor++] = text.charCodeAt(i)
    }
    bytes[dataCursor++] = 0
    return { offset, count: text.length + 1 }
  }

  function writeRational(num: number, den: number): number {
    const offset = dataCursor
    view.setUint32(dataCursor, num, true)
    view.setUint32(dataCursor + 4, den, true)
    dataCursor += 8
    return offset
  }

  function writeSRational(num: number, den: number): number {
    const offset = dataCursor
    view.setInt32(dataCursor, num, true)
    view.setInt32(dataCursor + 4, den, true)
    dataCursor += 8
    return offset
  }

  function writeRationals(pairs: Array<[number, number]>): number {
    const offset = dataCursor
    for (const [num, den] of pairs) {
      view.setUint32(dataCursor, num, true)
      view.setUint32(dataCursor + 4, den, true)
      dataCursor += 8
    }
    return offset
  }

  function writeEntry(
    offset: number,
    tag: number,
    type: number,
    count: number,
    valueOrOffset: number,
  ) {
    view.setUint16(offset, tag, true)
    view.setUint16(offset + 2, type, true)
    view.setUint32(offset + 4, count, true)
    view.setUint32(offset + 8, valueOrOffset, true)
  }

  // TIFF Header: II, 42, IFD0 at 8
  bytes[0] = 0x49
  bytes[1] = 0x49
  view.setUint16(2, 42, true)
  view.setUint32(4, 8, true)

  const ifd0Offset = 8
  const ifd0Entries = 6
  const exifIfdOffset = 140
  const gpsIfdOffset = 320

  const make = writeAscii('Canon')
  const model = writeAscii('Canon EOS R5')
  const software = writeAscii('MooCam 1.0')
  const dateOriginal = writeAscii('2025:05:01 14:30:05')
  const lensModel = writeAscii('RF50mm F1.8 STM')

  const exposureOffset = writeRational(1, 250)
  const fNumberOffset = writeRational(28, 10)
  const focalOffset = writeRational(50, 1)
  const evOffset = writeSRational(-5, 10)
  const latOffset = writeRationals([
    [31, 1],
    [13, 1],
    [4950, 100],
  ])
  const lonOffset = writeRationals([
    [121, 1],
    [28, 1],
    [2532, 100],
  ])
  const altOffset = writeRational(155, 10)

  // IFD0
  view.setUint16(ifd0Offset, ifd0Entries, true)
  let p = ifd0Offset + 2
  writeEntry(p, 0x010f, 2, make.count, make.offset) // Make
  p += 12
  writeEntry(p, 0x0110, 2, model.count, model.offset) // Model
  p += 12
  view.setUint16(p, 0x0112, true) // Orientation = 6
  view.setUint16(p + 2, 3, true)
  view.setUint32(p + 4, 1, true)
  view.setUint16(p + 8, 6, true)
  p += 12
  writeEntry(p, 0x0131, 2, software.count, software.offset) // Software
  p += 12
  writeEntry(p, 0x8769, 4, 1, exifIfdOffset) // ExifIFD
  p += 12
  writeEntry(p, 0x8825, 4, 1, gpsIfdOffset) // GpsIFD
  p += 12
  view.setUint32(p, 0, true)

  // ExifIFD
  const exifEntries = 11
  view.setUint16(exifIfdOffset, exifEntries, true)
  p = exifIfdOffset + 2
  writeEntry(p, 0x829a, 5, 1, exposureOffset) // ExposureTime 1/250
  p += 12
  writeEntry(p, 0x829d, 5, 1, fNumberOffset) // FNumber 2.8
  p += 12
  view.setUint16(p, 0x8827, true) // ISO 400
  view.setUint16(p + 2, 3, true)
  view.setUint32(p + 4, 1, true)
  view.setUint16(p + 8, 400, true)
  p += 12
  writeEntry(p, 0x9003, 2, dateOriginal.count, dateOriginal.offset) // DateTimeOriginal
  p += 12
  writeEntry(p, 0x9204, 10, 1, evOffset) // ExposureCompensation -0.5
  p += 12
  view.setUint16(p, 0x9209, true) // Flash 0x10 (did not fire, compulsory off)
  view.setUint16(p + 2, 3, true)
  view.setUint32(p + 4, 1, true)
  view.setUint16(p + 8, 0x10, true)
  p += 12
  writeEntry(p, 0x920a, 5, 1, focalOffset) // FocalLength 50mm
  p += 12
  writeEntry(p, 0xa002, 4, 1, 4000) // ExifImageWidth
  p += 12
  writeEntry(p, 0xa003, 4, 1, 3000) // ExifImageHeight
  p += 12
  view.setUint16(p, 0xa403, true) // WhiteBalance 0 (Auto)
  view.setUint16(p + 2, 3, true)
  view.setUint32(p + 4, 1, true)
  view.setUint16(p + 8, 0, true)
  p += 12
  writeEntry(p, 0xa434, 2, lensModel.count, lensModel.offset) // LensModel
  p += 12
  view.setUint32(p, 0, true)

  // GpsIFD
  const gpsEntries = 6
  view.setUint16(gpsIfdOffset, gpsEntries, true)
  p = gpsIfdOffset + 2
  view.setUint16(p, 0x0001, true) // GPSLatitudeRef 'N'
  view.setUint16(p + 2, 2, true)
  view.setUint32(p + 4, 2, true)
  bytes[p + 8] = 'N'.charCodeAt(0)
  bytes[p + 9] = 0
  p += 12
  writeEntry(p, 0x0002, 5, 3, latOffset) // GPSLatitude
  p += 12
  view.setUint16(p, 0x0003, true) // GPSLongitudeRef 'E'
  view.setUint16(p + 2, 2, true)
  view.setUint32(p + 4, 2, true)
  bytes[p + 8] = 'E'.charCodeAt(0)
  bytes[p + 9] = 0
  p += 12
  writeEntry(p, 0x0004, 5, 3, lonOffset) // GPSLongitude
  p += 12
  view.setUint16(p, 0x0005, true) // GPSAltitudeRef 0 (above sea level)
  view.setUint16(p + 2, 1, true)
  view.setUint32(p + 4, 1, true)
  bytes[p + 8] = 0
  p += 12
  writeEntry(p, 0x0006, 5, 1, altOffset) // GPSAltitude 15.5
  p += 12
  view.setUint32(p, 0, true)

  return new Uint8Array(buf, 0, dataCursor)
}

function buildJpegWithApp1(tiffPayload: Uint8Array): Uint8Array<ArrayBuffer> {
  const exifHeader = new Uint8Array([0x45, 0x78, 0x69, 0x66, 0x00, 0x00]) // Exif\0\0
  const segmentLength = 2 + exifHeader.length + tiffPayload.length
  const out = new Uint8Array(2 + 2 + segmentLength + 2)
  out[0] = 0xff
  out[1] = 0xd8
  out[2] = 0xff
  out[3] = 0xe1
  out[4] = (segmentLength >> 8) & 0xff
  out[5] = segmentLength & 0xff
  out.set(exifHeader, 6)
  out.set(tiffPayload, 6 + exifHeader.length)
  out[out.length - 2] = 0xff
  out[out.length - 1] = 0xd9
  return out
}

function makePngChunk(type: string, data: Uint8Array): Uint8Array<ArrayBuffer> {
  const chunk = new Uint8Array(12 + data.length)
  const view = new DataView(chunk.buffer)
  view.setUint32(0, data.length, false)
  for (let i = 0; i < 4; i += 1) {
    chunk[4 + i] = type.charCodeAt(i)
  }
  chunk.set(data, 8)
  // Zero CRC is accepted by metadata parsers
  return chunk
}

function buildPngFromChunks(chunks: Uint8Array[]): Uint8Array<ArrayBuffer> {
  const sig = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
  const ihdrData = new Uint8Array(13)
  const ihdrView = new DataView(ihdrData.buffer)
  ihdrView.setUint32(0, 3000, false)
  ihdrView.setUint32(4, 4000, false)
  ihdrData[8] = 8
  ihdrData[9] = 2
  const ihdr = makePngChunk('IHDR', ihdrData)
  const iend = makePngChunk('IEND', new Uint8Array(0))

  const all = [sig, ihdr, ...chunks, iend]
  const total = all.reduce((sum, item) => sum + item.length, 0)
  const out = new Uint8Array(total)
  let offset = 0
  for (const part of all) {
    out.set(part, offset)
    offset += part.length
  }
  return out
}

function buildFourTagIfd0TiffPayload(): Uint8Array<ArrayBuffer> {
  // IFD0-only TIFF with Make, Model, DateTime (0x0132), and Artist (0x013b).
  const buf = new ArrayBuffer(512)
  const view = new DataView(buf)
  const bytes = new Uint8Array(buf)

  let dataCursor = 128
  function writeAscii(text: string): { offset: number; count: number } {
    const offset = dataCursor
    for (let i = 0; i < text.length; i += 1) {
      bytes[dataCursor++] = text.charCodeAt(i)
    }
    bytes[dataCursor++] = 0
    return { offset, count: text.length + 1 }
  }

  function writeEntry(
    offset: number,
    tag: number,
    type: number,
    count: number,
    valueOrOffset: number,
  ) {
    view.setUint16(offset, tag, true)
    view.setUint16(offset + 2, type, true)
    view.setUint32(offset + 4, count, true)
    view.setUint32(offset + 8, valueOrOffset, true)
  }

  bytes[0] = 0x49
  bytes[1] = 0x49
  view.setUint16(2, 42, true)
  view.setUint32(4, 8, true)

  const make = writeAscii('TestCamera')
  const model = writeAscii('MooCam X100')
  const modifyDate = writeAscii('2026:12:31 20:00:00')
  const artist = writeAscii('Ivan')

  const ifd0Offset = 8
  view.setUint16(ifd0Offset, 4, true)
  let p = ifd0Offset + 2
  writeEntry(p, 0x010f, 2, make.count, make.offset) // Make
  p += 12
  writeEntry(p, 0x0110, 2, model.count, model.offset) // Model
  p += 12
  writeEntry(p, 0x0132, 2, modifyDate.count, modifyDate.offset) // DateTime -> ModifyDate
  p += 12
  writeEntry(p, 0x013b, 2, artist.count, artist.offset) // Artist
  p += 12
  view.setUint32(p, 0, true)

  return new Uint8Array(buf, 0, dataCursor)
}

describe('exif parsing, formatting, and export verification', () => {
  it('parses synthetic JPEG APP1 EXIF + GPS and formats zh/en fields cleanly', async () => {
    const jpegBytes = buildJpegWithApp1(buildSampleTiffPayload())
    const blob = new Blob([jpegBytes], { type: 'image/jpeg' })

    const summary = await readExifFromBlob(blob, 'image/jpeg')

    expect(summary.fieldCount).toBe(14)
    expect(summary.rawTagCount).toBe(21)
    expect(summary.camera).toBe('Canon EOS R5')
    expect(summary.lens).toBe('RF50mm F1.8 STM')
    expect(summary.dateTaken).toBe('2025-05-01 14:30:05')
    expect(summary.exposureTimeSeconds).toBeCloseTo(0.004, 5)
    expect(summary.fNumber).toBeCloseTo(2.8, 2)
    expect(summary.iso).toBe(400)
    expect(summary.focalLengthMm).toBe(50)
    expect(summary.exposureCompensation).toBeCloseTo(-0.5, 2)
    expect(summary.whiteBalance).toBe(0)
    expect(summary.flash).toBe(0x10)
    expect(summary.software).toBe('MooCam 1.0')
    expect(summary.orientation).toBe(6)
    expect(summary.exifWidth).toBe(4000)
    expect(summary.exifHeight).toBe(3000)
    expect(summary.gps).toBeDefined()
    expect(summary.gps!.latitude).toBeCloseTo(31.2304166, 5)
    expect(summary.gps!.longitude).toBeCloseTo(121.4737000, 5)
    expect(summary.gps!.altitudeMeters).toBeCloseTo(15.5, 2)

    const zhFields = formatExifFields(summary, MESSAGES.zh.exif, {
      width: 3000,
      height: 4000,
    })
    const zhByKey = Object.fromEntries(zhFields.map((item) => [item.key, item]))
    expect(zhByKey.exposureTime.value).toBe('1/250 s')
    expect(zhByKey.fNumber.value).toBe('f/2.8')
    expect(zhByKey.focalLength.value).toBe('50 mm')
    expect(zhByKey.exposureCompensation.value).toBe('-0.5 EV')
    expect(zhByKey.whiteBalance.value).toBe('自动')
    expect(zhByKey.flash.value).toBe('未闪光（强制关闭）')
    expect(zhByKey.orientation.value).toContain('6 · 顺时针旋转 90°')
    expect(zhByKey.orientation.value).toContain('预览已自动校正')
    expect(zhByKey.exifDimensions.value).toBe('4000 × 3000 (EXIF 原始像素)')

    const enFields = formatExifFields(summary, MESSAGES.en.exif, {
      width: 3000,
      height: 4000,
    })
    const enByKey = Object.fromEntries(enFields.map((item) => [item.key, item]))
    expect(enByKey.whiteBalance.value).toBe('Auto')
    expect(enByKey.flash.value).toBe('Did not fire (suppressed)')
    expect(enByKey.orientation.value).toContain('6 · Rotate 90° CW')
    expect(enByKey.exifDimensions.value).toBe('4000 × 3000 (pre-rotation)')
  })

  it('handles PNG eXIf chunks even after large IDAT and treats tEXt-only PNG as empty EXIF', async () => {
    const fakeIdat = makePngChunk('IDAT', new Uint8Array(128 * 1024))
    const textData = new TextEncoder().encode('Software\0MooMarkTest')
    const textChunk = makePngChunk('tEXt', textData)
    const exifChunk = makePngChunk('eXIf', buildSampleTiffPayload())

    const pngWithExif = new Blob(
      [buildPngFromChunks([textChunk, fakeIdat, exifChunk])],
      { type: 'image/png' },
    )
    const exifSummary = await readExifFromBlob(pngWithExif, 'image/png')
    expect(exifSummary.fieldCount).toBeGreaterThan(0)
    expect(exifSummary.camera).toBe('Canon EOS R5')
    expect(exifSummary.gps?.latitude).toBeCloseTo(31.2304166, 5)

    const pngTextOnly = new Blob(
      [buildPngFromChunks([textChunk, fakeIdat])],
      { type: 'image/png' },
    )
    const textOnlySummary = await readExifFromBlob(pngTextOnly, 'image/png')
    expect(textOnlySummary.fieldCount).toBe(0)
  })

  it('degrades silently on missing or corrupted EXIF and never calls full-file arrayBuffer', async () => {
    const cleanJpeg = new Blob([new Uint8Array([0xff, 0xd8, 0xff, 0xd9])], {
      type: 'image/jpeg',
    })
    expect((await readExifFromBlob(cleanJpeg, 'image/jpeg')).fieldCount).toBe(0)

    const corruptJpeg = new Blob(
      [
        new Uint8Array([
          0xff, 0xd8, 0xff, 0xe1, 0x00, 0x10, 0x45, 0x78, 0x69, 0x66, 0x00,
          0x00, 0xff, 0xff, 0xff, 0xff, 0x00, 0x00, 0xff, 0xd9,
        ]),
      ],
      { type: 'image/jpeg' },
    )
    expect((await readExifFromBlob(corruptJpeg, 'image/jpeg')).fieldCount).toBe(0)

    // Verify large blob only reads slices, never full arrayBuffer()
    const headBytes = buildJpegWithApp1(buildSampleTiffPayload())
    const tailPadding = new Uint8Array(40 * 1024 * 1024 - headBytes.length)
    const largeBlob = new Blob([headBytes, tailPadding], { type: 'image/jpeg' })
    const wrapped = Object.create(largeBlob) as Blob
    Object.defineProperty(wrapped, 'size', { value: largeBlob.size })
    Object.defineProperty(wrapped, 'slice', {
      value: largeBlob.slice.bind(largeBlob),
    })
    Object.defineProperty(wrapped, 'arrayBuffer', {
      value: () => {
        throw new Error('Must not read full 40MB blob arrayBuffer')
      },
    })
    const largeSummary = await readExifFromBlob(wrapped, 'image/jpeg')
    expect(largeSummary.camera).toBe('Canon EOS R5')
  })

  it('formats exposure time and DMS coordinates accurately', () => {
    expect(formatExposureTime(0.004)).toBe('1/250 s')
    expect(formatExposureTime(1 / 60)).toBe('1/60 s')
    expect(formatExposureTime(0.4)).toBe('0.4 s')
    expect(formatExposureTime(2)).toBe('2 s')

    expect(formatDmsCoordinate(31.2304166667, 'N', 'S')).toBe(`31°13'49.50" N`)
    expect(formatDmsCoordinate(-122.419416, 'E', 'W')).toBe(`122°25'09.90" W`)
    expect(formatDmsCoordinate(10.999999, 'N', 'S')).toBe(`11°00'00.00" N`)
  })

  it('counts residual metadata fields and verifies exported blobs', async () => {
    expect(countExifMetadataFields(undefined)).toBe(0)
    expect(countExifMetadataFields(null)).toBe(0)
    expect(countExifMetadataFields({})).toBe(0)
    expect(countExifMetadataFields({ errors: [new Error('ignored')] })).toBe(0)
    expect(countExifMetadataFields({ ifd0: {}, exif: {} })).toBe(0)
    expect(
      countExifMetadataFields({
        ifd0: { Make: 'Canon' },
        gps: { latitude: 31.2, longitude: 121.4 },
      }),
    ).toBe(3)
    expect(countExifMetadataFields({ xmp: '<x:xmpmeta/>' })).toBe(1)
    expect(countExifMetadataFields({ iptc: { 5: 'Title' } })).toBe(1)

    const cleanJpeg = new Blob([new Uint8Array([0xff, 0xd8, 0xff, 0xd9])], {
      type: 'image/jpeg',
    })
    expect(await verifyExportedBlob(cleanJpeg, 'image/jpeg')).toEqual({
      status: 'clean',
      fieldCount: 0,
    })

    const cleanPng = new Blob([buildPngFromChunks([])], { type: 'image/png' })
    expect(await verifyExportedBlob(cleanPng, 'image/png')).toEqual({
      status: 'clean',
      fieldCount: 0,
    })

    const dirtyJpeg = new Blob([buildJpegWithApp1(buildSampleTiffPayload())], {
      type: 'image/jpeg',
    })
    const dirtyJpegResult = await verifyExportedBlob(dirtyJpeg, 'image/jpeg')
    expect(dirtyJpegResult.status).toBe('residual')
    if (dirtyJpegResult.status === 'residual') {
      expect(dirtyJpegResult.fieldCount).toBeGreaterThan(0)
    }

    const dirtyPng = new Blob(
      [buildPngFromChunks([makePngChunk('eXIf', buildSampleTiffPayload())])],
      { type: 'image/png' },
    )
    const dirtyPngResult = await verifyExportedBlob(dirtyPng, 'image/png')
    expect(dirtyPngResult.status).toBe('residual')

    const brokenBlob = {
      size: 10,
      slice: () => {
        throw new Error('read failure')
      },
    } as unknown as Blob
    expect(await verifyExportedBlob(brokenBlob, 'image/jpeg')).toEqual({
      status: 'unavailable',
    })
  })

  it('extracts IFD0 ModifyDate (0x0132), Artist, Copyright, and counts 4 raw tags accurately', async () => {
    const fourTagJpeg = buildJpegWithApp1(buildFourTagIfd0TiffPayload())
    const blob = new Blob([fourTagJpeg], { type: 'image/jpeg' })

    const summary = await readExifFromBlob(blob, 'image/jpeg')
    expect(summary.rawTagCount).toBe(4)
    expect(summary.fieldCount).toBe(3)
    expect(summary.camera).toBe('TestCamera MooCam X100')
    expect(summary.dateTaken).toBe('2026-12-31 20:00:00')
    expect(summary.artist).toBe('Ivan')
    expect(summary.gps).toBeUndefined()

    const zhFields = formatExifFields(summary, MESSAGES.zh.exif)
    expect(zhFields).toEqual([
      { key: 'camera', label: '相机', value: 'TestCamera MooCam X100' },
      { key: 'dateTaken', label: '拍摄时间', value: '2026-12-31 20:00:00' },
      { key: 'artist', label: '作者', value: 'Ivan' },
    ])

    const enFields = formatExifFields(summary, MESSAGES.en.exif)
    expect(enFields).toEqual([
      { key: 'camera', label: 'Camera', value: 'TestCamera MooCam X100' },
      { key: 'dateTaken', label: 'Date Taken', value: '2026-12-31 20:00:00' },
      { key: 'artist', label: 'Artist', value: 'Ivan' },
    ])
  })

  it('handles date fallback chain, cleans Artist/Copyright, and avoids counting derived GPS keys', () => {
    // Fallback chain: DateTimeOriginal -> CreateDate -> ModifyDate -> DateTime
    expect(
      summarizeExifTags({
        DateTimeOriginal: '  \0 ',
        CreateDate: '2026:01:02 03:04:05',
        ModifyDate: '2026:06:07 08:09:10',
      }).dateTaken,
    ).toBe('2026-01-02 03:04:05')

    expect(
      summarizeExifTags({
        ModifyDate: new Date(2026, 11, 31, 20, 0, 0),
        DateTime: '2025:01:01 00:00:00',
      }).dateTaken,
    ).toBe('2026-12-31 20:00:00')

    expect(
      summarizeExifTags({
        DateTime: '2026:12:31 20:00:00',
      }).dateTaken,
    ).toBe('2026-12-31 20:00:00')

    // Artist and Copyright sanitization & omission when empty
    const withAuthorAndCopyright = summarizeExifTags({
      Artist: '  Ivan\0\0  ',
      Copyright: '© 2026 MooMark\0Editor\0',
    })
    expect(withAuthorAndCopyright.artist).toBe('Ivan')
    expect(withAuthorAndCopyright.copyright).toBe('© 2026 MooMark Editor')
    expect(withAuthorAndCopyright.fieldCount).toBe(2)

    const zhAuthorFields = formatExifFields(
      withAuthorAndCopyright,
      MESSAGES.zh.exif,
    )
    expect(zhAuthorFields.map((item) => item.label)).toEqual(['作者', '版权'])

    const enAuthorFields = formatExifFields(
      withAuthorAndCopyright,
      MESSAGES.en.exif,
    )
    expect(enAuthorFields.map((item) => item.label)).toEqual([
      'Artist',
      'Copyright',
    ])

    const emptyAuthor = summarizeExifTags({
      Artist: '   \0\0 ',
      Copyright: '',
    })
    expect(emptyAuthor.artist).toBeUndefined()
    expect(emptyAuthor.copyright).toBeUndefined()
    expect(formatExifFields(emptyAuthor, MESSAGES.zh.exif)).toEqual([])

    // Raw tag counting excludes errors, nullish values, and exifr-derived latitude/longitude
    expect(countRawExifTags(undefined)).toBe(0)
    expect(countRawExifTags({ errors: ['ignored'] })).toBe(0)
    expect(
      countRawExifTags({
        Make: 'TestCamera',
        Model: 'MooCam X100',
        ModifyDate: new Date(2026, 11, 31, 20, 0, 0),
        Artist: 'Ivan',
        errors: ['non-tag'],
        ExtraNull: null,
      }),
    ).toBe(4)
    expect(
      countRawExifTags({
        GPSLatitudeRef: 'N',
        GPSLatitude: [31, 13, 49.5],
        GPSLongitudeRef: 'E',
        GPSLongitude: [121, 28, 25.32],
        latitude: 31.2304166,
        longitude: 121.4737,
      }),
    ).toBe(4)
  })
})
