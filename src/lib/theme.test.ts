import { describe, expect, it } from 'vitest'

import {
  DEFAULT_THEME,
  THEME_COOKIE_NAME,
  THEME_STORAGE_KEY,
  applyThemeToDocument,
  buildThemeCookieHeader,
  getCookieDomain,
  getSavedTheme,
  persistTheme,
  readThemeFromCookie,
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

  it('prefers shared uucow-theme cookie, falls back to moomark-theme, and dual-writes', () => {
    const store = new Map<string, string>([[THEME_STORAGE_KEY, 'dark']])
    const storage = {
      getItem: (key: string) => store.get(key) ?? null,
      setItem: (key: string, value: string) => {
        store.set(key, value)
      },
    }

    expect(getCookieDomain('water.uucow.com')).toBe('.uucow.com')
    expect(getCookieDomain('localhost')).toBeNull()
    expect(readThemeFromCookie('foo=1; uucow-theme=light')).toBe('light')

    // Cookie overrides moomark-theme localStorage
    expect(getSavedTheme(storage, { cookie: 'uucow-theme=light' })).toBe('light')
    // Missing or invalid cookie falls back to moomark-theme localStorage
    expect(getSavedTheme(storage, { cookie: '' })).toBe('dark')
    expect(getSavedTheme(storage, { cookie: 'uucow-theme=bad' })).toBe('dark')

    // Dual-writes Domain=.uucow.com cookie + moomark-theme in production
    const prodDoc = { cookie: '' }
    persistTheme('dark', storage, prodDoc, {
      hostname: 'water.uucow.com',
      protocol: 'https:',
    })
    expect(prodDoc.cookie).toContain(`${THEME_COOKIE_NAME}=dark`)
    expect(prodDoc.cookie).toContain('Domain=.uucow.com')
    expect(prodDoc.cookie).toContain('Secure')
    expect(store.get(THEME_STORAGE_KEY)).toBe('dark')

    // Falls back to host-only cookie on localhost
    const localHeader = buildThemeCookieHeader('dark', {
      hostname: 'localhost',
      protocol: 'http:',
    })
    expect(localHeader).toContain(`${THEME_COOKIE_NAME}=dark`)
    expect(localHeader).not.toContain('Domain=')
    expect(localHeader).not.toContain('Secure')
  })
})
