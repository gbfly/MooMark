import { describe, expect, it, vi } from 'vitest'

import {
  DEFAULT_WATERMARK_SETTINGS,
  WATERMARK_FONT_PRESETS,
  buildCanvasFont,
  buildExportFileName,
  buildWatermarkPattern,
  computeScaledFontSize,
  drawWatermark,
  fitImageIntoBox,
  inferMimeType,
  isSupportedImage,
  isWatermarkFontId,
  resolveWatermarkFont,
  sanitizeFileNamePart,
  toDisplayFormat,
  toRgba,
} from './watermark'

describe('watermark helpers', () => {
  it('preserves png and jpeg mime types', () => {
    expect(inferMimeType('poster.png')).toBe('image/png')
    expect(inferMimeType('portrait.jpg')).toBe('image/jpeg')
    expect(inferMimeType('portrait.jpeg')).toBe('image/jpeg')
  })

  it('scales images into the preview box and guards invalid sizes', () => {
    expect(fitImageIntoBox(2400, 1600, 960, 620)).toEqual({
      width: 930,
      height: 620,
      scale: 0.3875,
    })
    expect(fitImageIntoBox(640, 480, 960, 620)).toEqual({
      width: 640,
      height: 480,
      scale: 1,
    })
    expect(fitImageIntoBox(0, Number.NaN, 500, 500)).toEqual({
      width: 1,
      height: 1,
      scale: 1,
    })
  })

  it('keeps watermark geometry strictly proportional across preview and export scales', () => {
    const scale = 0.25
    const full = buildWatermarkPattern(
      4000,
      3000,
      400,
      80,
      {
        ...DEFAULT_WATERMARK_SETTINGS,
        fontSize: 24,
      },
      1,
    )
    const preview = buildWatermarkPattern(
      1000,
      750,
      100,
      20,
      {
        ...DEFAULT_WATERMARK_SETTINGS,
        fontSize: 24,
      },
      scale,
    )

    expect(preview.fontSize).toBeCloseTo(full.fontSize * scale, 5)
    expect(preview.shadowBlur).toBeCloseTo(full.shadowBlur * scale, 5)
    expect(preview.stepX).toBeCloseTo(full.stepX * scale, 5)
    expect(preview.stepY).toBeCloseTo(full.stepY * scale, 5)
    expect(preview.rowOffset).toBeCloseTo(full.rowOffset * scale, 5)
  })

  it('does not clamp small scaled preview font sizes up to 12px', () => {
    expect(computeScaledFontSize(24, 1400, 900, 0.23)).toBeCloseTo(5.52, 5)
    expect(computeScaledFontSize(64, 1400, 900, 1)).toBe(64)
  })

  it('makes larger watermark text produce a wider tiling step', () => {
    const small = buildWatermarkPattern(
      1200,
      800,
      240,
      48,
      {
        ...DEFAULT_WATERMARK_SETTINGS,
        fontSize: 40,
      },
      1,
    )
    const large = buildWatermarkPattern(
      1200,
      800,
      480,
      96,
      {
        ...DEFAULT_WATERMARK_SETTINGS,
        fontSize: 96,
      },
      1,
    )

    expect(large.stepX).toBeGreaterThan(small.stepX)
    expect(large.stepY).toBeGreaterThan(small.stepY)
  })

  it('expands tiling coverage for larger canvases', () => {
    const smallCanvas = buildWatermarkPattern(
      800,
      600,
      280,
      54,
      DEFAULT_WATERMARK_SETTINGS,
      1,
    )
    const largeCanvas = buildWatermarkPattern(
      2400,
      1600,
      280,
      54,
      DEFAULT_WATERMARK_SETTINGS,
      1,
    )

    expect(largeCanvas.columns).toBeGreaterThan(smallCanvas.columns)
    expect(largeCanvas.rows).toBeGreaterThan(smallCanvas.rows)
    expect(largeCanvas.startX).toBeLessThan(smallCanvas.startX)
    expect(largeCanvas.startY).toBeLessThan(smallCanvas.startY)
  })

  it('keeps valid tiling data across rotation angles and invalid inputs', () => {
    const diagonal = buildWatermarkPattern(
      1600,
      900,
      320,
      68,
      {
        ...DEFAULT_WATERMARK_SETTINGS,
        rotation: -32,
      },
      1,
    )
    const fallback = buildWatermarkPattern(
      1600,
      900,
      Number.NaN,
      -10,
      {
        text: '测试',
        fontSize: Number.NaN,
        fontPreset: 'heiti',
        fontBold: true,
        fontItalic: false,
        color: 'invalid',
        opacity: Number.NaN,
        rotation: Number.NaN,
      },
      Number.NaN,
    )

    expect(diagonal.columns).toBeGreaterThan(0)
    expect(diagonal.rows).toBeGreaterThan(0)
    expect(Number.isFinite(fallback.stepX)).toBe(true)
    expect(Number.isFinite(fallback.stepY)).toBe(true)
    expect(fallback.fillStyle).toBe('rgba(248, 250, 252, 0.18)')
  })

  it('skips drawing when watermark text is empty or whitespace', () => {
    const fillText = vi.fn()
    const measureText = vi.fn()
    const context = {
      fillText,
      measureText,
      save: vi.fn(),
      restore: vi.fn(),
    } as unknown as CanvasRenderingContext2D

    drawWatermark(
      context,
      { ...DEFAULT_WATERMARK_SETTINGS, text: '   ' },
      1200,
      800,
      1,
    )

    expect(measureText).not.toHaveBeenCalled()
    expect(fillText).not.toHaveBeenCalled()
  })

  it('deduplicates export file names case-insensitively without changing the extension', () => {
    const reserved = new Set<string>()

    expect(buildExportFileName('hero.jpg', reserved)).toBe('hero_watermarked.jpg')
    expect(buildExportFileName('hero.jpg', reserved)).toBe(
      'hero_watermarked_1.jpg',
    )
    expect(buildExportFileName('HERO.jpg', reserved)).toBe(
      'HERO_watermarked_2.jpg',
    )
    expect(buildExportFileName('diagram.PNG', reserved)).toBe(
      'diagram_watermarked.PNG',
    )
    expect(buildExportFileName('diagram', reserved)).toBe('diagram_watermarked')
  })

  it('sanitizes leading-dot, unsafe, control, reserved, and overly long file names', () => {
    const reserved = new Set<string>()

    expect(buildExportFileName('.png', reserved)).toBe('image_watermarked.png')
    expect(buildExportFileName('CON.png', reserved)).toBe('_CON_watermarked.png')
    expect(buildExportFileName('a:b*c?\u0007.jpg', reserved)).toBe(
      'a_b_c__watermarked.jpg',
    )
    expect(sanitizeFileNamePart('x'.repeat(200)).length).toBe(120)
  })

  it('validates supported image extensions and display formats', () => {
    expect(isSupportedImage('photo.png')).toBe(true)
    expect(isSupportedImage('photo.JPG')).toBe(true)
    expect(isSupportedImage('photo.jpeg')).toBe(true)
    expect(isSupportedImage('notes.txt')).toBe(false)
    expect(toDisplayFormat('photo.jpeg')).toBe('JPG')
    expect(toDisplayFormat('photo.png')).toBe('PNG')
    expect(toDisplayFormat('image/jpeg')).toBe('JPG')
    expect(toDisplayFormat('image/png')).toBe('PNG')
  })

  it('resolves font presets safely and builds canvas font strings with bold/italic', () => {
    expect(WATERMARK_FONT_PRESETS.length).toBeGreaterThanOrEqual(12)
    expect(isWatermarkFontId('songti')).toBe(true)
    expect(isWatermarkFontId('georgia')).toBe(true)
    expect(isWatermarkFontId('unknown-font')).toBe(false)

    expect(resolveWatermarkFont('unknown-font').id).toBe('heiti')
    expect(buildCanvasFont(48, 'songti', { bold: false, italic: false })).toContain(
      '400 48px Georgia',
    )
    expect(buildCanvasFont(48, 'times', { bold: true, italic: true })).toContain(
      'italic 700 48px "Times New Roman"',
    )
  })

  it('passes the selected font preset, bold, and italic into measureText', () => {
    let capturedFont = ''
    const context = {
      get font() {
        return capturedFont
      },
      set font(value: string) {
        capturedFont = value
      },
      measureText: vi.fn(() => ({
        width: 120,
        actualBoundingBoxAscent: 30,
        actualBoundingBoxDescent: 6,
      })),
      save: vi.fn(),
      restore: vi.fn(),
      translate: vi.fn(),
      rotate: vi.fn(),
      fillText: vi.fn(),
    } as unknown as CanvasRenderingContext2D

    drawWatermark(
      context,
      {
        ...DEFAULT_WATERMARK_SETTINGS,
        text: 'MooMark',
        fontSize: 40,
        fontPreset: 'kaiti',
        fontBold: false,
        fontItalic: true,
      },
      1200,
      800,
      1,
    )

    expect(capturedFont.startsWith('italic 400 40px ')).toBe(true)
    expect(capturedFont).toContain('KaiTi')
  })

  it('converts hex color values to rgba strings and rejects invalid hex input', () => {
    expect(toRgba('#123abc', 0.25)).toBe('rgba(18, 58, 188, 0.25)')
    expect(toRgba('#fff', 1)).toBe('rgba(255, 255, 255, 1)')
    expect(toRgba('#000', 0)).toBe('rgba(0, 0, 0, 0.05)')
    expect(toRgba('not-a-color', Number.NaN)).toBe('rgba(248, 250, 252, 0.18)')
  })
})
