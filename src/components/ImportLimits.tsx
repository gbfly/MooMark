import { memo } from 'react'

import type { Messages } from '../lib/i18n'
import {
  MAX_BATCH_BYTES,
  MAX_BATCH_IMAGES,
  MAX_IMAGE_BYTES,
} from '../lib/watermark'

const BYTES_PER_MB = 1024 * 1024

interface ImportLimitsProps {
  labels: Messages['preview']
  variant?: 'dropzone' | 'pane'
}

export const ImportLimits = memo(function ImportLimits({
  labels,
  variant = 'dropzone',
}: ImportLimitsProps) {
  const maxImageMb = Math.round(MAX_IMAGE_BYTES / BYTES_PER_MB)
  const maxBatchMb = Math.round(MAX_BATCH_BYTES / BYTES_PER_MB)

  return (
    <span
      className={`import-limits ${variant === 'pane' ? 'import-limits-pane' : ''}`}
      aria-label={labels.importLimitsLabel}
    >
      <span className="import-limit-pill">
        <span className="import-limit-icon" aria-hidden="true">
          <svg
            width="13"
            height="13"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.9"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <rect x="4" y="4" width="16" height="16" rx="3" />
            <circle cx="9" cy="9.5" r="1.3" fill="currentColor" stroke="none" />
            <path d="m20 15-4.5-4.5L7 19" />
          </svg>
        </span>
        <span>{labels.limitPerImage(maxImageMb)}</span>
      </span>

      <span className="import-limit-pill">
        <span className="import-limit-icon" aria-hidden="true">
          <svg
            width="13"
            height="13"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.9"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <path d="M12 3 3 7.5 12 12l9-4.5L12 3Z" />
            <path d="m3 12 9 4.5 9-4.5" />
            <path d="m3 16.5 9 4.5 9-4.5" />
          </svg>
        </span>
        <span>{labels.limitPerBatch(maxBatchMb)}</span>
      </span>

      <span className="import-limit-pill">
        <span className="import-limit-icon" aria-hidden="true">
          <svg
            width="13"
            height="13"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.9"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <rect x="3.5" y="3.5" width="7" height="7" rx="1.5" />
            <rect x="13.5" y="3.5" width="7" height="7" rx="1.5" />
            <rect x="3.5" y="13.5" width="7" height="7" rx="1.5" />
            <rect x="13.5" y="13.5" width="7" height="7" rx="1.5" />
          </svg>
        </span>
        <span>{labels.limitMaxCount(MAX_BATCH_IMAGES)}</span>
      </span>
    </span>
  )
})
