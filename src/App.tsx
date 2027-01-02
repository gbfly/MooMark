import {
  startTransition,
  type ChangeEvent,
  type DragEvent,
  useCallback,
  useDeferredValue,
  useEffect,
  useRef,
  useState,
} from 'react'

import './App.css'
import { ExifPanel } from './components/ExifPanel'
import { ImportLimits } from './components/ImportLimits'
import { ThumbnailStrip } from './components/ThumbnailStrip'
import { AppError } from './lib/errors'
import {
  readExifFromBlob,
  verifyExportedBlob,
  type ExifMetadataSummary,
} from './lib/exif'
import {
  createId,
  delay,
  detectImageMimeType,
  downloadBlob,
  formatFileSize,
  isEditableElement,
  normalizeImageFile,
  runWithConcurrency,
} from './lib/files'
import {
  persistFontPrefs,
  readFontPrefs,
} from './lib/fontPrefs'
import {
  DEFAULT_WATERMARK_TEXT,
  MESSAGES,
  formatWatermarkError,
  persistLocale,
  readInitialLocale,
  type Locale,
} from './lib/i18n'
import { DecodedImageCache, decodeImageFile } from './lib/imageCache'
import {
  applyThemeToDocument,
  getSavedTheme,
  persistTheme,
  type ThemeMode,
} from './lib/theme'
import {
  DEFAULT_WATERMARK_SETTINGS,
  MAX_BATCH_BYTES,
  MAX_BATCH_IMAGES,
  MAX_IMAGE_BYTES,
  MAX_IMAGE_PIXELS,
  WATERMARK_COLOR_PRESETS,
  WATERMARK_FONT_PRESETS,
  buildExportFileName,
  createThumbnailUrl,
  drawWatermarkedFrame,
  fitImageIntoBox,
  renderWatermarkedBlob,
  toDisplayFormat,
} from './lib/watermark'
import type { WatermarkFontId, WatermarkSettings } from './lib/watermark'
import type { ExportProgress, NoticeState, SelectedImage } from './types'

type ExportVerificationSummary =
  | { kind: 'clean'; checkedCount: number; totalExported: number }
  | {
      kind: 'residual'
      residualFields: number
      checkedCount: number
      totalExported: number
    }
  | { kind: 'unavailable'; totalExported: number }

const PREVIEW_MAX_WIDTH = 1400
const PREVIEW_MAX_HEIGHT = 920
const PREVIEW_MAX_DPR = 2
const DOWNLOAD_GAP_MS = 120
const IMPORT_CONCURRENCY = 3
const DECODED_CACHE_LIMIT = 4

async function createImageFromFile(
  file: File,
  index: number,
  sourcePrefix = 'image',
): Promise<SelectedImage> {
  const fileName = file.name || 'unknown file'

  if (file.size === 0) {
    throw new AppError('emptyFile', `Empty file: ${fileName}`, {
      name: fileName,
    })
  }

  if (file.size > MAX_IMAGE_BYTES) {
    const limitMb = Math.round(MAX_IMAGE_BYTES / (1024 * 1024))
    throw new AppError(
      'fileTooLarge',
      `File too large: ${fileName} (max ${limitMb}MB)`,
      { name: fileName, limitMb },
    )
  }

  const detectedMimeType = await detectImageMimeType(file)
  if (!detectedMimeType) {
    throw new AppError('unsupportedFormat', `Unsupported format: ${fileName}`, {
      name: fileName,
    })
  }

  const normalizedFile = normalizeImageFile(
    file,
    detectedMimeType,
    index,
    sourcePrefix,
  )
  const decoded = await decodeImageFile(normalizedFile)

  try {
    if (decoded.width * decoded.height > MAX_IMAGE_PIXELS) {
      const limitMp = Math.round(MAX_IMAGE_PIXELS / 1_000_000)
      throw new AppError(
        'resolutionTooHigh',
        `Resolution too high: ${normalizedFile.name} (${decoded.width}×${decoded.height})`,
        {
          name: normalizedFile.name,
          width: decoded.width,
          height: decoded.height,
          limitMp,
        },
      )
    }

    const thumbnailUrl = await createThumbnailUrl(
      decoded.source,
      decoded.width,
      decoded.height,
      detectedMimeType,
    )

    return {
      id: createId(),
      sourceKey: `${normalizedFile.name}:${normalizedFile.size}:${normalizedFile.lastModified}`,
      name: normalizedFile.name,
      mimeType: detectedMimeType,
      width: decoded.width,
      height: decoded.height,
      sizeBytes: normalizedFile.size,
      file: normalizedFile,
      thumbnailUrl,
    }
  } finally {
    decoded.close()
  }
}

