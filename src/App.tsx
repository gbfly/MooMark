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
import { ThumbnailStrip } from './components/ThumbnailStrip'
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
import { DecodedImageCache, decodeImageFile } from './lib/imageCache'
import {
  DEFAULT_WATERMARK_SETTINGS,
  MAX_BATCH_BYTES,
  MAX_BATCH_IMAGES,
  MAX_IMAGE_BYTES,
  MAX_IMAGE_PIXELS,
  WATERMARK_COLOR_PRESETS,
  buildExportFileName,
  createThumbnailUrl,
  drawWatermarkedFrame,
  fitImageIntoBox,
  getErrorMessage,
  renderWatermarkedBlob,
  toDisplayFormat,
} from './lib/watermark'
import type { WatermarkSettings } from './lib/watermark'
import type { ExportProgress, NoticeState, SelectedImage } from './types'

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
  if (file.size === 0) {
    throw new Error(`文件为空：${file.name || '未知文件'}`)
  }

  if (file.size > MAX_IMAGE_BYTES) {
    throw new Error(
      `图片过大：${file.name}（单张上限 ${Math.round(MAX_IMAGE_BYTES / (1024 * 1024))}MB）`,
    )
  }

  const detectedMimeType = await detectImageMimeType(file)
  if (!detectedMimeType) {
    throw new Error(
      `不支持的格式：${file.name || '未知文件'}（仅支持真实 PNG / JPG / JPEG 图片）`,
    )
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
      throw new Error(
        `图片分辨率过高：${normalizedFile.name}（${decoded.width}×${decoded.height}，上限约 ${Math.round(MAX_IMAGE_PIXELS / 1_000_000)}MP）`,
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
  const [images, setImages] = useState<SelectedImage[]>([])
  const [currentImageId, setCurrentImageId] = useState<string | null>(null)
  const [settings, setSettings] = useState<WatermarkSettings>(
    DEFAULT_WATERMARK_SETTINGS,
  )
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

  if (!decodedImageCacheRef.current) {
    decodedImageCacheRef.current = new DecodedImageCache(DECODED_CACHE_LIMIT)
  }

  const previewSettings = useDeferredValue(settings)
  const currentImage = images.find((item) => item.id === currentImageId) ?? null
  const currentImageIndex = currentImage
    ? images.findIndex((item) => item.id === currentImage.id) + 1
    : 0
  const isBusy = isImporting || exportProgress.running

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

      if (isExportingRef.current) {
        setNotice({ kind: 'info', text: '正在导出图片，请等待导出完成后再添加。' })
        return
      }

      if (isImportingRef.current) {
        setNotice({ kind: 'info', text: '正在载入上一批图片，请稍候再试。' })
        return
      }

      const currentList = imagesRef.current
      const remainingSlots = MAX_BATCH_IMAGES - currentList.length
      if (remainingSlots <= 0) {
        setNotice({
          kind: 'error',
          text: `一次最多导入 ${MAX_BATCH_IMAGES} 张图片。`,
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
          warnings.push(`已达到 ${MAX_BATCH_IMAGES} 张上限，其余图片已跳过。`)
          break
        }

        if (file.size === 0) {
          warnings.push(`文件为空：${file.name || '未知文件'}`)
          continue
        }

        if (file.size > MAX_IMAGE_BYTES) {
          warnings.push(
            `图片过大：${file.name}（单张上限 ${Math.round(MAX_IMAGE_BYTES / (1024 * 1024))}MB）`,
          )
          continue
        }

        if (plannedBytes + file.size > MAX_BATCH_BYTES) {
          warnings.push(
            `已达到总大小上限（${Math.round(MAX_BATCH_BYTES / (1024 * 1024))}MB），其余图片已跳过。`,
          )
          break
        }

        plannedBytes += file.size
        candidates.push({ file, index })
      }

      if (candidates.length === 0) {
        setNotice({
          kind: 'error',
          text: warnings[0] ?? '未导入任何图片。',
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

        const latestList = imagesRef.current
        const knownKeys = new Set(latestList.map((item) => item.sourceKey))
        const availableSlots = Math.max(0, MAX_BATCH_IMAGES - latestList.length)
        const accepted: SelectedImage[] = []

        for (const result of settled) {
          if (result.status === 'rejected') {
            warnings.push(getErrorMessage(result.reason))
            continue
          }

          const item = result.value

          if (accepted.length >= availableSlots) {
            URL.revokeObjectURL(item.thumbnailUrl)
            warnings.push(`已达到 ${MAX_BATCH_IMAGES} 张上限，其余图片已跳过。`)
            continue
          }

          if (knownKeys.has(item.sourceKey)) {
            URL.revokeObjectURL(item.thumbnailUrl)
            warnings.push(`已跳过重复图片：${item.name}`)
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
            text: warnings[0] ?? '未导入任何图片。',
          })
        } else if (warnings.length > 0) {
          setNotice({
            kind: 'info',
            text: `已导入 ${accepted.length} 张，${warnings[0]}`,
          })
        }
      } catch (error) {
        if (mountedRef.current) {
          setNotice({
            kind: 'error',
            text: getErrorMessage(error),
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
          throw new Error('无法获取 Canvas 绘图上下文')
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
          setPreviewError(getErrorMessage(error))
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

    const exportImages = [...imagesRef.current]
    if (exportImages.length === 0) {
      setNotice({ kind: 'error', text: '请先添加图片。' })
      return
    }

    if (!settings.text.trim()) {
      setNotice({ kind: 'error', text: '请输入水印文字。' })
      return
    }

    const exportSettings = { ...settings }
    const cache = decodedImageCacheRef.current
    exportCancelRef.current = false
    isExportingRef.current = true
    setNotice(null)
    setExportProgress({ running: true, current: 0, total: exportImages.length })

    const reservedNames = new Set<string>()
    let succeeded = 0
    let failed = 0
    let cancelledCount = 0
    let firstError = ''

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

          if (exportImages.length > 1 && index < exportImages.length - 1) {
            await delay(DOWNLOAD_GAP_MS)
          }
        } catch (error) {
          failed += 1
          if (!firstError) {
            firstError = getErrorMessage(error)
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

    if (cancelledCount > 0) {
      setNotice({
        kind: 'info',
        text: `已取消导出：已触发下载 ${succeeded} 张，未处理 ${cancelledCount} 张${failed > 0 ? `，失败 ${failed} 张` : ''}。`,
      })
    } else if (failed === 0) {
      setNotice({
        kind: 'success',
        text:
          succeeded === 1
            ? '已触发加水印图片下载。'
            : `已触发 ${succeeded} 张图片的下载，如被浏览器拦截请允许多个文件下载。`,
      })
    } else {
      setNotice({
        kind: 'error',
        text: `成功 ${succeeded} 张，失败 ${failed} 张${firstError ? `：${firstError}` : ''}`,
      })
    }
  }

  const canExport =
    images.length > 0 && settings.text.trim().length > 0 && !isBusy
  const exportLabel = exportProgress.running
    ? `处理中 ${exportProgress.current}/${exportProgress.total}`
    : images.length > 1
      ? `下载全部 (${images.length})`
      : '下载图片'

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
            <h1>Watermarker</h1>
            <span>纯本地处理 · 图片不会上传</span>
          </div>
        </div>

        <div className="topbar-actions">
          <button
            className="btn btn-secondary"
            type="button"
            onClick={openFilePicker}
            disabled={isBusy}
          >
            {isImporting ? '载入中…' : images.length > 0 ? '添加图片' : '选择图片'}
          </button>
          {images.length > 0 ? (
            <button
              className="btn btn-ghost"
              type="button"
              onClick={clearImages}
              disabled={isBusy}
            >
              清空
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
            aria-label="关闭提示"
          >
            ×
          </button>
        </div>
      ) : null}

      <main className="layout">
        <section className="preview-pane" aria-label="图片预览">
          {currentImage ? (
            <>
              <div className="preview-bar">
                <span className="preview-name" title={currentImage.name}>
                  {currentImage.name}
                </span>
                <span className="preview-meta">
                  {currentImageIndex}/{images.length} · {currentImage.width} ×{' '}
                  {currentImage.height} · {toDisplayFormat(currentImage.mimeType)}{' '}
                  · {formatFileSize(currentImage.sizeBytes)}
                </span>
              </div>

              <div className="preview-stage">
                <canvas
                  ref={canvasRef}
                  className="preview-canvas"
                  role="img"
                  aria-label={`${currentImage.name} 的水印预览`}
                />
                {previewError ? (
                  <div className="preview-error-overlay" role="alert">
                    <p>预览失败：{previewError}</p>
                    <button
                      className="btn btn-secondary"
                      type="button"
                      onClick={() => {
                        decodedImageCacheRef.current?.delete(currentImage.id)
                        setPreviewError(null)
                        setPreviewRetryToken((value) => value + 1)
                      }}
                    >
                      重试
                    </button>
                  </div>
                ) : null}
                {isDragging ? (
                  <div className="drop-overlay">松开以添加更多图片</div>
                ) : null}
              </div>

              <ThumbnailStrip
                images={images}
                currentImageId={currentImage.id}
                disabled={isBusy}
                onSelect={handleSelectImage}
                onRemove={handleRemoveImage}
                onAdd={openFilePicker}
              />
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
              <strong>{isDragging ? '松开即可导入' : '点击或拖拽图片到这里'}</strong>
              <span>支持 PNG、JPG、JPEG · 可多选 · 支持 Ctrl+V 粘贴截图</span>
            </button>
          )}
        </section>

        <aside className="controls-pane" aria-label="水印设置">
          <fieldset className="controls-fieldset" disabled={exportProgress.running}>
            <div className="field">
              <label className="field-label" htmlFor="watermark-text">
                文字
              </label>
              <input
                id="watermark-text"
                className="text-input"
                type="text"
                value={settings.text}
                maxLength={60}
                placeholder="例如：内部资料"
                onChange={(event) => updateSetting('text', event.target.value)}
              />
            </div>

            <div className="field">
              <div className="field-head">
                <label className="field-label" htmlFor="watermark-size">
                  字号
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
                  透明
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
                  旋转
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
              <span className="field-label">颜色</span>
              <div className="swatches" role="group" aria-label="常用颜色">
                {WATERMARK_COLOR_PRESETS.map((color) => {
                  const active =
                    settings.color.toLowerCase() === color.toLowerCase()
                  return (
                    <button
                      key={color}
                      type="button"
                      className={`swatch ${active ? 'swatch-active' : ''}`}
                      style={{ backgroundColor: color }}
                      aria-label={`选择颜色 ${color}`}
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
                  aria-label="自定义颜色"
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
                取消导出
              </button>
            ) : null}
            <p className="controls-hint">
              {images.length > 1
                ? '平铺密度自动适配，导出时将逐张触发下载，并清除 EXIF / ICC 元数据。'
                : '平铺密度自动适配，保留原图分辨率与格式，导出时会清除 EXIF / ICC 元数据。'}
            </p>
          </div>
        </aside>
      </main>
    </div>
  )
}

export default App
