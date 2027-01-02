import { AppError } from './errors'
import type { ErrorCode, ErrorParams } from './errors'
import type { WatermarkFontId } from './watermark'

export type Locale = 'en' | 'zh'

export const DEFAULT_LOCALE: Locale = 'zh'
export const LOCALE_STORAGE_KEY = 'moomark-locale'

export const DEFAULT_WATERMARK_TEXT: Record<Locale, string> = {
  en: 'Confidential',
  zh: '内部资料',
}

export interface Messages {
  meta: {
    htmlLang: string
    title: string
    description: string
  }
  brand: {
    name: string
    tagline: string
    portalLink: string
  }
  language: {
    groupLabel: string
    en: string
    zh: string
  }
  theme: {
    toggleLabel: string
    switchToLight: string
    switchToDark: string
  }
  topbar: {
    loading: string
    addImages: string
    selectImages: string
    clear: string
    closeNotice: string
  }
  preview: {
    paneLabel: string
    canvasLabel: (name: string) => string
    failed: (reason: string) => string
    retry: string
    dropOverlay: string
    dropzoneIdle: string
    dropzoneActive: string
    dropzoneHint: string
    importLimitsLabel: string
    limitPerImage: (maxMb: number) => string
    limitPerBatch: (maxMb: number) => string
    limitMaxCount: (maxCount: number) => string
  }
  thumbs: {
    listLabel: string
    previewImage: (name: string) => string
    removeImage: (name: string) => string
    addMore: string
  }
  controls: {
    paneLabel: string
    textLabel: string
    textPlaceholder: string
    fontLabel: string
    fontPresets: Record<WatermarkFontId, string>
    fontStyleLabel: string
    fontBold: string
    fontItalic: string
    fontHint: string
    sizeLabel: string
    opacityLabel: string
    rotationLabel: string
    colorLabel: string
    swatchesLabel: string
    selectColor: (color: string) => string
    customColorLabel: string
    exportSingle: string
    exportAll: (count: number) => string
    exporting: (current: number, total: number) => string
    cancelExport: string
    hintSingle: string
    hintBatch: string
    exportStripBadge: string
    verifyCleanSingle: string
    verifyCleanBatch: (checkedCount: number) => string
    verifyCleanPartial: (checkedCount: number, totalCount: number) => string
    verifyResidual: (count: number) => string
    verifyUnavailable: string
  }
  exif: {
    badgeLoading: string
    badgePresent: string
    badgeEmpty: string
    badgeGpsTag: string
    badgeAriaLabel: (state: 'loading' | 'empty' | 'present', hasGps: boolean) => string
    panelTitle: string
    detectedCount: (count: number) => string
    closePanel: string
    loading: string
    empty: string
    stripNotice: string
    unlistedNote: string
    unlistedOnlyNote: string
    gpsSectionTitle: string
    gpsLocalOnlyBadge: string
    gpsNone: string
    gpsDecimalLabel: string
    gpsDmsLabel: string
    gpsAltitudeLabel: string
    fields: {
      camera: string
      lens: string
      dateTaken: string
      artist: string
      copyright: string
      location: string
      description: string
      exposureTime: string
      fNumber: string
      iso: string
      focalLength: string
      exposureCompensation: string
      whiteBalance: string
      flash: string
      software: string
      orientation: string
      exifDimensions: string
    }
    focalLength35mm: (focalMm: string, eqMm: number) => string
    orientations: Record<1 | 2 | 3 | 4 | 5 | 6 | 7 | 8, string>
    orientationAutoNote: string
    exifPreRotationNote: string
    formatWithDetails: (base: string, details: string[]) => string
    whiteBalanceValues: {
      auto: string
      manual: string
      unknown: (raw: string) => string
    }
    flashValues: {
      noFunction: string
      fired: string
      didNotFire: string
      compulsory: string
      suppressed: string
      autoMode: string
      redEye: string
      returnDetected: string
      returnNotDetected: string
    }
  }
  notices: {
    busyExportingAdd: string
    busyImportingAdd: string
    batchLimitReached: (max: number) => string
    batchLimitSkipped: (max: number) => string
    totalSizeLimitSkipped: (maxMb: number) => string
    noneImported: string
    importedWithWarning: (count: number, warning: string) => string
    duplicateSkipped: (name: string) => string
    needImage: string
    needText: string
    exportCancelled: (succeeded: number, cancelled: number, failed: number) => string
    exportSuccessSingle: string
    exportSuccessBatch: (count: number) => string
    exportPartialError: (succeeded: number, failed: number, firstError: string) => string
  }
  errors: Record<ErrorCode, (params?: ErrorParams) => string>
  unknownFile: string
}

