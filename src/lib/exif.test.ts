import { deflateSync } from 'node:zlib'
import { describe, expect, it } from 'vitest'

import {
  countExifMetadataFields,
  countRawExifTags,
  formatDmsCoordinate,
  formatExifFields,
  formatExposureTime,
  parseGpsCoordinateValue,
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

function buildJpegFromSegments(segments: Uint8Array[]): Uint8Array<ArrayBuffer> {
  const total = 2 + segments.reduce((sum, seg) => sum + seg.length, 0) + 2
  const out = new Uint8Array(total)
  out[0] = 0xff
  out[1] = 0xd8
  let cursor = 2
  for (const seg of segments) {
    out.set(seg, cursor)
    cursor += seg.length
  }
  out[cursor] = 0xff
  out[cursor + 1] = 0xd9
  return out
}

function makeJpegApp1ExifSegment(tiffPayload: Uint8Array): Uint8Array<ArrayBuffer> {
  const exifHeader = new Uint8Array([0x45, 0x78, 0x69, 0x66, 0x00, 0x00]) // Exif\0\0
  const segmentLength = 2 + exifHeader.length + tiffPayload.length
  const seg = new Uint8Array(2 + segmentLength)
  seg[0] = 0xff
  seg[1] = 0xe1
  seg[2] = (segmentLength >> 8) & 0xff
  seg[3] = segmentLength & 0xff
  seg.set(exifHeader, 4)
  seg.set(tiffPayload, 4 + exifHeader.length)
  return seg
}

function makeJpegApp1XmpSegment(xmpXml: string): Uint8Array<ArrayBuffer> {
  const xmpHeader = new TextEncoder().encode('http://ns.adobe.com/xap/1.0/\0')
  const xmpBody = new TextEncoder().encode(xmpXml)
  const segmentLength = 2 + xmpHeader.length + xmpBody.length
  const seg = new Uint8Array(2 + segmentLength)
  seg[0] = 0xff
  seg[1] = 0xe1
  seg[2] = (segmentLength >> 8) & 0xff
  seg[3] = segmentLength & 0xff
  seg.set(xmpHeader, 4)
  seg.set(xmpBody, 4 + xmpHeader.length)
  return seg
}

function makeJpegApp13IptcSegment(
  records: Array<[number, string]>,
): Uint8Array<ArrayBuffer> {
  const psHeader = new TextEncoder().encode('Photoshop 3.0\0')
  const bimHeader = new TextEncoder().encode('8BIM')
  const datasetBytes: number[] = []
  for (const [tag, value] of records) {
    const encoded = new TextEncoder().encode(value)
    datasetBytes.push(
      0x1c,
      0x02,
      tag & 0xff,
      (encoded.length >> 8) & 0xff,
      encoded.length & 0xff,
      ...encoded,
    )
  }
  const paddedIptc =
    datasetBytes.length % 2 === 1 ? [...datasetBytes, 0] : datasetBytes
  const resource = new Uint8Array(12 + paddedIptc.length)
  resource.set(bimHeader, 0)
  resource[4] = 0x04
  resource[5] = 0x04
  resource[6] = 0
  resource[7] = 0
  const view = new DataView(resource.buffer)
  view.setUint32(8, datasetBytes.length, false)
  resource.set(paddedIptc, 12)

  const segmentLength = 2 + psHeader.length + resource.length
  const seg = new Uint8Array(2 + segmentLength)
  seg[0] = 0xff
  seg[1] = 0xed
  seg[2] = (segmentLength >> 8) & 0xff
  seg[3] = segmentLength & 0xff
  seg.set(psHeader, 4)
  seg.set(resource, 4 + psHeader.length)
  return seg
}

function buildJpegWithApp1(tiffPayload: Uint8Array): Uint8Array<ArrayBuffer> {
  return buildJpegFromSegments([makeJpegApp1ExifSegment(tiffPayload)])
}

function makePngItxtChunk(
  keyword: string,
  text: string,
  compressed = false,
): Uint8Array<ArrayBuffer> {
  const kwBytes = new TextEncoder().encode(keyword)
  const rawTextBytes = new TextEncoder().encode(text)
  const payloadText = compressed
    ? new Uint8Array(deflateSync(rawTextBytes))
    : rawTextBytes
  const data = new Uint8Array(kwBytes.length + 5 + payloadText.length)
  data.set(kwBytes, 0)
  let pos = kwBytes.length
  data[pos++] = 0 // keyword null
  data[pos++] = compressed ? 1 : 0
  data[pos++] = 0 // deflate compression method
  data[pos++] = 0 // language tag null
  data[pos++] = 0 // translated keyword null
  data.set(payloadText, pos)
  return makePngChunk('iTXt', data)
}

function makePngZtxtChunk(keyword: string, text: string): Uint8Array<ArrayBuffer> {
  const kwBytes = new TextEncoder().encode(keyword)
  const compressed = new Uint8Array(deflateSync(new TextEncoder().encode(text)))
  const data = new Uint8Array(kwBytes.length + 2 + compressed.length)
  data.set(kwBytes, 0)
  data[kwBytes.length] = 0
  data[kwBytes.length + 1] = 0
  data.set(compressed, kwBytes.length + 2)
  return makePngChunk('zTXt', data)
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

  it('handles PNG eXIf chunks even after large IDAT and extracts PNG tEXt metadata without IHDR pollution', async () => {
    const fakeIdat = makePngChunk('IDAT', new Uint8Array(128 * 1024))
    const textAuthor = makePngChunk('tEXt', new TextEncoder().encode('Author\0Alice'))
    const textTime = makePngChunk(
      'tEXt',
      new TextEncoder().encode('Creation Time\u00002026-12-30T10:20:30+08:00'),
    )
    const textSoftware = makePngChunk(
      'tEXt',
      new TextEncoder().encode('Software\0MooMark Studio'),
    )
    const exifChunk = makePngChunk('eXIf', buildSampleTiffPayload())

    const pngWithExif = new Blob(
      [buildPngFromChunks([textSoftware, fakeIdat, exifChunk])],
      { type: 'image/png' },
    )
    const exifSummary = await readExifFromBlob(pngWithExif, 'image/png')
    expect(exifSummary.fieldCount).toBeGreaterThan(0)
    expect(exifSummary.camera).toBe('Canon EOS R5')
    expect(exifSummary.gps?.latitude).toBeCloseTo(31.2304166, 5)

    const pngTextOnly = new Blob(
      [buildPngFromChunks([textAuthor, textTime, textSoftware, fakeIdat])],
      { type: 'image/png' },
    )
    const textOnlySummary = await readExifFromBlob(pngTextOnly, 'image/png')
    expect(textOnlySummary.rawTagCount).toBe(3)
    expect(textOnlySummary.fieldCount).toBe(3)
    expect(textOnlySummary.artist).toBe('Alice')
    expect(textOnlySummary.dateTaken).toBe('2026-12-30 10:20:30')
    expect(textOnlySummary.software).toBe('MooMark Studio')
    expect(textOnlySummary.exifWidth).toBeUndefined()
    expect(textOnlySummary.exifHeight).toBeUndefined()
    expect(textOnlySummary.gps).toBeUndefined()
  })

  it('extracts XMP-only JPEG fields, ISO CreateDate, rdf:Alt rights, and XMP GPS coordinates', async () => {
    const xmpXml = `<?xpacket begin="\uFEFF" id="W5M0MpCehiHzreSzNTczkc9d"?>
<x:xmpmeta xmlns:x="adobe:ns:meta/">
  <rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#">
    <rdf:Description rdf:about=""
      xmlns:dc="http://purl.org/dc/elements/1.1/"
      xmlns:xmp="http://ns.adobe.com/xap/1.0/"
      xmlns:tiff="http://ns.adobe.com/tiff/1.0/"
      xmlns:exif="http://ns.adobe.com/exif/1.0/"
      xmlns:photoshop="http://ns.adobe.com/photoshop/1.0/"
      xmp:CreatorTool="Adobe Lightroom Classic 14.0"
      xmp:CreateDate="2026-12-30T10:20:30+08:00"
      tiff:Make="Sony"
      tiff:Model="ILCE-7M4"
      photoshop:City="Shanghai"
      exif:GPSLatitude="31,13.0N"
      exif:GPSLongitude="121,28.0E">
      <dc:creator><rdf:Seq><rdf:li>Alice &amp; Bob</rdf:li></rdf:Seq></dc:creator>
      <dc:rights><rdf:Alt><rdf:li xml:lang="x-default">© 2026 Alice Studio</rdf:li></rdf:Alt></dc:rights>
      <dc:description><rdf:Alt><rdf:li xml:lang="x-default">Bund sunset</rdf:li></rdf:Alt></dc:description>
    </rdf:Description>
  </rdf:RDF>
</x:xmpmeta><?xpacket end="w"?>`
    const xmpJpeg = buildJpegFromSegments([makeJpegApp1XmpSegment(xmpXml)])
    const summary = await readExifFromBlob(
      new Blob([xmpJpeg], { type: 'image/jpeg' }),
      'image/jpeg',
    )

    expect(summary.camera).toBe('Sony ILCE-7M4')
    expect(summary.artist).toBe('Alice & Bob')
    expect(summary.copyright).toBe('© 2026 Alice Studio')
    expect(summary.software).toBe('Adobe Lightroom Classic 14.0')
    expect(summary.dateTaken).toBe('2026-12-30 10:20:30')
    expect(summary.location).toBe('Shanghai')
    expect(summary.description).toBe('Bund sunset')
    expect(summary.gps).toBeDefined()
    expect(summary.gps!.latitude).toBeCloseTo(31.2166667, 5)
    expect(summary.gps!.longitude).toBeCloseTo(121.4666667, 5)
    expect(summary.rawTagCount).toBe(10)

    const verify = await verifyExportedBlob(
      new Blob([xmpJpeg], { type: 'image/jpeg' }),
      'image/jpeg',
    )
    expect(verify.status).toBe('residual')
  })

  it('extracts IPTC APP13 metadata including UTF-8 fields and verifies residual', async () => {
    const iptcSeg = makeJpegApp13IptcSegment([
      [80, '张三'],
      [116, '© 2026 哞印'],
      [90, 'Hangzhou'],
      [120, 'West Lake'],
      [55, '20261230'],
      [60, '091530+0800'],
      [65, 'PhotoMechanic'],
    ])
    const iptcJpeg = buildJpegFromSegments([iptcSeg])
    const summary = await readExifFromBlob(
      new Blob([iptcJpeg], { type: 'image/jpeg' }),
      'image/jpeg',
    )

    expect(summary.artist).toBe('张三')
    expect(summary.copyright).toBe('© 2026 哞印')
    expect(summary.location).toBe('Hangzhou')
    expect(summary.description).toBe('West Lake')
    expect(summary.dateTaken).toBe('2026-12-30 09:15:30')
    expect(summary.software).toBe('PhotoMechanic')
    expect(summary.rawTagCount).toBe(7)

    const verify = await verifyExportedBlob(
      new Blob([iptcJpeg], { type: 'image/jpeg' }),
      'image/jpeg',
    )
    expect(verify.status).toBe('residual')
  })

  it('handles PNG iTXt XMP (uncompressed & compressed), plain iTXt, zTXt, and Latin-1 tEXt', async () => {
    const xmpXml = `<x:xmpmeta xmlns:x="adobe:ns:meta/">
      <rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#">
        <rdf:Description xmlns:dc="http://purl.org/dc/elements/1.1/"
          xmlns:xmp="http://ns.adobe.com/xap/1.0/"
          xmlns:exif="http://ns.adobe.com/exif/1.0/"
          xmp:CreatorTool="Lightroom PNG"
          xmp:CreateDate="2026-11-15T08:05:00Z"
          exif:GPSLatitude="35,40.89N"
          exif:GPSLongitude="139,46.02E">
          <dc:creator><rdf:Seq><rdf:li>Ken</rdf:li></rdf:Seq></dc:creator>
        </rdf:Description>
      </rdf:RDF>
    </x:xmpmeta>`

    // Uncompressed iTXt-XMP PNG
    const itxtXmpPng = new Blob(
      [buildPngFromChunks([makePngItxtChunk('XML:com.adobe.xmp', xmpXml, false)])],
      { type: 'image/png' },
    )
    const itxtSummary = await readExifFromBlob(itxtXmpPng, 'image/png')
    expect(itxtSummary.artist).toBe('Ken')
    expect(itxtSummary.software).toBe('Lightroom PNG')
    expect(itxtSummary.dateTaken).toBe('2026-11-15 08:05:00')
    expect(itxtSummary.gps).toBeDefined()
    expect(itxtSummary.gps!.latitude).toBeCloseTo(35.6815, 4)
    expect(itxtSummary.gps!.longitude).toBeCloseTo(139.767, 4)

    // Compressed iTXt-XMP PNG
    const compressedItxtPng = new Blob(
      [buildPngFromChunks([makePngItxtChunk('XML:com.adobe.xmp', xmpXml, true)])],
      { type: 'image/png' },
    )
    const compressedSummary = await readExifFromBlob(compressedItxtPng, 'image/png')
    expect(compressedSummary.artist).toBe('Ken')
    expect(compressedSummary.gps?.latitude).toBeCloseTo(35.6815, 4)

    // Plain UTF-8 iTXt + zTXt + Latin-1 tEXt (0xA9 copyright sign)
    const latin1Copyright = new Uint8Array([
      ...new TextEncoder().encode('Copyright\0'),
      0xa9,
      ...new TextEncoder().encode(' 2026 Studio'),
    ])
    const mixedTextPng = new Blob(
      [
        buildPngFromChunks([
          makePngItxtChunk('Author', '李四', false),
          makePngZtxtChunk('Comment', 'Confidential internal draft'),
          makePngChunk('tEXt', latin1Copyright),
        ]),
      ],
      { type: 'image/png' },
    )
    const textSummary = await readExifFromBlob(mixedTextPng, 'image/png')
    expect(textSummary.artist).toBe('李四')
    expect(textSummary.copyright).toBe('© 2026 Studio')
    expect(textSummary.description).toBe('Confidential internal draft')
    expect(textSummary.rawTagCount).toBe(3)

    expect((await verifyExportedBlob(mixedTextPng, 'image/png')).status).toBe('residual')
    expect((await verifyExportedBlob(itxtXmpPng, 'image/png')).status).toBe('residual')
  })

  it('deduplicates cross-standard semantic duplicates in mixed EXIF + XMP + IPTC images', async () => {
    const xmpXml = `<x:xmpmeta xmlns:x="adobe:ns:meta/">
      <rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#">
        <rdf:Description
          xmlns:dc="http://purl.org/dc/elements/1.1/"
          xmlns:xmp="http://ns.adobe.com/xap/1.0/"
          xmlns:tiff="http://ns.adobe.com/tiff/1.0/"
          tiff:Make="TestCamera"
          tiff:Model="MooCam X100"
          xmp:CreatorTool="Lightroom">
          <dc:creator><rdf:Seq><rdf:li>Ivan</rdf:li></rdf:Seq></dc:creator>
          <dc:rights><rdf:Alt><rdf:li xml:lang="x-default">© 2026 Ivan</rdf:li></rdf:Alt></dc:rights>
        </rdf:Description>
      </rdf:RDF>
    </x:xmpmeta>`
    const iptcSeg = makeJpegApp13IptcSegment([
      [80, 'Ivan'],
      [116, '© 2026 Ivan'],
      [90, 'Beijing'],
    ])
    const mixedJpeg = buildJpegFromSegments([
      makeJpegApp1ExifSegment(buildFourTagIfd0TiffPayload()),
      makeJpegApp1XmpSegment(xmpXml),
      iptcSeg,
    ])
    const summary = await readExifFromBlob(
      new Blob([mixedJpeg], { type: 'image/jpeg' }),
      'image/jpeg',
    )

    expect(summary.camera).toBe('TestCamera MooCam X100')
    expect(summary.artist).toBe('Ivan')
    expect(summary.copyright).toBe('© 2026 Ivan')
    expect(summary.software).toBe('Lightroom')
    expect(summary.location).toBe('Beijing')
    // Make, Model, ModifyDate, Artist/creator/Byline(1), rights/CopyrightNotice(1), CreatorTool, City = 7
    expect(summary.rawTagCount).toBe(7)
  })

  it('parses valid XMP/DMS GPS coordinates and safely rejects malformed GPS/XMP', async () => {
    expect(parseGpsCoordinateValue('31,13.0N', 'lat')).toBeCloseTo(31.2166667, 5)
    expect(parseGpsCoordinateValue('121,28.0E', 'lon')).toBeCloseTo(121.4666667, 5)
    expect(parseGpsCoordinateValue('31,13,49.5N', 'lat')).toBeCloseTo(31.2304167, 5)
    expect(parseGpsCoordinateValue('122,25,9.9W', 'lon')).toBeCloseTo(-122.4194167, 5)
    expect(parseGpsCoordinateValue('33,52.1S', 'lat')).toBeCloseTo(-33.8683333, 5)
    expect(parseGpsCoordinateValue(-33.8688, 'lat')).toBeCloseTo(-33.8688, 4)
    expect(parseGpsCoordinateValue('31.2304N', 'lat')).toBeCloseTo(31.2304, 4)
    expect(parseGpsCoordinateValue(`31°13'49.50" N`, 'lat')).toBeCloseTo(31.2304167, 5)

    // Invalid coordinates safely ignored
    expect(parseGpsCoordinateValue('95,0.0N', 'lat')).toBeUndefined()
    expect(parseGpsCoordinateValue('181,0.0E', 'lon')).toBeUndefined()
    expect(parseGpsCoordinateValue('31,65.0N', 'lat')).toBeUndefined()
    expect(parseGpsCoordinateValue('31,13,65N', 'lat')).toBeUndefined()
    expect(parseGpsCoordinateValue('31,13.0E', 'lat')).toBeUndefined()
    expect(parseGpsCoordinateValue('121,28.0N', 'lon')).toBeUndefined()
    expect(parseGpsCoordinateValue('-31,13.0N', 'lat')).toBeUndefined()
    expect(parseGpsCoordinateValue('not-a-coord', 'lat')).toBeUndefined()
    expect(parseGpsCoordinateValue('', 'lon')).toBeUndefined()

    // Malformed XMP XML + invalid GPS in JPEG does not throw and ignores bad GPS
    const malformedXmpJpeg = buildJpegFromSegments([
      makeJpegApp1XmpSegment(
        '<x:xmpmeta><rdf:RDF><rdf:Description exif:GPSLatitude="999,0N" exif:GPSLongitude="bad" dc:creator="Eve"',
      ),
    ])
    const malformedSummary = await readExifFromBlob(
      new Blob([malformedXmpJpeg], { type: 'image/jpeg' }),
      'image/jpeg',
    )
    expect(malformedSummary.gps).toBeUndefined()

    // Corrupted compressed PNG iTXt/zTXt degrades silently without crashing
    const corruptZtxt = makePngChunk(
      'zTXt',
      new Uint8Array([...new TextEncoder().encode('Comment\0\0'), 0xff, 0x00, 0xaa]),
    )
    const corruptPng = new Blob([buildPngFromChunks([corruptZtxt])], {
      type: 'image/png',
    })
    const corruptPngSummary = await readExifFromBlob(corruptPng, 'image/png')
    expect(corruptPngSummary.fieldCount).toBe(0)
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

    // Zero placeholder dates are ignored
    expect(
      summarizeExifTags({
        DateTimeOriginal: '0000:00:00 00:00:00',
        CreateDate: '2026-12-30T10:20:30+08:00',
      }).dateTaken,
    ).toBe('2026-12-30 10:20:30')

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
