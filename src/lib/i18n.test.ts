import { describe, expect, it } from 'vitest'

import { AppError } from './errors'
import {
  DEFAULT_LOCALE,
  DEFAULT_WATERMARK_TEXT,
  MESSAGES,
  detectLocaleFromNavigator,
  formatWatermarkError,
  parseStoredLocale,
  readInitialLocale,
} from './i18n'
import {
  MAX_BATCH_BYTES,
  MAX_BATCH_IMAGES,
  MAX_IMAGE_BYTES,
  WATERMARK_FONT_PRESETS,
} from './watermark'

describe('i18n helpers', () => {
  it('defaults to Chinese and prioritizes zh-CN from navigator.language', () => {
    expect(DEFAULT_LOCALE).toBe('zh')
    expect(DEFAULT_WATERMARK_TEXT.en).toBe('Confidential')
    expect(DEFAULT_WATERMARK_TEXT.zh).toBe('内部资料')
    expect(parseStoredLocale('zh')).toBe('zh')
    expect(parseStoredLocale('en')).toBe('en')
    expect(parseStoredLocale('fr')).toBe('zh')
    expect(parseStoredLocale(null)).toBe('zh')
    expect(parseStoredLocale(undefined)).toBe('zh')

    expect(detectLocaleFromNavigator(null)).toBe('zh')
    expect(detectLocaleFromNavigator({ language: 'zh-CN', languages: ['zh-CN'] })).toBe('zh')
    expect(detectLocaleFromNavigator({ language: 'en-US', languages: ['en-US', 'zh-CN'] })).toBe('zh')
    expect(detectLocaleFromNavigator({ language: 'en-US', languages: ['en-US'] })).toBe('en')
    expect(detectLocaleFromNavigator({ language: 'ja-JP', languages: ['ja-JP'] })).toBe('zh')

    expect(
      readInitialLocale(
        { getItem: () => 'en' },
        { language: 'zh-CN', languages: ['zh-CN'] },
      ),
    ).toBe('en')
    expect(
      readInitialLocale(
        { getItem: () => null },
        { language: 'zh-CN', languages: ['zh-CN'] },
      ),
    ).toBe('zh')
  })

  it('keeps English and Chinese error code dictionaries and font labels in sync', () => {
    const presetIds = WATERMARK_FONT_PRESETS.map((preset) => preset.id).sort()
    expect(Object.keys(MESSAGES.en.errors).sort()).toEqual(
      Object.keys(MESSAGES.zh.errors).sort(),
    )
    expect(Object.keys(MESSAGES.en).sort()).toEqual(Object.keys(MESSAGES.zh).sort())
    expect(Object.keys(MESSAGES.en.preview).sort()).toEqual(
      Object.keys(MESSAGES.zh.preview).sort(),
    )
    expect(Object.keys(MESSAGES.en.controls).sort()).toEqual(
      Object.keys(MESSAGES.zh.controls).sort(),
    )
    expect(Object.keys(MESSAGES.en.notices).sort()).toEqual(
      Object.keys(MESSAGES.zh.notices).sort(),
    )
    expect(Object.keys(MESSAGES.en.exif).sort()).toEqual(
      Object.keys(MESSAGES.zh.exif).sort(),
    )
    expect(Object.keys(MESSAGES.en.exif.fields).sort()).toEqual(
      Object.keys(MESSAGES.zh.exif.fields).sort(),
    )
    expect(Object.keys(MESSAGES.en.exif.orientations).sort()).toEqual(
      Object.keys(MESSAGES.zh.exif.orientations).sort(),
    )
    expect(Object.keys(MESSAGES.en.exif.whiteBalanceValues).sort()).toEqual(
      Object.keys(MESSAGES.zh.exif.whiteBalanceValues).sort(),
    )
    expect(Object.keys(MESSAGES.en.exif.flashValues).sort()).toEqual(
      Object.keys(MESSAGES.zh.exif.flashValues).sort(),
    )
    expect(Object.keys(MESSAGES.en.controls.fontPresets).sort()).toEqual(presetIds)
    expect(Object.keys(MESSAGES.zh.controls.fontPresets).sort()).toEqual(presetIds)
  })

  it('formats import limit labels dynamically from watermark constants', () => {
    const maxImageMb = Math.round(MAX_IMAGE_BYTES / (1024 * 1024))
    const maxBatchMb = Math.round(MAX_BATCH_BYTES / (1024 * 1024))

    expect(MESSAGES.zh.preview.limitPerImage(maxImageMb)).toBe(
      `单张 ≤ ${maxImageMb} MB`,
    )
    expect(MESSAGES.zh.preview.limitPerBatch(maxBatchMb)).toBe(
      `单次 ≤ ${maxBatchMb} MB`,
    )
    expect(MESSAGES.zh.preview.limitMaxCount(MAX_BATCH_IMAGES)).toBe(
      `最多 ${MAX_BATCH_IMAGES} 张`,
    )

    expect(MESSAGES.en.preview.limitPerImage(maxImageMb)).toBe(
      `≤ ${maxImageMb} MB each`,
    )
    expect(MESSAGES.en.preview.limitPerBatch(maxBatchMb)).toBe(
      `≤ ${maxBatchMb} MB total`,
    )
    expect(MESSAGES.en.preview.limitMaxCount(MAX_BATCH_IMAGES)).toBe(
      `Max ${MAX_BATCH_IMAGES} images`,
    )
  })

  it('formats typed AppError instances in the active language', () => {
    const error = new AppError('fileTooLarge', 'fallback', {
      name: 'hero.png',
      limitMb: 40,
    })

    expect(formatWatermarkError(error, MESSAGES.en)).toBe(
      'File too large: hero.png (max 40MB per image)',
    )
    expect(formatWatermarkError(error, MESSAGES.zh)).toBe(
      '图片过大：hero.png（单张上限 40MB）',
    )
    expect(formatWatermarkError(new Error('boom'), MESSAGES.en)).toBe('boom')
    expect(formatWatermarkError('raw error', MESSAGES.zh)).toBe('raw error')
  })
})