const en: Messages = {
  meta: {
    htmlLang: 'en',
    title: 'MooMark — Local Image Watermark Tool',
    description:
      'Pure frontend tiled image watermark tool. All processing runs locally in your browser; images are never uploaded.',
  },
  brand: {
    name: 'MooMark',
    tagline: '100% local · Images never leave your browser',
    portalLink: 'uucow Toolbox',
  },
  language: {
    groupLabel: 'Language',
    en: 'EN',
    zh: '中文',
  },
  theme: {
    toggleLabel: 'Appearance theme',
    switchToLight: 'Switch to light theme',
    switchToDark: 'Switch to dark theme',
  },
  topbar: {
    loading: 'Loading…',
    addImages: 'Add images',
    selectImages: 'Select images',
    clear: 'Clear',
    closeNotice: 'Dismiss notice',
  },
  preview: {
    paneLabel: 'Image preview',
    canvasLabel: (name) => `Watermark preview for ${name}`,
    failed: (reason) => `Preview failed: ${reason}`,
    retry: 'Retry',
    dropOverlay: 'Drop to add more images',
    dropzoneIdle: 'Click or drop images here',
    dropzoneActive: 'Release to import',
    dropzoneHint: 'PNG, JPG, JPEG · Multi-select · Ctrl+V to paste screenshots',
    importLimitsLabel: 'Import limits',
    limitPerImage: (maxMb) => `≤ ${maxMb} MB each`,
    limitPerBatch: (maxMb) => `≤ ${maxMb} MB total`,
    limitMaxCount: (maxCount) => `Max ${maxCount} images`,
  },
  thumbs: {
    listLabel: 'Imported images',
    previewImage: (name) => `Preview ${name}`,
    removeImage: (name) => `Remove ${name}`,
    addMore: 'Add more images',
  },
  controls: {
    paneLabel: 'Watermark settings',
    textLabel: 'Text',
    textPlaceholder: 'e.g. Confidential',
    fontLabel: 'Font',
    fontPresets: {
      heiti: 'Heiti',
      songti: 'Songti',
      kaiti: 'KaiTi',
      fangsong: 'FangSong',
      yuanti: 'Yuanti',
      lishu: 'LiShu',
      arial: 'Arial',
      times: 'Times',
      georgia: 'Georgia',
      verdana: 'Verdana',
      impact: 'Impact',
      mono: 'Mono',
    },
    fontStyleLabel: 'Style',
    fontBold: 'Bold',
    fontItalic: 'Italic',
    fontHint: 'Uses system fonts; glyphs may vary slightly across devices.',
    sizeLabel: 'Size',
    opacityLabel: 'Opacity',
    rotationLabel: 'Rotation',
    colorLabel: 'Color',
    swatchesLabel: 'Color presets',
    selectColor: (color) => `Select color ${color}`,
    customColorLabel: 'Custom color',
    exportSingle: 'Download image',
    exportAll: (count) => `Download all (${count})`,
    exporting: (current, total) => `Processing ${current}/${total}`,
    cancelExport: 'Cancel export',
    hintSingle:
      'Tiling adapts automatically. Original resolution and format are preserved; EXIF / XMP / IPTC / ICC metadata is stripped on export.',
    hintBatch:
      'Tiling adapts automatically. Exports trigger sequential downloads and strip EXIF / XMP / IPTC / ICC metadata.',
    exportStripBadge: 'Canvas re-encoding · Strips EXIF / GPS / XMP / IPTC',
    verifyCleanSingle: 'Verified: 0 metadata fields in exported file',
    verifyCleanBatch: (checkedCount) =>
      `Verified: 0 metadata fields across all ${checkedCount} exported files`,
    verifyCleanPartial: (checkedCount, totalCount) =>
      `Verified ${checkedCount}/${totalCount} files: 0 metadata fields`,
    verifyResidual: (count) =>
      `Warning: detected ${count} residual metadata ${count === 1 ? 'field' : 'fields'} in exported file`,
    verifyUnavailable: 'Export complete (metadata verification skipped)',
  },
  exif: {
    badgeLoading: 'Metadata …',
    badgePresent: 'Metadata',
    badgeEmpty: 'No metadata',
    badgeGpsTag: 'GPS',
    badgeAriaLabel: (state, hasGps) => {
      if (state === 'loading') {
        return 'Inspect image metadata (loading)'
      }
      if (state === 'empty') {
        return 'Inspect image metadata (no metadata detected)'
      }
      return hasGps
        ? 'Inspect image metadata (metadata detected, includes GPS location)'
        : 'Inspect image metadata (metadata detected)'
    },
    panelTitle: 'Image Metadata',
    detectedCount: (count) =>
      `${count} metadata ${count === 1 ? 'tag' : 'tags'} detected`,
    closePanel: 'Close metadata panel',
    loading: 'Reading metadata…',
    empty: 'No image metadata detected',
    stripNotice:
      'EXIF / GPS / XMP / IPTC and text metadata are automatically stripped via Canvas re-encoding on export.',
    unlistedNote:
      'Key fields are shown above (e.g. Make & Model combined); any remaining raw tags are also stripped automatically on export.',
    unlistedOnlyNote:
      'Only non-summary raw metadata tags were found (such as resolution, vendor, or text tags); they are also stripped automatically on export.',
    gpsSectionTitle: 'Contains GPS Location',
    gpsLocalOnlyBadge: 'Local only · Stripped on export',
    gpsNone: 'GPS: No location detected',
    gpsDecimalLabel: 'Decimal',
    gpsDmsLabel: 'DMS',
    gpsAltitudeLabel: 'Altitude',
    fields: {
      camera: 'Camera',
      lens: 'Lens',
      dateTaken: 'Date Taken',
      artist: 'Artist',
      copyright: 'Copyright',
      location: 'Location',
      description: 'Description',
      exposureTime: 'Exposure Time',
      fNumber: 'Aperture',
      iso: 'ISO',
      focalLength: 'Focal Length',
      exposureCompensation: 'Exposure Bias',
      whiteBalance: 'White Balance',
      flash: 'Flash',
      software: 'Software',
      orientation: 'EXIF Orientation',
      exifDimensions: 'EXIF Original Size',
    },
    focalLength35mm: (focalMm, eqMm) => `${focalMm} mm (${eqMm} mm eq.)`,
    orientations: {
      1: '1 · Normal (0°)',
      2: '2 · Mirror horizontal',
      3: '3 · Rotate 180°',
      4: '4 · Mirror vertical',
      5: '5 · Mirror horizontal & rotate 270° CW',
      6: '6 · Rotate 90° CW',
      7: '7 · Mirror horizontal & rotate 90° CW',
      8: '8 · Rotate 270° CW',
    },
    orientationAutoNote: 'auto-oriented in preview',
    exifPreRotationNote: 'pre-rotation',
    formatWithDetails: (base, details) =>
      details.length > 0 ? `${base} (${details.join(', ')})` : base,
    whiteBalanceValues: {
      auto: 'Auto',
      manual: 'Manual',
      unknown: (raw) => raw,
    },
    flashValues: {
      noFunction: 'No flash function',
      fired: 'Fired',
      didNotFire: 'Did not fire',
      compulsory: 'compulsory',
      suppressed: 'suppressed',
      autoMode: 'auto',
      redEye: 'red-eye reduction',
      returnDetected: 'return detected',
      returnNotDetected: 'return not detected',
    },
  },
  notices: {
    busyExportingAdd: 'Export in progress. Please wait before adding more images.',
    busyImportingAdd: 'Still loading the previous batch. Please wait a moment.',
    batchLimitReached: (max) => `You can import up to ${max} images at a time.`,
    batchLimitSkipped: (max) => `Reached the ${max}-image limit; remaining files were skipped.`,
    totalSizeLimitSkipped: (maxMb) =>
      `Reached the ${maxMb}MB total size limit; remaining files were skipped.`,
    noneImported: 'No images were imported.',
    importedWithWarning: (count, warning) =>
      `Imported ${count} ${count === 1 ? 'image' : 'images'}. ${warning}`,
    duplicateSkipped: (name) => `Skipped duplicate image: ${name}`,
    needImage: 'Please add an image first.',
    needText: 'Please enter watermark text.',
    exportCancelled: (succeeded, cancelled, failed) =>
      `Export canceled: started ${succeeded}, skipped ${cancelled}${failed > 0 ? `, failed ${failed}` : ''}.`,
    exportSuccessSingle: 'Started downloading the watermarked image.',
    exportSuccessBatch: (count) =>
      `Started downloading ${count} images. Allow multiple downloads if prompted by your browser.`,
    exportPartialError: (succeeded, failed, firstError) =>
      `${succeeded} succeeded, ${failed} failed${firstError ? `: ${firstError}` : ''}`,
  },
  errors: {
    canvasContextUnavailable: () => 'Canvas 2D context is unavailable.',
    thumbnailEncodeFailed: () => 'Failed to generate thumbnail.',
    imageDecodeFailed: () => 'Unable to decode image.',
    invalidImageSize: () => 'Invalid image dimensions.',
    emptyFile: (p) => `Empty file: ${p?.name ?? 'unknown file'}`,
    fileTooLarge: (p) =>
      `File too large: ${p?.name ?? 'unknown file'} (max ${p?.limitMb ?? 40}MB per image)`,
    unsupportedFormat: (p) =>
      `Unsupported format: ${p?.name ?? 'unknown file'} (only real PNG / JPG / JPEG images are supported)`,
    resolutionTooHigh: (p) =>
      `Resolution too high: ${p?.name ?? 'unknown file'} (${p?.width}×${p?.height}, max ~${p?.limitMp}MP)`,
    exportResolutionTooHigh: (p) =>
      `Resolution too high (${p?.width}×${p?.height}); exceeds safe browser export limit (~${p?.limitMp}MP).`,
    exportEncodeFailed: () =>
      'Export failed: image dimensions may exceed your browser Canvas limit. Try resizing the image and retrying.',
  },
  unknownFile: 'unknown file',
}

