import { describe, expect, it } from 'vitest'

import {
  DEFAULT_THEME,
  THEME_STORAGE_KEY,
  applyThemeToDocument,
  getSavedTheme,
  persistTheme,
} from './theme'

describe('theme helpers', () => {
  it('defaults to light when no preference exists or storage fails', () => {
    expect(DEFAULT_THEME).toBe('light')
    expect(getSavedTheme(null)).toBe('light')
    expect(getSavedTheme({ getItem: () => null })).toBe('light')
    expect(getSavedTheme({ getItem: () => 'sepia' })).toBe('light')
    expect(
      getSavedTheme({
        getItem: () => {
          throw new Error('blocked')
        },
      }),
    ).toBe('light')
  })

  it('reads and persists dark and light preferences', () => {
    const store = new Map<string, string>()
    const storage = {
      getItem: (key: string) => store.get(key) ?? null,
      setItem: (key: string, value: string) => {
        store.set(key, value)
      },
    }

    expect(getSavedTheme(storage)).toBe('light')

    persistTheme('dark', storage)
    expect(store.get(THEME_STORAGE_KEY)).toBe('dark')
    expect(getSavedTheme(storage)).toBe('dark')

    persistTheme('light', storage)
    expect(store.get(THEME_STORAGE_KEY)).toBe('light')
    expect(getSavedTheme(storage)).toBe('light')
  })

  it('ignores storage write failures', () => {
    expect(() =>
      persistTheme('dark', {
        setItem: () => {
          throw new Error('quota')
        },
      }),
    ).not.toThrow()
    expect(() => persistTheme('dark', null)).not.toThrow()
  })

  it('applies theme to document root and theme-color meta', () => {
    const dataset: Record<string, string> = {}
    let metaContent = ''
    const doc = {
      documentElement: { dataset },
      querySelector: (selector: string) =>
        selector === 'meta[name="theme-color"]'
          ? {
              setAttribute: (_name: string, value: string) => {
                metaContent = value
              },
            }
          : null,
    } as unknown as Document

    applyThemeToDocument('dark', doc)
    expect(dataset.theme).toBe('dark')
    expect(metaContent).toBe('#151b24')

    applyThemeToDocument('light', doc)
    expect(dataset.theme).toBe('light')
    expect(metaContent).toBe('#e9eff7')
  })
})
