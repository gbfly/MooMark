import { describe, expect, it } from 'vitest'

import { DEFAULT_FONT_PREFS, parseFontPrefs } from './fontPrefs'

describe('fontPrefs helpers', () => {
  it('falls back to defaults for empty, malformed, or invalid values', () => {
    expect(parseFontPrefs(null)).toEqual(DEFAULT_FONT_PREFS)
    expect(parseFontPrefs('')).toEqual(DEFAULT_FONT_PREFS)
    expect(parseFontPrefs('not-json')).toEqual(DEFAULT_FONT_PREFS)
    expect(parseFontPrefs('{"fontPreset":"bad","fontBold":"yes"}')).toEqual(
      DEFAULT_FONT_PREFS,
    )
  })

  it('parses valid persisted font preset, bold, and italic settings', () => {
    expect(
      parseFontPrefs(
        JSON.stringify({
          fontPreset: 'songti',
          fontBold: false,
          fontItalic: true,
        }),
      ),
    ).toEqual({
      fontPreset: 'songti',
      fontBold: false,
      fontItalic: true,
    })
  })
})
