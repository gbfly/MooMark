import { describe, expect, it } from 'vitest'

import { AppError } from './errors'
import {
  DEFAULT_LOCALE,
  DEFAULT_WATERMARK_TEXT,
  MESSAGES,
  formatWatermarkError,
  parseStoredLocale,
} from './i18n'
import { WATERMARK_FONT_PRESETS } from './watermark'

describe('i18n helpers', () => {
  it('defaults to English and parses stored locale values safely', () => {
    expect(DEFAULT_LOCALE).toBe('en')
    expect(DEFAULT_WATERMARK_TEXT.en).toBe('Confidential')
    expect(DEFAULT_WATERMARK_TEXT.zh).toBe('内部资料')
    expect(parseStoredLocale('zh')).toBe('zh')
    expect(parseStoredLocale('en')).toBe('en')
    expect(parseStoredLocale('fr')).toBe('en')
    expect(parseStoredLocale(null)).toBe('en')
    expect(parseStoredLocale(undefined)).toBe('en')
  })

  it('keeps English and Chinese error code dictionaries and font labels in sync', () => {
    const presetIds = WATERMARK_FONT_PRESETS.map((preset) => preset.id).sort()
    expect(Object.keys(MESSAGES.en.errors).sort()).toEqual(
      Object.keys(MESSAGES.zh.errors).sort(),
    )
    expect(Object.keys(MESSAGES.en).sort()).toEqual(Object.keys(MESSAGES.zh).sort())
    expect(Object.keys(MESSAGES.en.controls.fontPresets).sort()).toEqual(presetIds)
    expect(Object.keys(MESSAGES.zh.controls.fontPresets).sort()).toEqual(presetIds)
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
