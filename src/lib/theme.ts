/**
 * 亮色 / 深色主题切换与持久化工具。
 *
 * 约定：
 * - 默认始终使用浅色新拟态主题（`'light'`），不跟随系统 `prefers-color-scheme: dark`。
 * - 用户手动切换后持久化至 `localStorage`（`moomark-theme`）。
 */

export type ThemeMode = 'light' | 'dark'

export const THEME_STORAGE_KEY = 'moomark-theme'
export const DEFAULT_THEME: ThemeMode = 'light'

const THEME_META_COLORS: Readonly<Record<ThemeMode, string>> = {
  light: '#e9eff7',
  dark: '#151b24',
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

/** 读取已保存的主题偏好；无历史记录或异常时默认返回 `'light'` */
export function getSavedTheme(
  storage: Pick<Storage, 'getItem'> | null = getDefaultStorage(),
): ThemeMode {
  if (!storage) {
    return DEFAULT_THEME
  }
  try {
    const saved = storage.getItem(THEME_STORAGE_KEY)
    return saved === 'dark' ? 'dark' : DEFAULT_THEME
  } catch {
    return DEFAULT_THEME
  }
}

/** 持久化主题偏好至 `localStorage` */
export function persistTheme(
  theme: ThemeMode,
  storage: Pick<Storage, 'setItem'> | null = getDefaultStorage(),
): void {
  if (!storage) {
    return
  }
  try {
    storage.setItem(THEME_STORAGE_KEY, theme)
  } catch {
    // 忽略隐私模式或配额受限时的存储异常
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
