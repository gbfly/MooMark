import { describe, expect, it } from 'vitest'

import {
  DEFAULT_WATERMARK_SETTINGS,
  buildExportFileName,
  buildWatermarkPattern,
  fitImageIntoBox,
  inferMimeType,
  joinPath,
  toRgba,
} from './watermark'

describe('watermark helpers', () => {
  it('preserves png and jpeg mime types', () => {
    expect(inferMimeType('poster.png')).toBe('image/png')
    expect(inferMimeType('portrait.jpg')).toBe('image/jpeg')
    expect(inferMimeType('portrait.jpeg')).toBe('image/jpeg')
  })

  it('scales images into the preview box', () => {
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

  it('keeps valid tiling data across rotation angles', () => {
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
    const nearHorizontal = buildWatermarkPattern(
      1600,
      900,
      320,
      68,
      {
        ...DEFAULT_WATERMARK_SETTINGS,
        rotation: -6,
      },
      1,
    )

    expect(diagonal.columns).toBeGreaterThan(0)
    expect(diagonal.rows).toBeGreaterThan(0)
    expect(nearHorizontal.stepX).toBeGreaterThan(0)
    expect(nearHorizontal.stepY).toBeGreaterThan(0)
  })

  it('deduplicates export file names without changing the extension', () => {
    const reserved = new Set<string>()

    expect(buildExportFileName('hero.jpg', reserved)).toBe('hero_watermarked.jpg')
    expect(buildExportFileName('hero.jpg', reserved)).toBe(
      'hero_watermarked_1.jpg',
    )
    expect(buildExportFileName('diagram.PNG', reserved)).toBe(
      'diagram_watermarked.PNG',
    )
  })

  it('joins output paths with the detected separator', () => {
    expect(joinPath('C:\\output', 'hero.jpg')).toBe('C:\\output\\hero.jpg')
    expect(joinPath('/tmp/out', 'hero.jpg')).toBe('/tmp/out/hero.jpg')
  })

  it('converts hex color values to rgba strings', () => {
    expect(toRgba('#123abc', 0.25)).toBe('rgba(18, 58, 188, 0.25)')
    expect(toRgba('#fff', 1)).toBe('rgba(255, 255, 255, 1)')
  })
})
