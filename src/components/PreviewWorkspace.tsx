import {
  type KeyboardEvent,
  type RefObject,
  useEffect,
  useMemo,
  useState,
} from 'react'

import {
  createObjectUrl,
  toDisplayFormat,
} from '../lib/watermark'
import type { WatermarkSettings } from '../lib/watermark'
import type { SelectedImage } from '../workspace-types'

interface PreviewWorkspaceProps {
  canvasRef: RefObject<HTMLCanvasElement | null>
  currentImage: SelectedImage | null
  currentImageIndex: number
  images: SelectedImage[]
  previewError: string | null
  settings: WatermarkSettings
  onImport: () => void
  onRemoveImage: (imageId: string) => void
  onSelectImage: (imageId: string) => void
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

interface FilmstripItemProps {
  image: SelectedImage
  active: boolean
  onRemove: (imageId: string) => void
  onSelect: (imageId: string) => void
}

function FilmstripItem({
  image,
  active,
  onRemove,
  onSelect,
}: FilmstripItemProps) {
  const [thumbnailError, setThumbnailError] = useState(false)
  const thumbnailUrl = useMemo(
    () => createObjectUrl(image.bytes, image.mimeType),
    [image.bytes, image.mimeType],
  )

  useEffect(() => {
    return () => {
      URL.revokeObjectURL(thumbnailUrl)
    }
  }, [thumbnailUrl])

  function handleKeyDown(event: KeyboardEvent<HTMLElement>) {
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault()
      onSelect(image.id)
    }
  }

  return (
    <article
      className={`filmstrip-item ${active ? 'filmstrip-item-active' : ''}`}
      onClick={() => onSelect(image.id)}
      onKeyDown={handleKeyDown}
      role="button"
      tabIndex={0}
    >
      <button
        className="thumbnail-remove"
        type="button"
        onClick={(event) => {
          event.stopPropagation()
          onRemove(image.id)
        }}
        aria-label={`移除 ${image.name}`}
      >
        ×
      </button>

      <div className="thumbnail-frame">
        {thumbnailUrl && !thumbnailError ? (
          <img
            className="thumbnail-image"
            src={thumbnailUrl}
            alt={image.name}
            onError={(event) => {
              setThumbnailError(true)
              event.currentTarget.removeAttribute('src')
            }}
          />
        ) : (
          <div className="thumbnail-fallback">
            <span>{toDisplayFormat(image.name)}</span>
          </div>
        )}
      </div>

      <div className="filmstrip-copy">
        <strong title={image.name}>{image.name}</strong>
        <span>
          {image.width} × {image.height} · {toDisplayFormat(image.name)}
        </span>
      </div>
    </article>
  )
}

export function PreviewWorkspace({
  canvasRef,
  currentImage,
  currentImageIndex,
  images,
  previewError,
  settings,
  onImport,
  onRemoveImage,
  onSelectImage,
}: PreviewWorkspaceProps) {
  const previewMeta = currentImage
    ? `${currentImageIndex}/${images.length} · ${currentImage.width} × ${currentImage.height} · ${toDisplayFormat(
        currentImage.name,
      )} · ${formatFileSize(currentImage.sizeBytes)}`
    : '支持 PNG、JPG、JPEG'

  const watermarkSummary = settings.text.trim()
    ? `水印“${settings.text}” · ${settings.fontSize}px · ${Math.round(
        settings.opacity * 100,
      )}% · ${settings.rotation}° · ${settings.color.toUpperCase()}`
    : '输入水印文字后会立即同步到预览。'

  const previewStatus = previewError
    ? `预览失败：${previewError}`
    : currentImage
      ? '正在显示最终导出效果的实时预览。'
      : '导入图片后可立即查看最终导出效果。'

  return (
    <section className="preview-workspace">
      <section className="preview-surface">
        <div className="preview-header">
          <div className="preview-heading">
            <span className="section-label">Preview</span>
            <h2>{currentImage ? currentImage.name : '实时预览'}</h2>
          </div>
          <p className="preview-meta">{previewMeta}</p>
        </div>

        <div className="preview-stage">
          {currentImage ? (
            <canvas ref={canvasRef} className="preview-canvas" />
          ) : (
            <div className="preview-empty">
              <span className="section-label">Start</span>
              <strong>导入图片，先看效果再决定怎么导出。</strong>
              <p>这里会显示最终水印结果，而不是抽象的参数状态。</p>
              <button className="toolbar-button" type="button" onClick={onImport}>
                导入图片
              </button>
            </div>
          )}
        </div>

        <div className="preview-footnote">
          <p className={previewError ? 'preview-message preview-message-error' : 'preview-message'}>
            {previewStatus}
          </p>
          <p className="preview-watermark-summary">{watermarkSummary}</p>
        </div>
      </section>

      <section className="filmstrip-surface">
        <div className="filmstrip-header">
          <div>
            <span className="section-label">Library</span>
            <h3>素材胶片带</h3>
          </div>
          <p>{images.length === 0 ? '还没有图片' : `${images.length} 张已载入`}</p>
        </div>

        {images.length === 0 ? (
          <div className="filmstrip-empty">
            <strong>导入后会在这里显示缩略图。</strong>
            <p>切换预览不再依赖阅读文件名。</p>
          </div>
        ) : (
          <div className="filmstrip-list" role="list" aria-label="已导入图片">
            {images.map((image) => (
              <FilmstripItem
                key={image.id}
                image={image}
                active={image.id === currentImage?.id}
                onRemove={onRemoveImage}
                onSelect={onSelectImage}
              />
            ))}
          </div>
        )}
      </section>
    </section>
  )
}
