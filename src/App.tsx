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
import { InspectorPanel } from './components/InspectorPanel'
import { PreviewWorkspace } from './components/PreviewWorkspace'
import { WorkspaceHeader } from './components/WorkspaceHeader'
import {
  DEFAULT_WATERMARK_SETTINGS,
  IMAGE_FILTERS,
  MAX_BATCH_IMAGES,
  MAX_IMAGE_BYTES,
  buildExportFileName,
  createThumbnailUrl,
  drawWatermarkedFrame,
  fitImageIntoBox,
  getErrorMessage,
  getFileName,
  inferMimeType,
  isSupportedImage,
  loadImage,
  loadImageFromBytes,
  renderWatermarkedBlob,
} from './lib/watermark'
import type { WatermarkSettings } from './lib/watermark'
import type {
  ExportResult,
  ExportState,
  NoticeState,
  SavedExportResult,
  SelectedImage,
} from './workspace-types'

const IS_TAURI = isTauri()
const PREVIEW_MAX_WIDTH = 1280
const PREVIEW_MAX_HEIGHT = 860

function createId() {
  return typeof crypto.randomUUID === 'function'
    ? crypto.randomUUID()
    : `${Date.now()}-${Math.random().toString(16).slice(2)}`
}

function downloadBlob(blob: Blob, fileName: string) {
  const objectUrl = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = objectUrl
  link.download = fileName
  link.click()
  setTimeout(() => URL.revokeObjectURL(objectUrl), 0)
}

function revokeThumbnail(image: SelectedImage) {
  URL.revokeObjectURL(image.thumbnailUrl)
}

async function saveExportedImage(
  outputDir: string,
  imageName: string,
  bytes: Uint8Array,
) {
  return invoke<SavedExportResult>('save_exported_image', {
    outputDir,
    imageName,
    bytes,
  })
}

async function loadSelectedImage(image: SelectedImage) {
  if (image.source.kind === 'file') {
    const objectUrl = URL.createObjectURL(image.source.file)

    try {
      return await loadImage(objectUrl)
    } finally {
      URL.revokeObjectURL(objectUrl)
    }
  }

  const bytes = await readFile(image.source.path)
  return loadImageFromBytes(bytes, image.mimeType)
}

async function createImageFromPath(path: string): Promise<SelectedImage> {
  if (!isSupportedImage(path)) {
    throw new Error(`不支持的图片格式：${getFileName(path)}`)
  }

  const bytes = await readFile(path)

  if (bytes.byteLength > MAX_IMAGE_BYTES) {
    throw new Error(
      `图片过大：${getFileName(path)}（上限 ${Math.round(MAX_IMAGE_BYTES / (1024 * 1024))}MB）`,
    )
  }

  const mimeType = inferMimeType(path)
  const decoded = await loadImageFromBytes(bytes, mimeType)
  const thumbnailUrl = await createThumbnailUrl(
    decoded,
    decoded.naturalWidth,
    decoded.naturalHeight,
  )

  return {
    id: createId(),
    sourceKey: path,
    name: getFileName(path),
    mimeType,
    width: decoded.naturalWidth,
    height: decoded.naturalHeight,
    sizeBytes: bytes.byteLength,
    source: { kind: 'path', path },
    thumbnailUrl,
  }
}

