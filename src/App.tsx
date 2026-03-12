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
      ? '先选择图片，再调整平铺水印参数并导出到新文件夹。'
      : '浏览器模式会直接下载处理后的图片；桌面模式可导出到新文件夹。',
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
          : `成功 ${successful} 张，失败 ${failed} 张。请查看下方结果列表。`,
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

      <header className="topbar">
        <div className="brand-block">
          <p className="eyebrow">Desktop Watermarker</p>
          <h1>watermarker</h1>
          <p className="hero-copy">
            选择 PNG 或 JPG 图片，实时预览平铺文字水印，并批量导出到新文件夹。
          </p>
        </div>

        <div className="command-dock">
          <div className="dock-metrics">
            <div className="metric-pill">
              <span>图片</span>
              <strong>{images.length}</strong>
            </div>
            <div className="metric-pill metric-pill-success">
              <span>成功</span>
              <strong>{successCount}</strong>
            </div>
            <div className="metric-pill metric-pill-danger">
              <span>失败</span>
              <strong>{failureCount}</strong>
            </div>
          </div>

          <div className="hero-actions">
            <button
              className="primary-button"
              type="button"
              onClick={() => void handlePickImages()}
              disabled={isImporting || exportState.status === 'running'}
            >
              {isImporting ? '载入中...' : '选择图片'}
            </button>
            <button
              className="ghost-button"
              type="button"
              onClick={() => void clearImages()}
              disabled={images.length === 0 || exportState.status === 'running'}
            >
              清空列表
            </button>
            <button
              className="primary-button"
              type="button"
              onClick={() => void handleExport()}
              disabled={
                exportState.status === 'running' ||
                images.length === 0 ||
                !settings.text.trim()
              }
            >
              {IS_TAURI ? '导出结果' : '下载结果'}
            </button>
          </div>
        </div>
      </header>

      {notice ? (
        <section className={`notice notice-${notice.kind}`}>
          <span className="notice-label">{noticeLabel}</span>
          <strong>{notice.text}</strong>
        </section>
      ) : null}

      <main className="workspace">
        <aside className="left-column">
          <section className="panel panel-list">
            <div className="panel-heading">
              <div>
                <p className="panel-kicker">Images</p>
                <h2>图片列表</h2>
              </div>
              <span className="count-chip">{images.length}</span>
            </div>

            {images.length === 0 ? (
              <div className="empty-state">
                <p>还没有图片。</p>
                <span>支持 PNG、JPG、JPEG，多选后会批量导出。</span>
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
                        <div>
                          <strong>{image.name}</strong>
                          <span>
                            {image.width} x {image.height} ·{' '}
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
                        {active ? <em>当前预览</em> : null}
                      </div>
                    </div>
                  )
                })}
              </div>
            )}
          </section>

          <section className="panel panel-export">
            <div className="panel-heading">
              <div>
                <p className="panel-kicker">Export</p>
                <h2>导出</h2>
              </div>
              <span className="meta-chip">
                {exportState.status === 'running' ? '进行中' : '待执行'}
              </span>
            </div>

            <div className="output-box">
              {IS_TAURI ? (
                <>
                  <p>{outputDir ?? '尚未选择输出文件夹'}</p>
                  <button
                    className="ghost-button output-button"
                    type="button"
                    onClick={() => void handlePickOutputDir()}
                    disabled={exportState.status === 'running'}
                  >
                    选择输出文件夹
                  </button>
                </>
              ) : (
                <p>浏览器模式会直接下载文件，不覆盖原图。</p>
              )}
            </div>

            <button
              className="primary-button export-button"
              type="button"
              onClick={() => void handleExport()}
              disabled={
                exportState.status === 'running' ||
                images.length === 0 ||
                !settings.text.trim()
              }
            >
              {exportButtonLabel}
            </button>

            <div className="export-summary">
              <span>成功 {successCount}</span>
              <span>失败 {failureCount}</span>
            </div>
          </section>
        </aside>

        <section className="control-column">
          <section className="panel panel-controls">
            <div className="panel-heading">
              <div>
                <p className="panel-kicker">Watermark</p>
                <h2>水印参数</h2>
              </div>
              <span className="meta-chip">自动适配</span>
            </div>

            <label className="field">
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
              水印会根据字号和图片尺寸自动调整平铺密度，字号越大，间距会自动变疏。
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
                <span>密度模式</span>
                <strong>自动活动</strong>
              </div>
            </div>

            <div className="field-grid compact-grid">
              <label className="field color-field">
                <span>颜色</span>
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
                <span>当前图片</span>
                <strong>{currentImage ? currentImage.name : '未选择'}</strong>
              </div>
            </div>
          </section>

          <section className="panel panel-results">
            <div className="panel-heading">
              <div>
                <p className="panel-kicker">Results</p>
                <h2>导出结果</h2>
              </div>
            </div>

            {exportState.results.length === 0 ? (
              <div className="empty-state">
                <p>导出后会在这里显示结果。</p>
                <span>失败项不会阻断其他图片继续处理。</span>
              </div>
            ) : (
              <div className="result-list">
                {exportState.results.map((result) => (
                  <div
                    key={`${result.imageName}-${result.detail}`}
                    className={`result-row result-${result.status}`}
                  >
                    <div>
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

        <section className="preview-column">
          <section className="panel preview-panel">
            <div className="panel-heading">
              <div>
                <p className="panel-kicker">Preview</p>
                <h2>实时预览</h2>
              </div>
              {currentImage ? (
                <span className="meta-chip">
                  {currentImage.width} x {currentImage.height}
                </span>
              ) : (
                <span className="meta-chip">等待图片</span>
              )}
            </div>

            <div className="preview-stage">
              {currentImage ? (
                <canvas ref={canvasRef} className="preview-canvas" />
              ) : (
                <div className="preview-placeholder">
                  <strong>选择一张图片开始预览</strong>
                  <span>当前参数会同步应用到自动密度的批量导出。</span>
                </div>
              )}
            </div>

            {previewError ? (
              <p className="preview-error">预览失败：{previewError}</p>
            ) : null}
          </section>
        </section>
      </main>
    </div>
  )
}

export default App
