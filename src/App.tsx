import { invoke, isTauri } from '@tauri-apps/api/core'
import { ask, message, open as openDialog } from '@tauri-apps/plugin-dialog'
import { readFile } from '@tauri-apps/plugin-fs'
import {
  startTransition,
  type ChangeEvent,
  useDeferredValue,
  useEffect,
  useRef,
  useState,
} from 'react'

import './App.css'
import {
  DEFAULT_WATERMARK_SETTINGS,
  IMAGE_FILTERS,
  buildExportFileName,
  drawWatermarkedFrame,
  fitImageIntoBox,
  getErrorMessage,
  getFileName,
  getImageDimensions,
  inferMimeType,
  isSupportedImage,
  loadImage,
  renderWatermarkedBlob,
  toDisplayFormat,
} from './lib/watermark'
import type { WatermarkSettings } from './lib/watermark'

interface SelectedImage {
  id: string
  sourceKey: string
  name: string
  bytes: Uint8Array
  mimeType: 'image/png' | 'image/jpeg'
  width: number
  height: number
  sizeBytes: number
  path?: string
}

interface ExportResult {
  imageName: string
  status: 'success' | 'error'
  detail: string
}

interface ExportState {
  status: 'idle' | 'running' | 'done'
  current: number
  total: number
  results: ExportResult[]
}

interface NoticeState {
  kind: 'info' | 'success' | 'error'
  text: string
}

interface SavedExportResult {
  fileName: string
  filePath: string
}

const IS_TAURI = isTauri()
const PREVIEW_MAX_WIDTH = 960
const PREVIEW_MAX_HEIGHT = 620

function createId() {
  return typeof crypto.randomUUID === 'function'
    ? crypto.randomUUID()
    : `${Date.now()}-${Math.random().toString(16).slice(2)}`
}

function formatFileSize(sizeBytes: number) {
  if (sizeBytes < 1024) {
    return `${sizeBytes} B`
  }

  if (sizeBytes < 1024 * 1024) {
    return `${(sizeBytes / 1024).toFixed(1)} KB`
  }

  return `${(sizeBytes / (1024 * 1024)).toFixed(2)} MB`
}

function downloadBlob(blob: Blob, fileName: string) {
  const objectUrl = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = objectUrl
  link.download = fileName
  link.click()
  setTimeout(() => URL.revokeObjectURL(objectUrl), 0)
}

async function saveExportedImage(
  outputDir: string,
  imageName: string,
  bytes: Uint8Array,
) {
  return invoke<SavedExportResult>('save_exported_image', {
    outputDir,
    imageName,
    bytes: Array.from(bytes),
  })
}

async function createImageFromPath(path: string): Promise<SelectedImage> {
  if (!isSupportedImage(path)) {
    throw new Error(`Unsupported image format: ${getFileName(path)}`)
  }

  const bytes = await readFile(path)
  const mimeType = inferMimeType(path)
  const dimensions = await getImageDimensions(bytes, mimeType)

  return {
    id: createId(),
    sourceKey: path,
    name: getFileName(path),
    bytes,
    mimeType,
    width: dimensions.width,
    height: dimensions.height,
    sizeBytes: bytes.byteLength,
    path,
  }
}

async function createImageFromFile(file: File): Promise<SelectedImage> {
  if (!isSupportedImage(file.name)) {
    throw new Error(`Unsupported image format: ${file.name}`)
  }

  const bytes = new Uint8Array(await file.arrayBuffer())
  const mimeType = inferMimeType(file.name)
  const dimensions = await getImageDimensions(bytes, mimeType)

  return {
    id: createId(),
    sourceKey: `${file.name}:${file.size}:${file.lastModified}`,
    name: file.name,
    bytes,
    mimeType,
    width: dimensions.width,
    height: dimensions.height,
    sizeBytes: file.size,
  }
}

async function pickImagesFromDesktop() {
  const selection = await openDialog({
    title: '选择图片',
    filters: IMAGE_FILTERS.map((filter) => ({
      name: filter.name,
      extensions: [...filter.extensions],
    })),
    multiple: true,
  })

  if (selection === null) {
    return []
  }

  return Array.isArray(selection) ? selection : [selection]
}

async function pickOutputDirectory() {
  const selection = await openDialog({
    title: '选择输出文件夹',
    directory: true,
    multiple: false,
    recursive: true,
  })

  if (selection === null || Array.isArray(selection)) {
    return null
  }

  return selection
}