async function createImageFromFile(file: File): Promise<SelectedImage> {
  if (!isSupportedImage(file.name)) {
    throw new Error(`不支持的图片格式：${file.name}`)
  }

  if (file.size > MAX_IMAGE_BYTES) {
    throw new Error(
      `图片过大：${file.name}（上限 ${Math.round(MAX_IMAGE_BYTES / (1024 * 1024))}MB）`,
    )
  }

  const mimeType = inferMimeType(file.name)
  const objectUrl = URL.createObjectURL(file)

  try {
    const decoded = await loadImage(objectUrl)
    const thumbnailUrl = await createThumbnailUrl(
      decoded,
      decoded.naturalWidth,
      decoded.naturalHeight,
    )

    return {
      id: createId(),
      sourceKey: `${file.name}:${file.size}:${file.lastModified}`,
      name: file.name,
      mimeType,
      width: decoded.naturalWidth,
      height: decoded.naturalHeight,
      sizeBytes: file.size,
      source: { kind: 'file', file },
      thumbnailUrl,
    }
  } finally {
    URL.revokeObjectURL(objectUrl)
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
      : '浏览器模式会直接下载处理后的图片。',
  })
  const [isImporting, setIsImporting] = useState(false)
  const [exportState, setExportState] = useState<ExportState>({
    status: 'idle',
    current: 0,
    total: 0,
    results: [],
  })
  const [previewError, setPreviewError] = useState<string | null>(null)
  const [showExportResults, setShowExportResults] = useState(false)
  const canvasRef = useRef<HTMLCanvasElement | null>(null)
  const fileInputRef = useRef<HTMLInputElement | null>(null)
  const decodedImageCacheRef = useRef(new Map<string, HTMLImageElement>())
  const activeThumbnailUrlsRef = useRef(new Set<string>())
  const previewSettings = useDeferredValue(settings)
  const currentImage = images.find((item) => item.id === currentImageId) ?? null
  const currentImageIndex = currentImage
    ? images.findIndex((image) => image.id === currentImage.id) + 1
    : 0
  const successCount = exportState.results.filter(
    (result) => result.status === 'success',
  ).length
  const failureCount = exportState.results.length - successCount

  useEffect(() => {
    const decodedImageCache = decodedImageCacheRef.current
    const activeThumbnailUrls = activeThumbnailUrlsRef.current

    return () => {
      for (const url of activeThumbnailUrls) {
        URL.revokeObjectURL(url)
      }
      activeThumbnailUrls.clear()
      decodedImageCache.clear()
    }
  }, [])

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
        setPreviewError(null)
        return
      }

      try {
        let image = decodedImageCacheRef.current.get(currentImage.id)

        if (!image) {
          image = await loadSelectedImage(currentImage)

          if (cancelled) {
            return
          }

          decodedImageCacheRef.current.set(currentImage.id, image)
        }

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
      const remainingSlots = MAX_BATCH_IMAGES - images.length

      if (remainingSlots <= 0) {
        setNotice({
          kind: 'error',
          text: `一次最多导入 ${MAX_BATCH_IMAGES} 张图片。`,
        })
        return
      }

      const loadedImages = await nextImages
      const rejectedMessages: string[] = []
      const knownKeys = new Set(images.map((image) => image.sourceKey))
      const uniqueImages: SelectedImage[] = []
      for (const image of loadedImages) {
        if (uniqueImages.length >= remainingSlots) {
          rejectedMessages.push(`已达到 ${MAX_BATCH_IMAGES} 张上限，其余图片已跳过。`)
          revokeThumbnail(image)
          continue
        }

        if (knownKeys.has(image.sourceKey)) {
          rejectedMessages.push(`已跳过重复图片：${image.name}`)
          revokeThumbnail(image)
          continue
        }

        knownKeys.add(image.sourceKey)
        uniqueImages.push(image)
      }

      for (const image of uniqueImages) {
        activeThumbnailUrlsRef.current.add(image.thumbnailUrl)
      }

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
          text: `已载入 ${uniqueImages.length} 张。${rejectedMessages[0]}`,
        })
      } else {
        setNotice({
          kind: 'success',
          text: `已载入 ${uniqueImages.length} 张图片。`,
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

      const settled = await Promise.allSettled(paths.map(createImageFromPath))
      const loaded: SelectedImage[] = []
      const errors: string[] = []

      for (const result of settled) {
        if (result.status === 'fulfilled') {
          loaded.push(result.value)
        } else {
          errors.push(getErrorMessage(result.reason))
        }
      }

      if (errors.length > 0 && loaded.length === 0) {
        setNotice({
          kind: 'error',
          text: errors[0],
        })
        return
      }

      await handleImageSelection(Promise.resolve(loaded))

      if (errors.length > 0) {
        setNotice({
          kind: 'info',
          text: `部分图片导入失败：${errors[0]}`,
        })
      }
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

    const settled = await Promise.allSettled(files.map(createImageFromFile))
    const loaded: SelectedImage[] = []
    const errors: string[] = []

    for (const result of settled) {
      if (result.status === 'fulfilled') {
        loaded.push(result.value)
      } else {
        errors.push(getErrorMessage(result.reason))
      }
    }

    if (errors.length > 0 && loaded.length === 0) {
      setNotice({
        kind: 'error',
        text: errors[0],
      })
      return
    }

    await handleImageSelection(Promise.resolve(loaded))

    if (errors.length > 0) {
      setNotice({
        kind: 'info',
        text: `部分图片导入失败：${errors[0]}`,
      })
    }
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
    decodedImageCacheRef.current.delete(imageId)
    const target = images.find((image) => image.id === imageId)
    if (target) {
      activeThumbnailUrlsRef.current.delete(target.thumbnailUrl)
      revokeThumbnail(target)
    }

    const nextImages = images.filter((image) => image.id !== imageId)
    setImages(nextImages)

    if (imageId === currentImageId) {
      setCurrentImageId(nextImages[0]?.id ?? null)
    }

    if (nextImages.length === 0) {
      setOutputDir(null)
      setShowExportResults(false)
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

    for (const image of images) {
      activeThumbnailUrlsRef.current.delete(image.thumbnailUrl)
      revokeThumbnail(image)
    }
    decodedImageCacheRef.current.clear()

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
      setShowExportResults(false)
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

    setShowExportResults(false)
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
        let previewImage = decodedImageCacheRef.current.get(image.id)

        if (!previewImage) {
          previewImage = await loadSelectedImage(image)
          decodedImageCacheRef.current.set(image.id, previewImage)
        }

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
    setShowExportResults(results.length > 0)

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
          : `成功 ${successful} 张，失败 ${failed} 张。请查看导出记录。`,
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

  const hasImages = images.length > 0
  const hasWatermarkText = settings.text.trim().length > 0
  const outputReady = IS_TAURI ? Boolean(outputDir) : true
  const exportReady = hasImages && hasWatermarkText && outputReady

  const exportButtonLabel =
    exportState.status === 'running'
      ? `处理中 ${exportState.current}/${exportState.total}`
      : IS_TAURI
        ? '开始导出'
        : '下载结果'

  const outputStatusTitle = IS_TAURI
    ? outputDir
      ? '输出目录已就绪'
      : '等待选择输出目录'
    : '浏览器下载模式'

  const outputStatusDetail = IS_TAURI
    ? outputDir ?? '导出到新的文件夹，不覆盖原图。'
    : '处理完成后会直接下载结果文件。'

  let batchStatusText = '先导入图片'

  if (exportState.status === 'running') {
    batchStatusText = `正在处理 ${exportState.current}/${exportState.total}`
  } else if (exportState.status === 'done') {
    batchStatusText =
      failureCount === 0
        ? `已完成，${successCount} 张成功`
        : `已完成，${successCount} 成功 / ${failureCount} 失败`
  } else if (!hasImages) {
    batchStatusText = '先导入图片'
  } else if (!hasWatermarkText) {
    batchStatusText = '输入水印文字后即可导出'
  } else if (!outputReady) {
    batchStatusText = '选择输出目录后即可导出'
  } else {
    batchStatusText = '已就绪，可开始导出'
  }

  return (
    <div className="app-shell">
      <input
        ref={fileInputRef}
        className="visually-hidden"
        type="file"
        accept=".png,.jpg,.jpeg"
        multiple
        onChange={(event) => void handleBrowserFileChange(event)}
      />

      <main className="workspace-shell">
        <WorkspaceHeader
          imagesCount={images.length}
          notice={notice}
          isImporting={isImporting}
          exportRunning={exportState.status === 'running'}
          onImport={() => void handlePickImages()}
          onClear={() => void clearImages()}
        />

        <section className="workspace-layout">
          <PreviewWorkspace
            canvasRef={canvasRef}
            currentImage={currentImage}
            currentImageIndex={currentImageIndex}
            images={images}
            previewError={previewError}
            settings={settings}
            onImport={() => void handlePickImages()}
            onRemoveImage={removeImage}
            onSelectImage={setCurrentImageId}
          />

          <InspectorPanel
            settings={settings}
            exportButtonLabel={exportButtonLabel}
            exportReady={exportReady}
            exportRunning={exportState.status === 'running'}
            exportState={exportState}
            isTauri={IS_TAURI}
            outputDir={outputDir}
            outputStatusTitle={outputStatusTitle}
            outputStatusDetail={outputStatusDetail}
            batchStatusText={batchStatusText}
            showExportResults={showExportResults}
            onExport={handleExport}
            onPickOutputDir={handlePickOutputDir}
            onToggleExportResults={() =>
              setShowExportResults((previous) => !previous)
            }
            updateSetting={updateSetting}
          />
        </section>
      </main>
    </div>
  )
}

export default App