function App() {
  const [locale, setLocale] = useState<Locale>(() => readInitialLocale())
  const [theme, setTheme] = useState<ThemeMode>(() => getSavedTheme())
  const [images, setImages] = useState<SelectedImage[]>([])
  const [currentImageId, setCurrentImageId] = useState<string | null>(null)
  const [settings, setSettings] = useState<WatermarkSettings>(() => {
    const initialLocale = readInitialLocale()
    const initialFontPrefs = readFontPrefs()
    return {
      ...DEFAULT_WATERMARK_SETTINGS,
      ...initialFontPrefs,
      text: DEFAULT_WATERMARK_TEXT[initialLocale],
    }
  })
  const [notice, setNotice] = useState<NoticeState | null>(null)
  const [isImporting, setIsImporting] = useState(false)
  const [isDragging, setIsDragging] = useState(false)
  const [exportProgress, setExportProgress] = useState<ExportProgress>({
    running: false,
    current: 0,
    total: 0,
  })
  const [previewError, setPreviewError] = useState<string | null>(null)
  const [previewRetryToken, setPreviewRetryToken] = useState(0)
  const [exifById, setExifById] = useState<Record<string, ExifMetadataSummary>>({})
  const [exifPanelOpen, setExifPanelOpen] = useState(false)
  const [exportVerification, setExportVerification] =
    useState<ExportVerificationSummary | null>(null)

  const canvasRef = useRef<HTMLCanvasElement | null>(null)
  const fileInputRef = useRef<HTMLInputElement | null>(null)
  const dragDepthRef = useRef(0)
  const decodedImageCacheRef = useRef<DecodedImageCache | null>(null)
  const activeThumbnailUrlsRef = useRef(new Set<string>())
  const imagesRef = useRef<SelectedImage[]>([])
  const currentImageIdRef = useRef<string | null>(null)
  const isImportingRef = useRef(false)
  const isExportingRef = useRef(false)
  const exportCancelRef = useRef(false)
  const mountedRef = useRef(true)
  const messagesRef = useRef(MESSAGES[locale])

  if (!decodedImageCacheRef.current) {
    decodedImageCacheRef.current = new DecodedImageCache(DECODED_CACHE_LIMIT)
  }

  const t = MESSAGES[locale]
  const previewSettings = useDeferredValue(settings)
  const currentImage = images.find((item) => item.id === currentImageId) ?? null
  const currentImageIndex = currentImage
    ? images.findIndex((item) => item.id === currentImage.id) + 1
    : 0
  const currentExifSummary = currentImage
    ? (exifById[currentImage.id] ?? null)
    : null
  const isExifLoading = Boolean(currentImage && currentExifSummary === null)
  const hasExifData = Boolean(
    currentExifSummary &&
      (currentExifSummary.rawTagCount > 0 || currentExifSummary.fieldCount > 0),
  )
  const hasExifGps = Boolean(currentExifSummary?.gps)
  const exifBadgeState: 'loading' | 'empty' | 'present' = isExifLoading
    ? 'loading'
    : hasExifData
      ? 'present'
      : 'empty'
  const isBusy = isImporting || exportProgress.running

  useEffect(() => {
    messagesRef.current = t
    persistLocale(locale)
    document.documentElement.lang = t.meta.htmlLang
    document.title = t.meta.title
    const descriptionMeta = document.querySelector('meta[name="description"]')
    if (descriptionMeta) {
      descriptionMeta.setAttribute('content', t.meta.description)
    }
  }, [locale, t])

  useEffect(() => {
    applyThemeToDocument(theme)
  }, [theme])

  useEffect(() => {
    persistFontPrefs({
      fontPreset: settings.fontPreset,
      fontBold: settings.fontBold,
      fontItalic: settings.fontItalic,
    })
  }, [settings.fontPreset, settings.fontBold, settings.fontItalic])

  useEffect(() => {
    if (!currentImage) {
      return
    }
    const targetId = currentImage.id
    if (exifById[targetId] !== undefined) {
      return
    }

    let cancelled = false
    void readExifFromBlob(currentImage.file, currentImage.mimeType).then(
      (summary) => {
        if (cancelled || !mountedRef.current) {
          return
        }
        setExifById((prev) =>
          prev[targetId] !== undefined ? prev : { ...prev, [targetId]: summary },
        )
      },
    )

    return () => {
      cancelled = true
    }
  }, [currentImage, exifById])

  const handleLocaleChange = useCallback(
    (nextLocale: Locale) => {
      if (nextLocale === locale) {
        return
      }
      const prevDefaultText = DEFAULT_WATERMARK_TEXT[locale]
      const nextDefaultText = DEFAULT_WATERMARK_TEXT[nextLocale]
      setLocale(nextLocale)
      setNotice(null)
      // Update the watermark text only when the user is still using the default placeholder.
      if (!isExportingRef.current) {
        setSettings((previous) =>
          previous.text === prevDefaultText
            ? { ...previous, text: nextDefaultText }
            : previous,
        )
      }
    },
    [locale],
  )

  const handleThemeToggle = useCallback(() => {
    const nextTheme: ThemeMode = theme === 'dark' ? 'light' : 'dark'
    setTheme(nextTheme)
    persistTheme(nextTheme)
  }, [theme])

  const setImagesSync = useCallback((nextImages: SelectedImage[]) => {
    imagesRef.current = nextImages
    startTransition(() => {
      setImages(nextImages)
    })
  }, [])

  const setCurrentImageIdSync = useCallback((nextId: string | null) => {
    currentImageIdRef.current = nextId
    startTransition(() => {
      setCurrentImageId(nextId)
    })
  }, [])

  useEffect(() => {
    mountedRef.current = true
    const decodedImageCache = decodedImageCacheRef.current
    const activeThumbnailUrls = activeThumbnailUrlsRef.current

    return () => {
      mountedRef.current = false
      exportCancelRef.current = true
      for (const url of activeThumbnailUrls) {
        URL.revokeObjectURL(url)
      }
      activeThumbnailUrls.clear()
      decodedImageCache?.clear()
    }
  }, [])

  // Reset drag overlay if the user cancels dragging outside the window.
  useEffect(() => {
    function resetDragState() {
      dragDepthRef.current = 0
      setIsDragging(false)
    }

    window.addEventListener('dragend', resetDragState)
    window.addEventListener('blur', resetDragState)
    return () => {
      window.removeEventListener('dragend', resetDragState)
      window.removeEventListener('blur', resetDragState)
    }
  }, [])

  const importFiles = useCallback(
    async (rawFiles: File[], sourcePrefix = 'image') => {
      if (rawFiles.length === 0) {
        return
      }

      const activeMessages = messagesRef.current

      if (isExportingRef.current) {
        setNotice({ kind: 'info', text: activeMessages.notices.busyExportingAdd })
        return
      }

      if (isImportingRef.current) {
        setNotice({ kind: 'info', text: activeMessages.notices.busyImportingAdd })
        return
      }

      const currentList = imagesRef.current
      const remainingSlots = MAX_BATCH_IMAGES - currentList.length
      if (remainingSlots <= 0) {
        setNotice({
          kind: 'error',
          text: activeMessages.notices.batchLimitReached(MAX_BATCH_IMAGES),
        })
        return
      }

      const currentTotalBytes = currentList.reduce(
        (sum, item) => sum + item.sizeBytes,
        0,
      )
      const warnings: string[] = []
      const candidates: Array<{ file: File; index: number }> = []
      let plannedBytes = currentTotalBytes

      for (const [index, file] of rawFiles.entries()) {
        if (candidates.length >= remainingSlots) {
          warnings.push(activeMessages.notices.batchLimitSkipped(MAX_BATCH_IMAGES))
          break
        }

        const fileName = file.name || activeMessages.unknownFile

        if (file.size === 0) {
          warnings.push(activeMessages.errors.emptyFile({ name: fileName }))
          continue
        }

        if (file.size > MAX_IMAGE_BYTES) {
          const limitMb = Math.round(MAX_IMAGE_BYTES / (1024 * 1024))
          warnings.push(
            activeMessages.errors.fileTooLarge({ name: fileName, limitMb }),
          )
          continue
        }

        if (plannedBytes + file.size > MAX_BATCH_BYTES) {
          const maxMb = Math.round(MAX_BATCH_BYTES / (1024 * 1024))
          warnings.push(activeMessages.notices.totalSizeLimitSkipped(maxMb))
          break
        }

        plannedBytes += file.size
        candidates.push({ file, index })
      }

      if (candidates.length === 0) {
        setNotice({
          kind: 'error',
          text: warnings[0] ?? activeMessages.notices.noneImported,
        })
        return
      }

      isImportingRef.current = true
      setIsImporting(true)
      setNotice(null)

      try {
        const settled = await runWithConcurrency(
          candidates,
          IMPORT_CONCURRENCY,
          (entry) => createImageFromFile(entry.file, entry.index, sourcePrefix),
        )

        if (!mountedRef.current) {
          for (const result of settled) {
            if (result.status === 'fulfilled') {
              URL.revokeObjectURL(result.value.thumbnailUrl)
            }
          }
          return
        }

        const latestMessages = messagesRef.current
        const latestList = imagesRef.current
        const knownKeys = new Set(latestList.map((item) => item.sourceKey))
        const availableSlots = Math.max(0, MAX_BATCH_IMAGES - latestList.length)
        const accepted: SelectedImage[] = []

        for (const result of settled) {
          if (result.status === 'rejected') {
            warnings.push(formatWatermarkError(result.reason, latestMessages))
            continue
          }

          const item = result.value

          if (accepted.length >= availableSlots) {
            URL.revokeObjectURL(item.thumbnailUrl)
            warnings.push(latestMessages.notices.batchLimitSkipped(MAX_BATCH_IMAGES))
            continue
          }

          if (knownKeys.has(item.sourceKey)) {
            URL.revokeObjectURL(item.thumbnailUrl)
            warnings.push(latestMessages.notices.duplicateSkipped(item.name))
            continue
          }

          knownKeys.add(item.sourceKey)
          activeThumbnailUrlsRef.current.add(item.thumbnailUrl)
          accepted.push(item)
        }

        if (accepted.length > 0) {
          setImagesSync([...latestList, ...accepted])
          if (!currentImageIdRef.current) {
            setCurrentImageIdSync(accepted[0].id)
          }
        }

        if (accepted.length === 0) {
          setNotice({
            kind: 'error',
            text: warnings[0] ?? latestMessages.notices.noneImported,
          })
        } else if (warnings.length > 0) {
          setNotice({
            kind: 'info',
            text: latestMessages.notices.importedWithWarning(
              accepted.length,
              warnings[0],
            ),
          })
        }
      } catch (error) {
        if (mountedRef.current) {
          setNotice({
            kind: 'error',
            text: formatWatermarkError(error, messagesRef.current),
          })
        }
      } finally {
        isImportingRef.current = false
        if (mountedRef.current) {
          setIsImporting(false)
        }
      }
    },
    [setCurrentImageIdSync, setImagesSync],
  )

  useEffect(() => {
    function handlePaste(event: ClipboardEvent) {
      if (isEditableElement(event.target)) {
        return
      }

      if (isImportingRef.current || isExportingRef.current) {
        return
      }

      const items = Array.from(event.clipboardData?.items ?? [])
      const imageFiles = items
        .filter((item) => item.kind === 'file' && item.type.startsWith('image/'))
        .map((item) => item.getAsFile())
        .filter((file): file is File => file !== null)

      if (imageFiles.length === 0) {
        return
      }

      event.preventDefault()
      void importFiles(imageFiles, 'paste')
    }

    window.addEventListener('paste', handlePaste)
    return () => window.removeEventListener('paste', handlePaste)
  }, [importFiles])

  useEffect(() => {
    const canvasNode = canvasRef.current
    if (!canvasNode || !currentImage) {
      return
    }

    let cancelled = false
    let rafId = 0

    function clearCanvas() {
      if (!canvasNode) {
        return
      }
      const ctx = canvasNode.getContext('2d')
      ctx?.clearRect(0, 0, canvasNode.width, canvasNode.height)
    }

    async function renderPreview() {
      if (!currentImage || !canvasNode) {
        return
      }

      const cache = decodedImageCacheRef.current
      if (!cache) {
        return
      }

      try {
        let decoded = cache.get(currentImage.id)

        if (!decoded) {
          const freshDecoded = await decodeImageFile(currentImage.file)
          if (cancelled || !mountedRef.current) {
            freshDecoded.close()
            return
          }
          cache.set(currentImage.id, freshDecoded)
          decoded = freshDecoded
        }

        if (cancelled) {
          return
        }

        const dpr = Math.min(window.devicePixelRatio || 1, PREVIEW_MAX_DPR)
        const fitted = fitImageIntoBox(
          decoded.width,
          decoded.height,
          PREVIEW_MAX_WIDTH * dpr,
          PREVIEW_MAX_HEIGHT * dpr,
        )

        if (canvasNode.width !== fitted.width) {
          canvasNode.width = fitted.width
        }
        if (canvasNode.height !== fitted.height) {
          canvasNode.height = fitted.height
        }

        const context = canvasNode.getContext('2d')
        if (!context) {
          throw new AppError(
            'canvasContextUnavailable',
            'Canvas 2D context is unavailable.',
          )
        }

        drawWatermarkedFrame(
          context,
          decoded.source,
          fitted.width,
          fitted.height,
          previewSettings,
          fitted.scale,
        )
        setPreviewError(null)
      } catch (error) {
        if (!cancelled) {
          clearCanvas()
          setPreviewError(formatWatermarkError(error, messagesRef.current))
        }
      }
    }

    rafId = window.requestAnimationFrame(() => {
      void renderPreview()
    })

    return () => {
      cancelled = true
      window.cancelAnimationFrame(rafId)
    }
  }, [currentImage, previewSettings, previewRetryToken])

  const openFilePicker = useCallback(() => {
    if (isImportingRef.current || isExportingRef.current) {
      return
    }
    fileInputRef.current?.click()
  }, [])

  function handleFileInputChange(event: ChangeEvent<HTMLInputElement>) {
    const files = Array.from(event.target.files ?? [])
    event.target.value = ''
    void importFiles(files)
  }

  function handleDragEnter(event: DragEvent<HTMLDivElement>) {
    event.preventDefault()
    if (isImportingRef.current || isExportingRef.current) {
      return
    }
    if (!event.dataTransfer.types.includes('Files')) {
      return
    }
    dragDepthRef.current += 1
    setIsDragging(true)
  }

  function handleDragOver(event: DragEvent<HTMLDivElement>) {
    event.preventDefault()
    event.dataTransfer.dropEffect =
      isImportingRef.current || isExportingRef.current ? 'none' : 'copy'
  }

  function handleDragLeave(event: DragEvent<HTMLDivElement>) {
    event.preventDefault()
    if (dragDepthRef.current === 0) {
      return
    }
    dragDepthRef.current = Math.max(0, dragDepthRef.current - 1)
    if (dragDepthRef.current === 0) {
      setIsDragging(false)
    }
  }

  function handleDrop(event: DragEvent<HTMLDivElement>) {
    event.preventDefault()
    dragDepthRef.current = 0
    setIsDragging(false)

    if (isImportingRef.current || isExportingRef.current) {
      return
    }

    const files = Array.from(event.dataTransfer.files)
    void importFiles(files)
  }

  const handleSelectImage = useCallback(
    (imageId: string) => {
      setPreviewError(null)
      setCurrentImageIdSync(imageId)
    },
    [setCurrentImageIdSync],
  )

  const handleRemoveImage = useCallback(
    (imageId: string) => {
      if (isImportingRef.current || isExportingRef.current) {
        return
      }

      decodedImageCacheRef.current?.delete(imageId)
      const currentList = imagesRef.current
      const target = currentList.find((item) => item.id === imageId)
      if (target) {
        activeThumbnailUrlsRef.current.delete(target.thumbnailUrl)
        URL.revokeObjectURL(target.thumbnailUrl)
      }

      const nextImages = currentList.filter((item) => item.id !== imageId)
      setImagesSync(nextImages)
      setExifById((prev) => {
        if (!(imageId in prev)) {
          return prev
        }
        const next = { ...prev }
        delete next[imageId]
        return next
      })

      if (nextImages.length === 0) {
        setExifPanelOpen(false)
        setExportVerification(null)
      }

      if (imageId === currentImageIdRef.current) {
        setPreviewError(null)
        setCurrentImageIdSync(nextImages[0]?.id ?? null)
      }
    },
    [setCurrentImageIdSync, setImagesSync],
  )

  function clearImages() {
    if (
      imagesRef.current.length === 0 ||
      isImportingRef.current ||
      isExportingRef.current
    ) {
      return
    }

    for (const item of imagesRef.current) {
      activeThumbnailUrlsRef.current.delete(item.thumbnailUrl)
      URL.revokeObjectURL(item.thumbnailUrl)
    }
    decodedImageCacheRef.current?.clear()

    setImagesSync([])
    setCurrentImageIdSync(null)
    setExifById({})
    setExifPanelOpen(false)
    setExportVerification(null)
    setPreviewError(null)
    setNotice(null)
  }

  function updateSetting<Key extends keyof WatermarkSettings>(
    key: Key,
    value: WatermarkSettings[Key],
  ) {
    if (isExportingRef.current) {
      return
    }
    setSettings((previous) => ({
      ...previous,
      [key]: value,
    }))
  }

  function handleCancelExport() {
    exportCancelRef.current = true
  }

  async function handleExport() {
    if (isImportingRef.current || isExportingRef.current) {
      return
    }

    const activeMessages = messagesRef.current
    const exportImages = [...imagesRef.current]
    if (exportImages.length === 0) {
      setNotice({ kind: 'error', text: activeMessages.notices.needImage })
      return
    }

    if (!settings.text.trim()) {
      setNotice({ kind: 'error', text: activeMessages.notices.needText })
      return
    }

    const exportSettings = { ...settings }
    const cache = decodedImageCacheRef.current
    exportCancelRef.current = false
    isExportingRef.current = true
    setNotice(null)
    setExportVerification(null)
    setExportProgress({ running: true, current: 0, total: exportImages.length })

    const reservedNames = new Set<string>()
    let succeeded = 0
    let failed = 0
    let cancelledCount = 0
    let firstError = ''
    let verifiedCount = 0
    let residualFields = 0

    try {
      for (const [index, item] of exportImages.entries()) {
        if (exportCancelRef.current || !mountedRef.current) {
          cancelledCount = exportImages.length - index
          break
        }

        setExportProgress({
          running: true,
          current: index + 1,
          total: exportImages.length,
        })

        try {
          let decoded = cache?.get(item.id)

          if (!decoded) {
            const freshDecoded = await decodeImageFile(item.file)
            if (exportCancelRef.current || !mountedRef.current) {
              freshDecoded.close()
              cancelledCount = exportImages.length - index
              break
            }
            cache?.set(item.id, freshDecoded)
            decoded = freshDecoded
          }

          const blob = await renderWatermarkedBlob(
            decoded.source,
            decoded.width,
            decoded.height,
            item.mimeType,
            exportSettings,
          )
          const fileName = buildExportFileName(item.name, reservedNames)
          downloadBlob(blob, fileName)
          succeeded += 1

          const verification = await verifyExportedBlob(blob, item.mimeType)
          if (verification.status === 'clean') {
            verifiedCount += 1
          } else if (verification.status === 'residual') {
            verifiedCount += 1
            residualFields += verification.fieldCount
          }

          if (exportImages.length > 1 && index < exportImages.length - 1) {
            await delay(DOWNLOAD_GAP_MS)
          }
        } catch (error) {
          failed += 1
          if (!firstError) {
            firstError = formatWatermarkError(error, messagesRef.current)
          }
        }
      }
    } finally {
      isExportingRef.current = false
      exportCancelRef.current = false
      if (mountedRef.current) {
        setExportProgress({ running: false, current: 0, total: 0 })
      }
    }

    if (!mountedRef.current) {
      return
    }

    const latestMessages = messagesRef.current

    let verificationSummary: ExportVerificationSummary | null = null
    if (succeeded > 0) {
      verificationSummary =
        residualFields > 0
          ? {
              kind: 'residual',
              residualFields,
              checkedCount: verifiedCount,
              totalExported: succeeded,
            }
          : verifiedCount > 0
            ? {
                kind: 'clean',
                checkedCount: verifiedCount,
                totalExported: succeeded,
              }
            : {
                kind: 'unavailable',
                totalExported: succeeded,
              }
      setExportVerification(verificationSummary)
    }

    if (cancelledCount > 0) {
      setNotice({
        kind: 'info',
        text: latestMessages.notices.exportCancelled(
          succeeded,
          cancelledCount,
          failed,
        ),
      })
    } else if (failed === 0) {
      if (verificationSummary?.kind === 'residual') {
        setNotice({
          kind: 'error',
          text: latestMessages.controls.verifyResidual(
            verificationSummary.residualFields,
          ),
        })
      } else {
        const baseText =
          succeeded === 1
            ? latestMessages.notices.exportSuccessSingle
            : latestMessages.notices.exportSuccessBatch(succeeded)
        const verifyText =
          verificationSummary?.kind === 'clean'
            ? verificationSummary.totalExported === 1
              ? latestMessages.controls.verifyCleanSingle
              : verificationSummary.checkedCount ===
                  verificationSummary.totalExported
                ? latestMessages.controls.verifyCleanBatch(
                    verificationSummary.checkedCount,
                  )
                : latestMessages.controls.verifyCleanPartial(
                    verificationSummary.checkedCount,
                    verificationSummary.totalExported,
                  )
            : ''
        setNotice({
          kind: 'success',
          text: verifyText ? `${baseText} ${verifyText}` : baseText,
        })
      }
    } else {
      setNotice({
        kind: 'error',
        text: latestMessages.notices.exportPartialError(
          succeeded,
          failed,
          firstError,
        ),
      })
    }
  }

  const canExport =
    images.length > 0 && settings.text.trim().length > 0 && !isBusy
  const exportLabel = exportProgress.running
    ? t.controls.exporting(exportProgress.current, exportProgress.total)
    : images.length > 1
      ? t.controls.exportAll(images.length)
      : t.controls.exportSingle

  const exportVerifyText = exportVerification
    ? exportVerification.kind === 'residual'
      ? t.controls.verifyResidual(exportVerification.residualFields)
      : exportVerification.kind === 'clean'
        ? exportVerification.totalExported === 1
          ? t.controls.verifyCleanSingle
          : exportVerification.checkedCount === exportVerification.totalExported
            ? t.controls.verifyCleanBatch(exportVerification.checkedCount)
            : t.controls.verifyCleanPartial(
                exportVerification.checkedCount,
                exportVerification.totalExported,
              )
        : t.controls.verifyUnavailable
    : null

  return (
    <div
      className={`app ${isDragging ? 'app-dragging' : ''}`}
      onDragEnter={handleDragEnter}
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
      onDrop={handleDrop}
    >
      <input
        ref={fileInputRef}
        className="visually-hidden"
        type="file"
        accept=".png,.jpg,.jpeg,image/png,image/jpeg"
        multiple
        onChange={handleFileInputChange}
      />

      <header className="topbar">
        <div className="brand">
          <img
            className="brand-icon"
            src="/favicon.svg"
            alt=""
            width={28}
            height={28}
          />
          <div className="brand-copy">
            <h1>{t.brand.name}</h1>
            <span>{t.brand.tagline}</span>
          </div>
        </div>

        <div className="topbar-actions">
          <a className="portal-link" href="https://uucow.com/">
            <span aria-hidden="true">←</span> {t.brand.portalLink}
          </a>
          <div
            className="lang-switch"
            role="group"
            aria-label={t.language.groupLabel}
          >
            <button
              className={`lang-btn ${locale === 'en' ? 'lang-btn-active' : ''}`}
              type="button"
              aria-pressed={locale === 'en'}
              onClick={() => handleLocaleChange('en')}
            >
              {t.language.en}
            </button>
            <button
              className={`lang-btn ${locale === 'zh' ? 'lang-btn-active' : ''}`}
              type="button"
              aria-pressed={locale === 'zh'}
              onClick={() => handleLocaleChange('zh')}
            >
              {t.language.zh}
            </button>
          </div>
          <button
            className="theme-toggle"
            type="button"
            data-testid="theme-toggle"
            aria-label={
              theme === 'dark'
                ? `${t.theme.toggleLabel}: ${t.theme.switchToLight}`
                : `${t.theme.toggleLabel}: ${t.theme.switchToDark}`
            }
            aria-pressed={theme === 'dark'}
            title={
              theme === 'dark' ? t.theme.switchToLight : t.theme.switchToDark
            }
            onClick={handleThemeToggle}
          >
            {theme === 'dark' ? (
              <svg
                width="19"
                height="19"
                viewBox="0 0 24 24"
                fill="none"
                aria-hidden="true"
              >
                <circle
                  cx="12"
                  cy="12"
                  r="4"
                  stroke="currentColor"
                  strokeWidth="1.8"
                />
                <path
                  d="M12 3v2M12 19v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M3 12h2M19 12h2M4.93 19.07l1.41-1.41M17.66 6.34l1.41-1.41"
                  stroke="currentColor"
                  strokeWidth="1.8"
                  strokeLinecap="round"
                />
              </svg>
            ) : (
              <svg
                width="19"
                height="19"
                viewBox="0 0 24 24"
                fill="none"
                aria-hidden="true"
              >
                <path
                  d="M20.35 14.7A8.5 8.5 0 0 1 9.3 3.65a8.5 8.5 0 1 0 11.05 11.05Z"
                  stroke="currentColor"
                  strokeWidth="1.8"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </svg>
            )}
          </button>
          <button
            className="btn btn-secondary"
            type="button"
            onClick={openFilePicker}
            disabled={isBusy}
          >
            {isImporting
              ? t.topbar.loading
              : images.length > 0
                ? t.topbar.addImages
                : t.topbar.selectImages}
          </button>
          {images.length > 0 ? (
            <button
              className="btn btn-ghost"
              type="button"
              onClick={clearImages}
              disabled={isBusy}
            >
              {t.topbar.clear}
            </button>
          ) : null}
        </div>
      </header>

      {notice ? (
        <div
          className={`notice notice-${notice.kind}`}
          role={notice.kind === 'error' ? 'alert' : 'status'}
          aria-live={notice.kind === 'error' ? 'assertive' : 'polite'}
        >
          <span>{notice.text}</span>
          <button
            className="notice-close"
            type="button"
            onClick={() => setNotice(null)}
            aria-label={t.topbar.closeNotice}
          >
            ×
          </button>
        </div>
      ) : null}

      <main className="layout">
        <section className="preview-pane" aria-label={t.preview.paneLabel}>
          {currentImage ? (
            <>
              <div className="preview-bar">
                <span className="preview-name" title={currentImage.name}>
                  {currentImage.name}
                </span>
                <div className="preview-bar-side">
                  <span className="preview-meta">
                    {currentImageIndex}/{images.length} · {currentImage.width} ×{' '}
                    {currentImage.height} ·{' '}
                    {toDisplayFormat(currentImage.mimeType)} ·{' '}
                    {formatFileSize(currentImage.sizeBytes)}
                  </span>
                  <button
                    type="button"
                    className={`exif-trigger ${exifPanelOpen ? 'exif-trigger-open' : ''} ${exifBadgeState === 'present' ? 'exif-trigger-has-data' : exifBadgeState === 'empty' ? 'exif-trigger-empty' : ''} ${hasExifGps ? 'exif-trigger-has-gps' : ''}`}
                    data-testid="exif-trigger"
                    aria-expanded={exifPanelOpen}
                    aria-label={t.exif.badgeAriaLabel(exifBadgeState, hasExifGps)}
                    onClick={() => setExifPanelOpen((open) => !open)}
                  >
                    <span className="exif-trigger-dot" aria-hidden="true" />
                    <span>
                      {exifBadgeState === 'loading'
                        ? t.exif.badgeLoading
                        : exifBadgeState === 'present'
                          ? t.exif.badgePresent
                          : t.exif.badgeEmpty}
                    </span>
                    {exifBadgeState === 'present' && hasExifGps ? (
                      <span className="exif-trigger-gps" aria-hidden="true">
                        <svg
                          width="11"
                          height="11"
                          viewBox="0 0 24 24"
                          fill="none"
                          stroke="currentColor"
                          strokeWidth="2.4"
                          strokeLinecap="round"
                          strokeLinejoin="round"
                        >
                          <path d="M12 21s-6-5.33-6-10a6 6 0 1 1 12 0c0 4.67-6 10-6 10Z" />
                          <circle cx="12" cy="11" r="2.2" />
                        </svg>
                        <span>{t.exif.badgeGpsTag}</span>
                      </span>
                    ) : null}
                  </button>
                </div>
              </div>

              {exifPanelOpen ? (
                <ExifPanel
                  imageId={currentImage.id}
                  canvasWidth={currentImage.width}
                  canvasHeight={currentImage.height}
                  loading={isExifLoading}
                  summary={currentExifSummary}
                  labels={t.exif}
                  onClose={() => setExifPanelOpen(false)}
                />
              ) : null}

              <div className="preview-stage">
                <canvas
                  ref={canvasRef}
                  className="preview-canvas"
                  role="img"
                  aria-label={t.preview.canvasLabel(currentImage.name)}
                />
                {previewError ? (
                  <div className="preview-error-overlay" role="alert">
                    <p>{t.preview.failed(previewError)}</p>
                    <button
                      className="btn btn-secondary"
                      type="button"
                      onClick={() => {
                        decodedImageCacheRef.current?.delete(currentImage.id)
                        setPreviewError(null)
                        setPreviewRetryToken((value) => value + 1)
                      }}
                    >
                      {t.preview.retry}
                    </button>
                  </div>
                ) : null}
                {isDragging ? (
                  <div className="drop-overlay">{t.preview.dropOverlay}</div>
                ) : null}
              </div>

              <ThumbnailStrip
                images={images}
                currentImageId={currentImage.id}
                disabled={isBusy}
                labels={t.thumbs}
                onSelect={handleSelectImage}
                onRemove={handleRemoveImage}
                onAdd={openFilePicker}
              />
              <ImportLimits labels={t.preview} variant="pane" />
            </>
          ) : (
            <button
              className={`dropzone ${isDragging ? 'dropzone-active' : ''}`}
              type="button"
              onClick={openFilePicker}
              disabled={isBusy}
            >
              <span className="dropzone-icon" aria-hidden="true">
                <svg
                  width="28"
                  height="28"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.75"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                >
                  <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
                  <polyline points="17 8 12 3 7 8" />
                  <line x1="12" y1="3" x2="12" y2="15" />
                </svg>
              </span>
              <strong>
                {isDragging ? t.preview.dropzoneActive : t.preview.dropzoneIdle}
              </strong>
              <span>{t.preview.dropzoneHint}</span>
              <ImportLimits labels={t.preview} variant="dropzone" />
            </button>
          )}
        </section>

        <aside className="controls-pane" aria-label={t.controls.paneLabel}>
          <fieldset className="controls-fieldset" disabled={exportProgress.running}>
            <div className="field">
              <label className="field-label" htmlFor="watermark-text">
                {t.controls.textLabel}
              </label>
              <input
                id="watermark-text"
                className="text-input"
                type="text"
                value={settings.text}
                maxLength={60}
                placeholder={t.controls.textPlaceholder}
                onChange={(event) => updateSetting('text', event.target.value)}
              />
            </div>

            <div className="field">
              <label className="field-label" htmlFor="watermark-font">
                {t.controls.fontLabel}
              </label>
              <select
                id="watermark-font"
                className="select-input"
                value={settings.fontPreset}
                onChange={(event) =>
                  updateSetting(
                    'fontPreset',
                    event.target.value as WatermarkFontId,
                  )
                }
              >
                {WATERMARK_FONT_PRESETS.map((preset) => (
                  <option
                    key={preset.id}
                    value={preset.id}
                    style={{ fontFamily: preset.fontFamily }}
                  >
                    {t.controls.fontPresets[preset.id]}
                  </option>
                ))}
              </select>
              <div
                className="font-style-row"
                role="group"
                aria-label={t.controls.fontStyleLabel}
              >
                <button
                  type="button"
                  className={`style-toggle ${settings.fontBold ? 'style-toggle-active' : ''}`}
                  aria-pressed={settings.fontBold}
                  onClick={() => updateSetting('fontBold', !settings.fontBold)}
                >
                  <strong aria-hidden="true">B</strong>
                  <span>{t.controls.fontBold}</span>
                </button>
                <button
                  type="button"
                  className={`style-toggle ${settings.fontItalic ? 'style-toggle-active' : ''}`}
                  aria-pressed={settings.fontItalic}
                  onClick={() =>
                    updateSetting('fontItalic', !settings.fontItalic)
                  }
                >
                  <em aria-hidden="true">I</em>
                  <span>{t.controls.fontItalic}</span>
                </button>
              </div>
              <p className="field-note">{t.controls.fontHint}</p>
            </div>

            <div className="field">
              <div className="field-head">
                <label className="field-label" htmlFor="watermark-size">
                  {t.controls.sizeLabel}
                </label>
                <span className="field-value">{settings.fontSize} px</span>
              </div>
              <input
                id="watermark-size"
                className="range-input"
                type="range"
                min="24"
                max="180"
                step="2"
                value={settings.fontSize}
                onChange={(event) =>
                  updateSetting('fontSize', Number(event.target.value))
                }
              />
            </div>

            <div className="field">
              <div className="field-head">
                <label className="field-label" htmlFor="watermark-opacity">
                  {t.controls.opacityLabel}
                </label>
                <span className="field-value">
                  {Math.round(settings.opacity * 100)}%
                </span>
              </div>
              <input
                id="watermark-opacity"
                className="range-input"
                type="range"
                min="0.1"
                max="1"
                step="0.05"
                value={settings.opacity}
                onChange={(event) =>
                  updateSetting('opacity', Number(event.target.value))
                }
              />
            </div>

            <div className="field">
              <div className="field-head">
                <label className="field-label" htmlFor="watermark-rotation">
                  {t.controls.rotationLabel}
                </label>
                <span className="field-value">{settings.rotation}°</span>
              </div>
              <input
                id="watermark-rotation"
                className="range-input"
                type="range"
                min="-90"
                max="90"
                step="1"
                value={settings.rotation}
                onChange={(event) =>
                  updateSetting('rotation', Number(event.target.value))
                }
              />
            </div>

            <div className="field">
              <span className="field-label">{t.controls.colorLabel}</span>
              <div
                className="swatches"
                role="group"
                aria-label={t.controls.swatchesLabel}
              >
                {WATERMARK_COLOR_PRESETS.map((color) => {
                  const active =
                    settings.color.toLowerCase() === color.toLowerCase()
                  return (
                    <button
                      key={color}
                      type="button"
                      className={`swatch ${active ? 'swatch-active' : ''}`}
                      style={{ backgroundColor: color }}
                      aria-label={t.controls.selectColor(color)}
                      aria-pressed={active}
                      onClick={() => updateSetting('color', color)}
                    />
                  )
                })}
              </div>
              <label className="color-picker-row">
                <input
                  className="color-input"
                  type="color"
                  value={settings.color}
                  onChange={(event) => updateSetting('color', event.target.value)}
                  aria-label={t.controls.customColorLabel}
                />
                <span>{settings.color.toUpperCase()}</span>
              </label>
            </div>
          </fieldset>

          <div className="controls-footer">
            <button
              className="btn btn-primary btn-block"
              type="button"
              onClick={() => void handleExport()}
              disabled={!canExport}
            >
              {exportLabel}
            </button>
            {exportProgress.running ? (
              <button
                className="btn btn-secondary btn-block"
                type="button"
                onClick={handleCancelExport}
              >
                {t.controls.cancelExport}
              </button>
            ) : null}
            {exportVerification && exportVerifyText ? (
              <div
                className={`export-verify-status export-verify-${exportVerification.kind}`}
                role={exportVerification.kind === 'residual' ? 'alert' : 'status'}
                data-testid="export-verify-status"
              >
                <span className="export-verify-icon" aria-hidden="true">
                  {exportVerification.kind === 'clean' ? (
                    <svg
                      width="14"
                      height="14"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="2.3"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    >
                      <path d="M20 6 9 17l-5-5" />
                    </svg>
                  ) : exportVerification.kind === 'residual' ? (
                    <svg
                      width="14"
                      height="14"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="2.2"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    >
                      <path d="M12 9v4" />
                      <path d="M12 17h.01" />
                      <path d="M10.29 3.86 1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0Z" />
                    </svg>
                  ) : (
                    <svg
                      width="14"
                      height="14"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="2"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    >
                      <circle cx="12" cy="12" r="9" />
                      <path d="M12 8h.01" />
                      <path d="M11 12h1v4h1" />
                    </svg>
                  )}
                </span>
                <span>{exportVerifyText}</span>
              </div>
            ) : null}
            <div className="export-strip-note">
              <svg
                width="13"
                height="13"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10Z" />
              </svg>
              <span>{t.controls.exportStripBadge}</span>
            </div>
            <p className="controls-hint">
              {images.length > 1
                ? t.controls.hintBatch
                : t.controls.hintSingle}
            </p>
          </div>
        </aside>
      </main>
    </div>
  )
}

export default App
