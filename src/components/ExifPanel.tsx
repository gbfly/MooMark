import { memo, useState } from 'react'

import {
  formatCompactNumber,
  formatDmsCoordinate,
  formatExifFields,
  type ExifGpsData,
  type ExifMetadataSummary,
} from '../lib/exif'
import type { Messages } from '../lib/i18n'

interface ExifPanelProps {
  imageId: string
  canvasWidth: number
  canvasHeight: number
  loading: boolean
  summary: ExifMetadataSummary | null
  labels: Messages['exif']
  onClose: () => void
}

interface GpsSectionProps {
  gps: ExifGpsData
  labels: Messages['exif']
}

const GpsSection = memo(function GpsSection({ gps, labels }: GpsSectionProps) {
  const [expanded, setExpanded] = useState(false)

  const decimalText = `${gps.latitude.toFixed(6)}, ${gps.longitude.toFixed(6)}`
  const dmsText = `${formatDmsCoordinate(gps.latitude, 'N', 'S')}, ${formatDmsCoordinate(gps.longitude, 'E', 'W')}`

  return (
    <div className="exif-gps">
      <button
        type="button"
        className="exif-gps-toggle"
        aria-expanded={expanded}
        onClick={() => setExpanded((prev) => !prev)}
      >
        <span className="exif-gps-title">
          <svg
            width="14"
            height="14"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
          >
            <path d="M12 21s-6-5.33-6-10a6 6 0 1 1 12 0c0 4.67-6 10-6 10Z" />
            <circle cx="12" cy="11" r="2.2" />
          </svg>
          <span>{labels.gpsSectionTitle}</span>
        </span>
        <span className="exif-gps-meta">
          <span className="exif-local-badge">{labels.gpsLocalOnlyBadge}</span>
          <svg
            className={`exif-chevron ${expanded ? 'exif-chevron-open' : ''}`}
            width="14"
            height="14"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2.2"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
          >
            <polyline points="6 9 12 15 18 9" />
          </svg>
        </span>
      </button>

      {expanded ? (
        <div className="exif-gps-body">
          <div className="exif-gps-row">
            <span className="exif-field-label">{labels.gpsDecimalLabel}</span>
            <span className="exif-field-value exif-mono">{decimalText}</span>
          </div>
          <div className="exif-gps-row">
            <span className="exif-field-label">{labels.gpsDmsLabel}</span>
            <span className="exif-field-value exif-mono">{dmsText}</span>
          </div>
          {gps.altitudeMeters !== undefined ? (
            <div className="exif-gps-row">
              <span className="exif-field-label">{labels.gpsAltitudeLabel}</span>
              <span className="exif-field-value exif-mono">
                {formatCompactNumber(gps.altitudeMeters, 1)} m
              </span>
            </div>
          ) : null}
        </div>
      ) : null}
    </div>
  )
})

export const ExifPanel = memo(function ExifPanel({
  imageId,
  canvasWidth,
  canvasHeight,
  loading,
  summary,
  labels,
  onClose,
}: ExifPanelProps) {
  const fields = summary
    ? formatExifFields(summary, labels, {
        width: canvasWidth,
        height: canvasHeight,
      })
    : []

  return (
    <section
      className="exif-panel"
      aria-label={labels.panelTitle}
      data-testid="exif-panel"
    >
      <div className="exif-panel-head">
        <div className="exif-panel-title-wrap">
          <span className="exif-panel-title">{labels.panelTitle}</span>
          {!loading && summary ? (
            <span className="exif-count-pill">{summary.fieldCount}</span>
          ) : null}
        </div>
        <button
          type="button"
          className="exif-panel-close"
          onClick={onClose}
          aria-label={labels.closePanel}
        >
          ×
        </button>
      </div>

      {loading ? (
        <p className="exif-state-text">{labels.loading}</p>
      ) : !summary || summary.fieldCount === 0 ? (
        <div className="exif-empty">
          <p className="exif-empty-title">{labels.empty}</p>
          <p className="exif-empty-hint">{labels.emptyHint}</p>
        </div>
      ) : (
        <>
          {fields.length > 0 ? (
            <dl className="exif-grid">
              {fields.map((item) => (
                <div key={item.key} className="exif-item">
                  <dt className="exif-field-label">{item.label}</dt>
                  <dd className="exif-field-value">{item.value}</dd>
                </div>
              ))}
            </dl>
          ) : null}

          {summary.gps ? (
            <GpsSection key={imageId} gps={summary.gps} labels={labels} />
          ) : (
            <p className="exif-gps-empty">{labels.gpsNone}</p>
          )}

          <p className="exif-strip-footer">{labels.stripNotice}</p>
        </>
      )}
    </section>
  )
})
