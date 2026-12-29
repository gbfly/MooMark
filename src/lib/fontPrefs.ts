import {
  DEFAULT_WATERMARK_SETTINGS,
  isWatermarkFontId,
  type WatermarkFontId,
} from './watermark'

export const FONT_PREFS_STORAGE_KEY = 'moomark-font'

export interface FontPrefs {
  fontPreset: WatermarkFontId
  fontBold: boolean
  fontItalic: boolean
}

export const DEFAULT_FONT_PREFS: FontPrefs = {
  fontPreset: DEFAULT_WATERMARK_SETTINGS.fontPreset,
  fontBold: DEFAULT_WATERMARK_SETTINGS.fontBold,
  fontItalic: DEFAULT_WATERMARK_SETTINGS.fontItalic,
}

export function parseFontPrefs(raw: string | null | undefined): FontPrefs {
  if (!raw) {
    return DEFAULT_FONT_PREFS
  }

  try {
    const parsed = JSON.parse(raw) as Partial<FontPrefs> | null
    if (!parsed || typeof parsed !== 'object') {
      return DEFAULT_FONT_PREFS
    }

    return {
      fontPreset: isWatermarkFontId(parsed.fontPreset)
        ? parsed.fontPreset
        : DEFAULT_FONT_PREFS.fontPreset,
      fontBold:
        typeof parsed.fontBold === 'boolean'
          ? parsed.fontBold
          : DEFAULT_FONT_PREFS.fontBold,
      fontItalic:
        typeof parsed.fontItalic === 'boolean'
          ? parsed.fontItalic
          : DEFAULT_FONT_PREFS.fontItalic,
    }
  } catch {
    return DEFAULT_FONT_PREFS
  }
}

export function readFontPrefs(): FontPrefs {
  if (typeof window === 'undefined') {
    return DEFAULT_FONT_PREFS
  }
  try {
    return parseFontPrefs(window.localStorage.getItem(FONT_PREFS_STORAGE_KEY))
  } catch {
    return DEFAULT_FONT_PREFS
  }
}

export function persistFontPrefs(prefs: FontPrefs) {
  if (typeof window === 'undefined') {
    return
  }
  try {
    window.localStorage.setItem(FONT_PREFS_STORAGE_KEY, JSON.stringify(prefs))
  } catch {
    // Ignore storage quota or privacy-mode errors.
  }
}