const zh: Messages = {
  meta: {
    htmlLang: 'zh-CN',
    title: 'MooMark 哞印 — 本地批量图片平铺水印工具',
    description:
      'MooMark 哞印：纯前端批量图片平铺水印工具，所有处理均在浏览器本地完成，图片不会上传。',
  },
  brand: {
    name: 'MooMark 哞印',
    tagline: '纯本地处理 · 图片不会上传',
    portalLink: 'uucow 哞工具箱',
  },
  language: {
    groupLabel: '语言',
    en: 'EN',
    zh: '中文',
  },
  theme: {
    toggleLabel: '主题外观',
    switchToLight: '切换到浅色主题',
    switchToDark: '切换到深色主题',
  },
  topbar: {
    loading: '载入中…',
    addImages: '添加图片',
    selectImages: '选择图片',
    clear: '清空',
    closeNotice: '关闭提示',
  },
  preview: {
    paneLabel: '图片预览',
    canvasLabel: (name) => `${name} 的水印预览`,
    failed: (reason) => `预览失败：${reason}`,
    retry: '重试',
    dropOverlay: '松开以添加更多图片',
    dropzoneIdle: '点击或拖拽图片到这里',
    dropzoneActive: '松开即可导入',
    dropzoneHint: '支持 PNG、JPG、JPEG · 可多选 · 支持 Ctrl+V 粘贴截图',
    importLimitsLabel: '导入限制',
    limitPerImage: (maxMb) => `单张 ≤ ${maxMb} MB`,
    limitPerBatch: (maxMb) => `单次 ≤ ${maxMb} MB`,
    limitMaxCount: (maxCount) => `最多 ${maxCount} 张`,
  },
  thumbs: {
    listLabel: '已导入图片',
    previewImage: (name) => `预览 ${name}`,
    removeImage: (name) => `移除 ${name}`,
    addMore: '添加更多图片',
  },
  controls: {
    paneLabel: '水印设置',
    textLabel: '文字',
    textPlaceholder: '例如：内部资料',
    fontLabel: '字体',
    fontPresets: {
      heiti: '黑体',
      songti: '宋体',
      kaiti: '楷体',
      fangsong: '仿宋',
      yuanti: '圆体',
      lishu: '隶书',
      arial: 'Arial',
      times: 'Times',
      georgia: 'Georgia',
      verdana: 'Verdana',
      impact: 'Impact',
      mono: '等宽',
    },
    fontStyleLabel: '样式',
    fontBold: '加粗',
    fontItalic: '斜体',
    fontHint: '使用系统内置字体，不同设备显示可能略有差异。',
    sizeLabel: '字号',
    opacityLabel: '透明',
    rotationLabel: '旋转',
    colorLabel: '颜色',
    swatchesLabel: '常用颜色',
    selectColor: (color) => `选择颜色 ${color}`,
    customColorLabel: '自定义颜色',
    exportSingle: '下载图片',
    exportAll: (count) => `下载全部 (${count})`,
    exporting: (current, total) => `处理中 ${current}/${total}`,
    cancelExport: '取消导出',
    hintSingle:
      '平铺密度自动适配，保留原图分辨率与格式，导出时会清除 EXIF / XMP / IPTC / ICC 等元数据。',
    hintBatch:
      '平铺密度自动适配，导出时将逐张触发下载，并清除 EXIF / XMP / IPTC / ICC 等元数据。',
    exportStripBadge: 'Canvas 重编码导出 · 自动清除 EXIF/GPS/XMP/IPTC',
    verifyCleanSingle: '已校验：导出文件 0 项元数据',
    verifyCleanBatch: (checkedCount) =>
      `已校验：全部 ${checkedCount} 张导出文件均含 0 项元数据`,
    verifyCleanPartial: (checkedCount, totalCount) =>
      `已校验 ${checkedCount}/${totalCount} 张：导出文件 0 项元数据`,
    verifyResidual: (count) =>
      `警告：导出文件中检测到 ${count} 项残留元数据`,
    verifyUnavailable: '已完成导出（元数据自检跳过）',
  },
  exif: {
    badgeLoading: '元数据 …',
    badgePresent: '含元数据',
    badgeEmpty: '无元数据',
    badgeGpsTag: 'GPS',
    badgeAriaLabel: (state, hasGps) => {
      if (state === 'loading') {
        return '查看图片元数据（读取中）'
      }
      if (state === 'empty') {
        return '查看图片元数据（无元数据）'
      }
      return hasGps
        ? '查看图片元数据（含元数据及 GPS 位置信息）'
        : '查看图片元数据（含元数据）'
    },
    panelTitle: '图片元数据',
    detectedCount: (count) => `检测到 ${count} 项元数据`,
    closePanel: '关闭元数据面板',
    loading: '正在读取元数据…',
    empty: '未检测到图片元数据',
    stripNotice: '导出时将通过 Canvas 重编码自动清除 EXIF / GPS / XMP / IPTC 等元数据。',
    unlistedNote:
      '以上为合并或精简后的主要字段，其余未列出的原始元数据标签同样会在导出时自动清除。',
    unlistedOnlyNote:
      '仅检测到非摘要类原始元数据标签（如分辨率、软件或文本标记），导出时同样会自动清除。',
    gpsSectionTitle: '含 GPS 位置信息',
    gpsLocalOnlyBadge: '仅本地显示 · 导出即清除',
    gpsNone: 'GPS：未检测到定位信息',
    gpsDecimalLabel: '十进制坐标',
    gpsDmsLabel: '度分秒',
    gpsAltitudeLabel: '海拔',
    fields: {
      camera: '相机',
      lens: '镜头',
      dateTaken: '拍摄时间',
      artist: '作者',
      copyright: '版权',
      location: '地点',
      description: '描述 / 备注',
      exposureTime: '曝光时间',
      fNumber: '光圈',
      iso: 'ISO',
      focalLength: '焦距',
      exposureCompensation: '曝光补偿',
      whiteBalance: '白平衡',
      flash: '闪光灯',
      software: '软件',
      orientation: 'EXIF 方向',
      exifDimensions: 'EXIF 原始尺寸',
    },
    focalLength35mm: (focalMm, eqMm) => `${focalMm} mm（等效 ${eqMm} mm）`,
    orientations: {
      1: '1 · 正常（0°）',
      2: '2 · 水平镜像',
      3: '3 · 旋转 180°',
      4: '4 · 垂直镜像',
      5: '5 · 水平镜像并逆时针旋转 90°',
      6: '6 · 顺时针旋转 90°',
      7: '7 · 水平镜像并顺时针旋转 90°',
      8: '8 · 逆时针旋转 90°',
    },
    orientationAutoNote: '预览已自动校正',
    exifPreRotationNote: 'EXIF 原始像素',
    formatWithDetails: (base, details) =>
      details.length > 0 ? `${base}（${details.join('，')}）` : base,
    whiteBalanceValues: {
      auto: '自动',
      manual: '手动',
      unknown: (raw) => raw,
    },
    flashValues: {
      noFunction: '无闪光功能',
      fired: '已闪光',
      didNotFire: '未闪光',
      compulsory: '强制',
      suppressed: '强制关闭',
      autoMode: '自动模式',
      redEye: '防红眼',
      returnDetected: '检测到回闪',
      returnNotDetected: '未检测到回闪',
    },
  },
  notices: {
    busyExportingAdd: '正在导出图片，请等待导出完成后再添加。',
    busyImportingAdd: '正在载入上一批图片，请稍候再试。',
    batchLimitReached: (max) => `一次最多导入 ${max} 张图片。`,
    batchLimitSkipped: (max) => `已达到 ${max} 张上限，其余图片已跳过。`,
    totalSizeLimitSkipped: (maxMb) =>
      `已达到总大小上限（${maxMb}MB），其余图片已跳过。`,
    noneImported: '未导入任何图片。',
    importedWithWarning: (count, warning) => `已导入 ${count} 张，${warning}`,
    duplicateSkipped: (name) => `已跳过重复图片：${name}`,
    needImage: '请先添加图片。',
    needText: '请输入水印文字。',
    exportCancelled: (succeeded, cancelled, failed) =>
      `已取消导出：已触发下载 ${succeeded} 张，未处理 ${cancelled} 张${failed > 0 ? `，失败 ${failed} 张` : ''}。`,
    exportSuccessSingle: '已触发加水印图片下载。',
    exportSuccessBatch: (count) =>
      `已触发 ${count} 张图片的下载，如被浏览器拦截请允许多个文件下载。`,
    exportPartialError: (succeeded, failed, firstError) =>
      `成功 ${succeeded} 张，失败 ${failed} 张${firstError ? `：${firstError}` : ''}`,
  },
  errors: {
    canvasContextUnavailable: () => '无法获取 Canvas 绘图上下文',
    thumbnailEncodeFailed: () => '无法生成缩略图',
    imageDecodeFailed: () => '无法解码图片',
    invalidImageSize: () => '图片尺寸无效',
    emptyFile: (p) => `文件为空：${p?.name ?? '未知文件'}`,
    fileTooLarge: (p) =>
      `图片过大：${p?.name ?? '未知文件'}（单张上限 ${p?.limitMb ?? 40}MB）`,
    unsupportedFormat: (p) =>
      `不支持的格式：${p?.name ?? '未知文件'}（仅支持真实 PNG / JPG / JPEG 图片）`,
    resolutionTooHigh: (p) =>
      `图片分辨率过高：${p?.name ?? '未知文件'}（${p?.width}×${p?.height}，上限约 ${p?.limitMp}MP）`,
    exportResolutionTooHigh: (p) =>
      `图片分辨率过高（${p?.width}×${p?.height}），超出浏览器安全导出上限（约 ${p?.limitMp}MP）`,
    exportEncodeFailed: () =>
      '导出失败：图片尺寸可能超出当前浏览器 Canvas 限制，请尝试缩小图片后重试。',
  },
  unknownFile: '未知文件',
}

