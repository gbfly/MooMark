/**
 * 亮色 / 深色主题切换与跨子域持久化工具。
 *
 * 约定：
 * - 默认始终使用浅色新拟态主题（`'light'`），不跟随系统 `prefers-color-scheme: dark`。
 * - 优先通过 `document.cookie` 读写共享键 `uucow-theme`（在 `uucow.com` 及其子域下设置
 *   `Domain=.uucow.com`，在 `localhost` 等本地环境下退化为当前域 Cookie）。
 * - 同时保留 `localStorage`（`moomark-theme`）作为回退与本地双写存储。
 */

export type ThemeMode = 'light' | 'dark'

export const THEME_COOKIE_NAME = 'uucow-theme'
export const THEME_STORAGE_KEY = 'moomark-theme'
export const SHARED_COOKIE_DOMAIN = '.uucow.com'
export const DEFAULT_THEME: ThemeMode = 'light'
const COOKIE_MAX_AGE_SECONDS = 31_536_000

const THEME_META_COLORS: Readonly<Record<ThemeMode, string>> = {
  light: '#e9eff7',
  dark: '#151b24',
}

export interface CookieLocationLike {
  readonly hostname: string
  readonly protocol?: string
}

export interface CookieDocumentLike {
  cookie: string
}

function getDefaultStorage(): Pick<Storage, 'getItem' | 'setItem'> | null {
  if (typeof window === 'undefined') {
    return null
  }
  try {
    return window.localStorage
  } catch {
    return null
  }
}

function getDefaultLocation(): CookieLocationLike | null {
  if (typeof window === 'undefined') {
    return null
  }
  return window.location
}

function getDefaultDocument(): CookieDocumentLike | undefined {
  return typeof document !== 'undefined' ? document : undefined
}

/** 计算主题 Cookie 应绑定的 Domain；非 uucow.com 域名（如 localhost）返回 null 以退化为当前域 */
export function getCookieDomain(hostname: string): string | null {
  const normalized = hostname.trim().toLowerCase()
  if (normalized === 'uucow.com' || normalized.endsWith('.uucow.com')) {
    return SHARED_COOKIE_DOMAIN
  }
  return null
}

/** 从 Cookie 字符串中解析主题偏好 */
export function readThemeFromCookie(cookieString: string): ThemeMode | null {
  if (!cookieString) {
    return null
  }
  const pairs = cookieString.split(';')
  for (const rawPair of pairs) {
    const eqIndex = rawPair.indexOf('=')
    if (eqIndex <= 0) {
      continue
    }
    const key = rawPair.slice(0, eqIndex).trim()
    if (key !== THEME_COOKIE_NAME) {
      continue
    }
    const value = rawPair.slice(eqIndex + 1).trim()
    if (value === 'light' || value === 'dark') {
      return value
    }
  }
  return null
}

/** 生成主题 Cookie 写入字符串 */
export function buildThemeCookieHeader(
  theme: ThemeMode,
  location: CookieLocationLike | null = getDefaultLocation(),
): string {
  const parts = [
    `${THEME_COOKIE_NAME}=${theme}`,
    'Path=/',
    `Max-Age=${COOKIE_MAX_AGE_SECONDS}`,
    'SameSite=Lax',
  ]

  if (location?.hostname) {
    const cookieDomain = getCookieDomain(location.hostname)
    if (cookieDomain) {
      parts.push(`Domain=${cookieDomain}`)
    }
  }

  if (location?.protocol === 'https:') {
    parts.push('Secure')
  }

  return parts.join('; ')
}

/** 读取已保存的主题偏好（Cookie 优先，localStorage 备用，默认 `'light'`） */
export function getSavedTheme(
  storage: Pick<Storage, 'getItem'> | null = getDefaultStorage(),
  doc: CookieDocumentLike | undefined = getDefaultDocument(),
): ThemeMode {
  if (doc) {
    try {
      const fromCookie = readThemeFromCookie(doc.cookie)
      if (fromCookie) {
        return fromCookie
      }
    } catch {
      // 忽略 Cookie 读取受限情况
    }
  }

  if (storage) {
    try {
      const saved = storage.getItem(THEME_STORAGE_KEY)
      if (saved === 'dark' || saved === 'light') {
        return saved
      }
    } catch {
      // 忽略隐私模式或配额受限时的存储异常
    }
  }

  return DEFAULT_THEME
}

/** 持久化主题偏好至 Cookie（主）与 `localStorage`（备用双写） */
export function persistTheme(
  theme: ThemeMode,
  storage: Pick<Storage, 'setItem'> | null = getDefaultStorage(),
  doc: CookieDocumentLike | undefined = getDefaultDocument(),
  location: CookieLocationLike | null = getDefaultLocation(),
): void {
  if (doc) {
    try {
      doc.cookie = buildThemeCookieHeader(theme, location)
    } catch {
      // 忽略 Cookie 写入受限情况
    }
  }

  if (storage) {
    try {
      storage.setItem(THEME_STORAGE_KEY, theme)
    } catch {
      // 忽略隐私模式或配额受限时的存储异常
    }
  }
}

/** 将主题应用到根节点 `data-theme` 与 `meta[name="theme-color"]` */
export function applyThemeToDocument(
  theme: ThemeMode,
  doc: Document | undefined = typeof document !== 'undefined'
    ? document
    : undefined,
): void {
  if (!doc) {
    return
  }
  doc.documentElement.dataset.theme = theme
  const themeMeta = doc.querySelector('meta[name="theme-color"]')
  if (themeMeta) {
    themeMeta.setAttribute('content', THEME_META_COLORS[theme])
  }
}