async function makePreviewImage(image: SelectedImage) {
  const objectUrl = URL.createObjectURL(
    new Blob([new Uint8Array(image.bytes)], { type: image.mimeType }),
  )

  try {
    return await loadImage(objectUrl)
  } finally {
    URL.revokeObjectURL(objectUrl)
  }
}

function App() {
  const [images, setImages] = useState<SelectedImage[]>([])
  const [currentImageId, setCurrentImageId] = useState<string | null>(null)
  const [settings, setSettings] = useState<WatermarkSettings>(
    DEFAULT_WATERMARK_SETTINGS,
  )
  const [outputDir, setOutputDir] = useState<string | null>(null)
  const [notice, setNotice] = useState<NoticeState | null>({
    kind: 'info',
    text: IS_TAURI
      ? '先导入图片，再调整水印参数并导出到新的文件夹。'
      : '浏览器模式会直接下载处理后的图片；桌面模式可导出到新的文件夹。',
  })
  const [isImporting, setIsImporting] = useState(false)
  const [exportState, setExportState] = useState<ExportState>({
    status: 'idle',
    current: 0,
    total: 0,
    results: [],
  })
  const [previewError, setPreviewError] = useState<string | null>(null)
  const canvasRef = useRef<HTMLCanvasElement | null>(null)
  const fileInputRef = useRef<HTMLInputElement | null>(null)
  const previewSettings = useDeferredValue(settings)
  const currentImage = images.find((item) => item.id === currentImageId) ?? null
  const successCount = exportState.results.filter(
    (result) => result.status === 'success',
  ).length
  const failureCount = exportState.results.length - successCount

  useEffect(() => {
    const canvasNode = canvasRef.current

    if (!canvasNode) {
      return
    }

    const previewCanvas = canvasNode
    const contextNode = previewCanvas.getContext('2d')

    if (!contextNode) {
      return
    }

    const previewContext = contextNode
    let cancelled = false

    async function renderPreview() {
      if (!currentImage) {
        previewCanvas.width = PREVIEW_MAX_WIDTH
        previewCanvas.height = PREVIEW_MAX_HEIGHT
        previewContext.clearRect(0, 0, previewCanvas.width, previewCanvas.height)
        return
      }

      try {
        const image = await makePreviewImage(currentImage)

        if (cancelled) {
          return
        }

        const fitted = fitImageIntoBox(
          image.naturalWidth,
          image.naturalHeight,
          PREVIEW_MAX_WIDTH,
          PREVIEW_MAX_HEIGHT,
        )

        previewCanvas.width = fitted.width
        previewCanvas.height = fitted.height

        const refreshedContext = previewCanvas.getContext('2d')

        if (!refreshedContext) {
          throw new Error('Canvas 2D context is unavailable')
        }

        drawWatermarkedFrame(
          refreshedContext,
          image,
          fitted.width,
          fitted.height,
          previewSettings,
          fitted.scale,
        )
        setPreviewError(null)
      } catch (error) {
        if (!cancelled) {
          setPreviewError(getErrorMessage(error))
        }
      }
    }

    void renderPreview()

    return () => {
      cancelled = true
    }
  }, [currentImage, previewSettings])

  async function handleImageSelection(nextImages: Promise<SelectedImage[]>) {
    setIsImporting(true)
    setNotice(null)

    try {
      const loadedImages = await nextImages
      const rejectedMessages: string[] = []
      const knownKeys = new Set(images.map((image) => image.sourceKey))
      const uniqueImages = loadedImages.filter((image) => {
        if (knownKeys.has(image.sourceKey)) {
          rejectedMessages.push(`已跳过重复图片：${image.name}`)
          return false
        }

        knownKeys.add(image.sourceKey)
        return true
      })

      startTransition(() => {
        if (uniqueImages.length > 0 && !currentImageId) {
          setCurrentImageId(uniqueImages[0].id)
        }
        setImages((previous) => [...previous, ...uniqueImages])
      })

      if (loadedImages.length === 0 || uniqueImages.length === 0) {
        setNotice({
          kind: 'info',
          text: rejectedMessages[0] ?? '没有新增图片。',
        })
        return
      }

      if (rejectedMessages.length > 0) {
        setNotice({
          kind: 'info',
          text: rejectedMessages.join(' '),
        })
      } else {
        setNotice({
          kind: 'success',
          text: `已加载 ${uniqueImages.length} 张图片。`,
        })
      }
    } catch (error) {
      setNotice({
        kind: 'error',
        text: getErrorMessage(error),
      })
    } finally {
      setIsImporting(false)
    }
  }

  async function handlePickImages() {
    if (IS_TAURI) {
      const paths = await pickImagesFromDesktop()

      if (paths.length === 0) {
        return
      }

      await handleImageSelection(Promise.all(paths.map(createImageFromPath)))
      return
    }

    fileInputRef.current?.click()
  }

  async function handleBrowserFileChange(event: ChangeEvent<HTMLInputElement>) {
    const files = Array.from(event.target.files ?? [])
    event.target.value = ''

    if (files.length === 0) {
      return
    }

    await handleImageSelection(Promise.all(files.map(createImageFromFile)))
  }

  async function handlePickOutputDir() {
    const nextOutputDir = await pickOutputDirectory()

    if (!nextOutputDir) {
      return
    }

    setOutputDir(nextOutputDir)
    setNotice({
      kind: 'success',
      text: `输出文件夹已更新：${nextOutputDir}`,
    })
  }

  function removeImage(imageId: string) {
    const nextImages = images.filter((image) => image.id !== imageId)
    setImages(nextImages)

    if (imageId === currentImageId) {
      setCurrentImageId(nextImages[0]?.id ?? null)
    }

    if (nextImages.length === 0) {
      setOutputDir(null)
    }
  }

  async function clearImages() {
    if (images.length === 0 || exportState.status === 'running') {
      return
    }

    const confirmed = IS_TAURI
      ? await ask('将清空当前图片列表和导出状态，是否继续？', {
          title: '清空工作台',
          kind: 'warning',
        })
      : true

    if (!confirmed) {
      return
    }

    startTransition(() => {
      setImages([])
      setCurrentImageId(null)
      setOutputDir(null)
      setExportState({
        status: 'idle',
        current: 0,
        total: 0,
        results: [],
      })
    })

    setNotice({
      kind: 'info',
      text: '已清空当前图片列表。',
    })
  }

  async function handleExport() {
    if (images.length === 0) {
      setNotice({
        kind: 'error',
        text: '请先选择至少一张图片。',
      })
      return
    }

    if (!settings.text.trim()) {
      setNotice({
        kind: 'error',
        text: '请输入水印文字。',
      })
      return
    }

    if (IS_TAURI && !outputDir) {
      setNotice({
        kind: 'error',
        text: '请先选择输出文件夹。',
      })
      return
    }

    setExportState({
      status: 'running',
      current: 0,
      total: images.length,
      results: [],
    })
    setNotice({
      kind: 'info',
      text: IS_TAURI ? '正在导出图片...' : '正在生成下载文件...',
    })

    const reservedNames = new Set<string>()
    const results: ExportResult[] = []

    for (const [index, image] of images.entries()) {
      setExportState((previous) => ({
        ...previous,
        current: index + 1,
      }))

      try {
        const previewImage = await makePreviewImage(image)
        const blob = await renderWatermarkedBlob(
          previewImage,
          image.mimeType,
          settings,
        )

        if (IS_TAURI && outputDir) {
          const bytes = new Uint8Array(await blob.arrayBuffer())
          const output = await saveExportedImage(outputDir, image.name, bytes)
          results.push({
            imageName: image.name,
            status: 'success',
            detail: output.fileName,
          })
        } else {
          const fileName = buildExportFileName(image.name, reservedNames)
          downloadBlob(blob, fileName)
          results.push({
            imageName: image.name,
            status: 'success',
            detail: fileName,
          })
        }
      } catch (error) {
        results.push({
          imageName: image.name,
          status: 'error',
          detail: getErrorMessage(error),
        })
      }

      setExportState((previous) => ({
        ...previous,
        results: [...results],
      }))
    }

    setExportState({
      status: 'done',
      current: images.length,
      total: images.length,
      results,
    })

    const successful = results.filter((result) => result.status === 'success').length
    const failed = results.length - successful

    setNotice({
      kind: failed === 0 ? 'success' : 'info',
      text:
        failed === 0
          ? `已完成导出，共 ${successful} 张。`
          : `导出完成：成功 ${successful} 张，失败 ${failed} 张。`,
    })

    if (IS_TAURI) {
      await message(
        failed === 0
          ? `成功导出 ${successful} 张图片。`
          : `成功 ${successful} 张，失败 ${failed} 张。请查看结果列表。`,
        {
          title: '导出完成',
          kind: failed === 0 ? 'info' : 'warning',
        },
      )
    }
  }

  function updateSetting<Key extends keyof WatermarkSettings>(
    key: Key,
    value: WatermarkSettings[Key],
  ) {
    setSettings((previous) => ({
      ...previous,
      [key]: value,
    }))
  }

  const exportButtonLabel =
    exportState.status === 'running'
      ? `处理中 ${exportState.current}/${exportState.total}`
      : IS_TAURI
        ? '开始导出'
        : '下载结果'

  const noticeLabel =
    notice?.kind === 'error'
      ? '错误'
      : notice?.kind === 'success'
        ? '完成'
        : '状态'

  const hasImages = images.length > 0
  const hasWatermarkText = settings.text.trim().length > 0
  const activeImageIndex = currentImage
    ? images.findIndex((image) => image.id === currentImage.id) + 1
    : 0
  const outputReady = IS_TAURI ? Boolean(outputDir) : true
  const exportReady = hasImages && hasWatermarkText && outputReady
  const exportPhaseLabel =
    exportState.status === 'running'
      ? '进行中'
      : exportState.status === 'done'
        ? '已完成'
        : '待执行'
  const previewSummary = currentImage
    ? `${currentImage.width} × ${currentImage.height} · ${toDisplayFormat(
        currentImage.name,
      )} · ${formatFileSize(currentImage.sizeBytes)}`
    : '导入图片后在这里确认效果'
  const outputStatusTitle = IS_TAURI
    ? outputDir
      ? '输出目录已就绪'
      : '等待选择输出目录'
    : '浏览器下载模式'
  const outputStatusDetail = IS_TAURI
    ? outputDir ?? '导出到新文件夹，不覆盖原图'
    : '处理后直接下载'
  const exportActionTitle = exportReady
    ? '当前批次可以直接导出'
    : '还差一步完成准备'
  const exportActionDetail =
    exportState.status === 'running'
      ? `正在处理 ${exportState.current}/${exportState.total}`
      : !hasImages
        ? '先导入图片'
        : !hasWatermarkText
          ? '先输入水印文字'
          : !outputReady
            ? '先选择输出目录'
            : '确认预览后即可导出'
  const currentPreviewLabel = currentImage
    ? `${activeImageIndex}/${images.length} · ${currentImage.name}`
    : '未选中'

  return (
    <div className="app-shell">
      <input
        ref={fileInputRef}
        className="visually-hidden"
        type="file"
        accept=".png,.jpg,.jpeg"
        multiple
        onChange={handleBrowserFileChange}
      />

      <main className="workspace-shell">
        <section className="workspace-status">
          <div className="status-bar">
            <div className="status-copy">
              <span className="brand-mark">WMARKER</span>
              <h1>批量水印工作台</h1>
            </div>

            <div className="status-inline">
              <span className="status-item">
                <em>图片</em>
                <strong>{images.length}</strong>
              </span>
              <span className="status-item">
                <em>预览</em>
                <strong>{currentPreviewLabel}</strong>
              </span>
              <span className="status-item">
                <em>导出</em>
                <strong>{exportPhaseLabel}</strong>
              </span>
              {notice ? (
                <span className={`status-note status-note-${notice.kind}`}>
                  <em>{noticeLabel}</em>
                  <strong>{notice.text}</strong>
                </span>
              ) : null}
            </div>
          </div>
        </section>

        <section className="workspace">
          <aside className="left-column">
            <section className="panel panel-list">
              <div className="panel-heading panel-heading-compact">
                <div>
                  <span className="panel-eyebrow">素材库</span>
                  <h2>图片资源</h2>
                </div>
                <span className="count-chip">{images.length}</span>
              </div>

              <div className="library-actions">
                <button
                  className="primary-button"
                  type="button"
                  onClick={() => void handlePickImages()}
                  disabled={isImporting || exportState.status === 'running'}
                >
                  {isImporting ? '载入中...' : '导入图片'}
                </button>
                <button
                  className="ghost-button"
                  type="button"
                  onClick={() => void clearImages()}
                  disabled={images.length === 0 || exportState.status === 'running'}
                >
                  清空
                </button>
              </div>

              {images.length === 0 ? (
                <div className="empty-state">
                  <p>还没有图片。</p>
                  <span>支持 PNG、JPG、JPEG</span>
                </div>
              ) : (
                <div className="image-list">
                  {images.map((image) => {
                    const active = image.id === currentImageId

                    return (
                      <div
                        key={image.id}
                        className={`image-card ${active ? 'image-card-active' : ''}`}
                        onClick={() => setCurrentImageId(image.id)}
                        onKeyDown={(event) => {
                          if (event.key === 'Enter' || event.key === ' ') {
                            event.preventDefault()
                            setCurrentImageId(image.id)
                          }
                        }}
                        role="button"
                        tabIndex={0}
                      >
                        <div className="image-card-top">
                          <div className="image-card-copy">
                            <strong>{image.name}</strong>
                            <span>
                              {image.width} × {image.height} ·{' '}
                              {toDisplayFormat(image.name)}
                            </span>
                          </div>
                          <button
                            className="remove-button"
                            type="button"
                            onClick={(event) => {
                              event.stopPropagation()
                              removeImage(image.id)
                            }}
                            aria-label={`移除 ${image.name}`}
                          >
                            ×
                          </button>
                        </div>

                        <div className="image-card-meta">
                          <span>{formatFileSize(image.sizeBytes)}</span>
                          <em>{active ? '当前预览' : '点击查看'}</em>
                        </div>
                      </div>
                    )
                  })}
                </div>
              )}
            </section>
          </aside>

          <section className="control-column">
            <section className="panel panel-controls">
              <div className="panel-heading panel-heading-compact">
                <div>
                  <span className="panel-eyebrow">控制栏</span>
                  <h2>水印参数</h2>
                </div>
                <span className="meta-chip">批量同步</span>
              </div>

              <div className="control-intro">
                <strong>{hasWatermarkText ? settings.text : '先输入水印文字'}</strong>
                <p>修改后会立即同步到预览。</p>
              </div>

              <label className="field field-text">
                <span>水印文字</span>
                <input
                  type="text"
                  value={settings.text}
                  maxLength={60}
                  placeholder="输入水印内容"
                  onChange={(event) => updateSetting('text', event.target.value)}
                />
              </label>

              <div className="auto-density-note">
                平铺密度会自动适配。
              </div>

              <div className="field-grid">
                <label className="field slider-field">
                  <div className="field-head">
                    <span>字号</span>
                    <strong>{settings.fontSize}px</strong>
                  </div>
                  <input
                    type="range"
                    min="24"
                    max="180"
                    step="2"
                    value={settings.fontSize}
                    onChange={(event) =>
                      updateSetting('fontSize', Number(event.target.value))
                    }
                  />
                </label>

                <label className="field slider-field">
                  <div className="field-head">
                    <span>透明度</span>
                    <strong>{Math.round(settings.opacity * 100)}%</strong>
                  </div>
                  <input
                    type="range"
                    min="0.1"
                    max="1"
                    step="0.05"
                    value={settings.opacity}
                    onChange={(event) =>
                      updateSetting('opacity', Number(event.target.value))
                    }
                  />
                </label>
              </div>

              <div className="field-grid">
                <label className="field slider-field">
                  <div className="field-head">
                    <span>旋转角度</span>
                    <strong>{settings.rotation}°</strong>
                  </div>
                  <input
                    type="range"
                    min="-90"
                    max="90"
                    step="1"
                    value={settings.rotation}
                    onChange={(event) =>
                      updateSetting('rotation', Number(event.target.value))
                    }
                  />
                </label>

                <div className="field field-readonly">
                  <span>平铺密度</span>
                  <strong>自动适配</strong>
                  <p>根据画布尺寸自动计算间距。</p>
                </div>
              </div>

              <div className="field-grid">
                <label className="field color-field">
                  <span>水印颜色</span>
                  <div className="color-field-row">
                    <input
                      className="color-input"
                      type="color"
                      value={settings.color}
                      onChange={(event) => updateSetting('color', event.target.value)}
                    />
                    <strong>{settings.color.toUpperCase()}</strong>
                  </div>
                </label>

                <div className="field field-readonly">
                  <span>当前文件</span>
                  <strong>{currentImage ? currentImage.name : '尚未选中'}</strong>
                  <p>{currentImage ? toDisplayFormat(currentImage.name) : '从左侧选择一张图片'}</p>
                </div>
              </div>
            </section>
          </section>

          <section className="preview-column">
            <section className="panel preview-panel">
              <div className="panel-heading panel-heading-compact">
                <div>
                  <span className="panel-eyebrow">主工作区</span>
                  <h2>预览审阅</h2>
                </div>
                <span className="meta-chip">
                  {currentImage ? '实时更新' : '等待素材'}
                </span>
              </div>

              <div className="preview-hero">
                <div className="preview-copy">
                  <span className="panel-label">当前文件</span>
                  <strong>
                    {currentImage ? currentImage.name : '选择一张图片开始预览'}
                  </strong>
                  <p>{previewSummary}</p>
                </div>

                <div className="preview-facts">
                  <span className="fact-pill">字号 {settings.fontSize}px</span>
                  <span className="fact-pill">
                    透明度 {Math.round(settings.opacity * 100)}%
                  </span>
                  <span className="fact-pill">旋转 {settings.rotation}°</span>
                </div>
              </div>

              <div className="preview-stage">
                {currentImage ? (
                  <canvas ref={canvasRef} className="preview-canvas" />
                ) : (
                  <div className="preview-placeholder">
                    <strong>先导入图片，再确认预览</strong>
                    <span>右侧即最终导出效果</span>
                  </div>
                )}
              </div>

              <div className="preview-footer">
                {previewError ? (
                  <p className="preview-error">预览失败：{previewError}</p>
                ) : null}
              </div>
            </section>

            <section className="export-dock">
              <section className="panel panel-export">
                <div className="panel-heading panel-heading-compact">
                  <div>
                    <span className="panel-eyebrow">导出</span>
                    <h2>批量输出</h2>
                  </div>
                  <span className="meta-chip">{exportPhaseLabel}</span>
                </div>

                <div className="export-grid">
                  <div className="output-box">
                    <span className="panel-label">输出位置</span>
                    <strong>{outputStatusTitle}</strong>
                    <p>{outputStatusDetail}</p>
                    {IS_TAURI ? (
                      <button
                        className="ghost-button output-button"
                        type="button"
                        onClick={() => void handlePickOutputDir()}
                        disabled={exportState.status === 'running'}
                      >
                        选择输出文件夹
                      </button>
                    ) : null}
                  </div>

                  <div className="export-action-card">
                    <div className="export-action-copy">
                      <span className="panel-label">执行导出</span>
                      <strong>{exportActionTitle}</strong>
                      <p>{exportActionDetail}</p>
                    </div>

                    <button
                      className="primary-button export-button"
                      type="button"
                      onClick={() => void handleExport()}
                      disabled={exportState.status === 'running' || !exportReady}
                    >
                      {exportButtonLabel}
                    </button>
                  </div>

                  <div className="export-summary-card">
                    <div className="summary-row">
                      <span>成功</span>
                      <strong>{successCount}</strong>
                    </div>
                    <div className="summary-row">
                      <span>失败</span>
                      <strong>{failureCount}</strong>
                    </div>
                    <div className="summary-row">
                      <span>就绪状态</span>
                      <strong>{exportReady ? '可导出' : '未就绪'}</strong>
                    </div>
                  </div>
                </div>
              </section>

              <section className="panel export-results-panel">
                <div className="panel-heading panel-heading-compact">
                  <div>
                    <span className="panel-eyebrow">结果</span>
                    <h2>导出记录</h2>
                  </div>
                  <span className="meta-chip">{exportState.results.length}</span>
                </div>

                {exportState.results.length === 0 ? (
                  <div className="empty-state">
                    <p>结果会显示在这里。</p>
                    <span>失败不会阻断后续处理</span>
                  </div>
                ) : (
                  <div className="result-list">
                    {exportState.results.map((result) => (
                      <div
                        key={`${result.imageName}-${result.detail}`}
                        className={`result-row result-${result.status}`}
                      >
                        <div className="result-copy">
                          <strong>{result.imageName}</strong>
                          <span>{result.detail}</span>
                        </div>
                        <em>{result.status === 'success' ? '成功' : '失败'}</em>
                      </div>
                    ))}
                  </div>
                )}
              </section>
            </section>
          </section>
        </section>
      </main>
    </div>
  )
}

export default App