export const MESSAGES: Record<Locale, Messages> = { en, zh }

export function parseStoredLocale(raw: string | null | undefined): Locale {
  return raw === 'zh' || raw === 'en' ? raw : DEFAULT_LOCALE
}

function getDefaultNavigator(): Pick<Navigator, 'language' | 'languages'> | null {
  return typeof navigator !== 'undefined' ? navigator : null
}

export function detectLocaleFromNavigator(
  nav: Pick<Navigator, 'language' | 'languages'> | null = getDefaultNavigator(),
): Locale {
  if (!nav) {
    return DEFAULT_LOCALE
  }
  const candidates = [
    ...(Array.isArray(nav.languages) ? nav.languages : []),
    nav.language,
  ].filter((item): item is string => typeof item === 'string' && item.trim().length > 0)

  if (candidates.some((lang) => lang.trim().toLowerCase().startsWith('zh'))) {
    return 'zh'
  }
  if (
    typeof nav.language === 'string' &&
    nav.language.trim().toLowerCase().startsWith('en')
  ) {
    return 'en'
  }
  return DEFAULT_LOCALE
}

export function readInitialLocale(
  storage: Pick<Storage, 'getItem'> | null =
    typeof window !== 'undefined' ? window.localStorage : null,
  nav: Pick<Navigator, 'language' | 'languages'> | null = getDefaultNavigator(),
): Locale {
  if (storage) {
    try {
      const saved = storage.getItem(LOCALE_STORAGE_KEY)
      if (saved === 'zh' || saved === 'en') {
        return saved
      }
    } catch {
      // Ignore storage read errors in restricted environments.
    }
  }
  return detectLocaleFromNavigator(nav)
}

export function persistLocale(locale: Locale) {
  if (typeof window === 'undefined') {
    return
  }
  try {
    window.localStorage.setItem(LOCALE_STORAGE_KEY, locale)
  } catch {
    // Ignore storage quota or privacy-mode errors.
  }
}

export function formatWatermarkError(error: unknown, messages: Messages) {
  if (error instanceof AppError) {
    return messages.errors[error.code](error.params)
  }
  if (error instanceof Error) {
    return error.message
  }
  return String(error)
}
