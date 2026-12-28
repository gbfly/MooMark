import { memo } from 'react'

import type { Messages } from '../lib/i18n'
import type { SelectedImage } from '../types'

interface ThumbnailStripProps {
  images: SelectedImage[]
  currentImageId: string
  disabled: boolean
  labels: Messages['thumbs']
  onSelect: (id: string) => void
  onRemove: (id: string) => void
  onAdd: () => void
}

export const ThumbnailStrip = memo(function ThumbnailStrip({
  images,
  currentImageId,
  disabled,
  labels,
  onSelect,
  onRemove,
  onAdd,
}: ThumbnailStripProps) {
  return (
    <div className="thumb-strip" role="list" aria-label={labels.listLabel}>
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
              aria-label={labels.previewImage(item.name)}
              aria-current={active ? 'true' : undefined}
            >
              <img src={item.thumbnailUrl} alt={item.name} />
            </button>
            <button
              className="thumb-remove"
              type="button"
              onClick={() => onRemove(item.id)}
              disabled={disabled}
              aria-label={labels.removeImage(item.name)}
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
        aria-label={labels.addMore}
        title={labels.addMore}
      >
        +
      </button>
    </div>
  )
})
