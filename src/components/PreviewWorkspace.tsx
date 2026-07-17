import {
  type KeyboardEvent,
  type RefObject,
  useState,
} from 'react'

import { toDisplayFormat } from '../lib/watermark'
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
      title={`${image.name} · ${image.width} × ${image.height}`}
      aria-label={image.name}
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
        {!thumbnailError ? (
          <img
            className="thumbnail-image"
            src={image.thumbnailUrl}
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
    : 'PNG / JPG / JPEG'

  const watermarkSummary = settings.text.trim()
    ? `${settings.text} · ${settings.fontSize}px · ${Math.round(
        settings.opacity * 100,
      )}% · ${settings.rotation}°`
    : '等待输入水印文字'

  const previewStatus = previewError
    ? `预览失败：${previewError}`
    : currentImage
      ? currentImage.name
      : '拖入或点击导入，预览即导出效果'

  return (
    <section className="preview-workspace">
      <section className="preview-surface">
        <div className="preview-header">
          <h2 className="preview-title">预览</h2>
          <p className="preview-meta">{previewMeta}</p>
        </div>

        <div className="preview-stage">
          {currentImage ? (
            <canvas ref={canvasRef} className="preview-canvas" />
          ) : (
            <div className="preview-empty">
              <div className="preview-empty-icon" aria-hidden="true">
                ＋
              </div>
              <strong>导入图片开始预览</strong>
              <p>支持 PNG、JPG、JPEG，可一次选择多张批量处理</p>
              <button className="toolbar-button" type="button" onClick={onImport}>
                选择图片
              </button>
            </div>
          )}
        </div>

        <div className="preview-footnote">
          <p
            className={
              previewError
                ? 'preview-message preview-message-error'
                : 'preview-message'
            }
            title={currentImage?.name}
          >
            {previewStatus}
          </p>
          <p className="preview-watermark-summary">{watermarkSummary}</p>
        </div>

        {images.length === 0 ? (
          <div className="filmstrip-empty">
            <strong>导入后缩略图会显示在这里</strong>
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
