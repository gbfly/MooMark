import { memo } from 'react'

import type { SelectedImage } from '../types'

interface ThumbnailStripProps {
  images: SelectedImage[]
  currentImageId: string
  disabled: boolean
  onSelect: (id: string) => void
  onRemove: (id: string) => void
  onAdd: () => void
}

export const ThumbnailStrip = memo(function ThumbnailStrip({
  images,
  currentImageId,
  disabled,
  onSelect,
  onRemove,
  onAdd,
}: ThumbnailStripProps) {
  return (
    <div className="thumb-strip" role="list" aria-label="已导入图片">
      {images.map((item) => {
        const active = item.id === currentImageId
        return (
          <div
            key={item.id}
            className={`thumb ${active ? 'thumb-active' : ''}`}
            role="listitem"
          >
            <button
              className="thumb-select"
              type="button"
              onClick={() => onSelect(item.id)}
              title={item.name}
              aria-label={`预览 ${item.name}`}
              aria-current={active ? 'true' : undefined}
            >
              <img src={item.thumbnailUrl} alt={item.name} />
            </button>
            <button
              className="thumb-remove"
              type="button"
              onClick={() => onRemove(item.id)}
              disabled={disabled}
              aria-label={`移除 ${item.name}`}
            >
              ×
            </button>
          </div>
        )
      })}
      <button
        className="thumb-add"
        type="button"
        onClick={onAdd}
        disabled={disabled}
        aria-label="添加更多图片"
        title="添加更多图片"
      >
        +
      </button>
    </div>
  )
})
