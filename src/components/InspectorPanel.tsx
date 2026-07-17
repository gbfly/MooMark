import type { WatermarkSettings } from '../lib/watermark'
import { WATERMARK_COLOR_PRESETS } from '../lib/watermark'
import type { ExportState } from '../workspace-types'

interface InspectorPanelProps {
  settings: WatermarkSettings
  exportButtonLabel: string
  exportReady: boolean
  exportRunning: boolean
  exportState: ExportState
  isTauri: boolean
  outputDir: string | null
  outputStatusTitle: string
  outputStatusDetail: string
  batchStatusText: string
  showExportResults: boolean
  onExport: () => Promise<void>
  onPickOutputDir: () => Promise<void>
  onToggleExportResults: () => void
  updateSetting: <Key extends keyof WatermarkSettings>(
    key: Key,
    value: WatermarkSettings[Key],
  ) => void
}

export function InspectorPanel({
  settings,
  exportButtonLabel,
  exportReady,
  exportRunning,
  exportState,
  isTauri,
  outputDir,
  outputStatusTitle,
  outputStatusDetail,
  batchStatusText,
  showExportResults,
  onExport,
  onPickOutputDir,
  onToggleExportResults,
  updateSetting,
}: InspectorPanelProps) {
  const exportProgress =
    exportState.status === 'running' && exportState.total > 0
      ? Math.round((exportState.current / exportState.total) * 100)
      : exportState.status === 'done'
        ? 100
        : 0

  return (
    <aside className="inspector-shell">
      <div className="inspector-scroll">
        <section className="inspector-group">
          <div className="inspector-group-header">
            <h2>水印</h2>
          </div>

          <label className="inspector-field">
            <span className="field-label">文字</span>
            <input
              className="text-input"
              type="text"
              value={settings.text}
              maxLength={60}
              placeholder="例如：内部资料"
              onChange={(event) => updateSetting('text', event.target.value)}
            />
          </label>

          <label className="inspector-field inspector-field-inline">
            <span className="field-label">字号</span>
            <input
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
            <strong>{settings.fontSize}</strong>
          </label>

          <label className="inspector-field inspector-field-inline">
            <span className="field-label">透明</span>
            <input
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
            <strong>{Math.round(settings.opacity * 100)}%</strong>
          </label>

          <label className="inspector-field inspector-field-inline">
            <span className="field-label">旋转</span>
            <input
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
            <strong>{settings.rotation}°</strong>
          </label>

          <div className="inspector-field">
            <div className="field-row color-row-head">
              <span className="field-label">颜色</span>
            </div>
            <div className="color-presets" role="list" aria-label="常用颜色">
              {WATERMARK_COLOR_PRESETS.map((color) => {
                const active =
                  settings.color.toLowerCase() === color.toLowerCase()

                return (
                  <button
                    key={color}
                    type="button"
                    className={`color-chip ${active ? 'color-chip-active' : ''}`}
                    style={{ backgroundColor: color }}
                    aria-label={`选择颜色 ${color}`}
                    aria-pressed={active}
                    onClick={() => updateSetting('color', color)}
                  />
                )
              })}
            </div>
            <div className="color-input-row">
              <input
                className="color-input"
                type="color"
                value={settings.color}
                onChange={(event) => updateSetting('color', event.target.value)}
                aria-label="自定义颜色"
              />
              <div className="color-swatch-value">
                {settings.color.toUpperCase()}
              </div>
            </div>
          </div>

          <p className="inspector-note">平铺密度会根据画布尺寸自动适配。</p>
        </section>

        <section className="inspector-group">
          <div className="inspector-group-header">
            <h2>导出</h2>
          </div>

          <div className="output-block">
            <strong>{outputStatusTitle}</strong>
            <p className={outputDir ? 'output-path' : undefined} title={outputDir ?? undefined}>
              {outputStatusDetail}
            </p>
            {isTauri ? (
              <button
                className="toolbar-button toolbar-button-subtle"
                type="button"
                onClick={() => void onPickOutputDir()}
                disabled={exportRunning}
              >
                {outputDir ? '更换文件夹' : '选择输出文件夹'}
              </button>
            ) : null}
          </div>
        </section>

        {exportState.results.length > 0 ? (
          <section className="inspector-group inspector-results">
            <button
              className="results-toggle"
              type="button"
              onClick={onToggleExportResults}
            >
              <span>
                导出记录
                <strong>{exportState.results.length}</strong>
              </span>
              <em>{showExportResults ? '收起' : '展开'}</em>
            </button>

            {showExportResults ? (
              <div className="result-list">
                {exportState.results.map((result) => (
                  <div
                    key={`${result.imageName}-${result.detail}`}
                    className={`result-item result-item-${result.status}`}
                  >
                    <div className="result-copy">
                      <strong>{result.imageName}</strong>
                      <span>{result.detail}</span>
                    </div>
                    <em>{result.status === 'success' ? '成功' : '失败'}</em>
                  </div>
                ))}
              </div>
            ) : null}
          </section>
        ) : null}
      </div>

      <div className="inspector-footer">
        <div className="export-status-line">
          <span>状态</span>
          <strong>{batchStatusText}</strong>
        </div>
        {exportState.status === 'running' || exportState.status === 'done' ? (
          <div
            className="export-progress"
            role="progressbar"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={exportProgress}
          >
            <span style={{ width: `${exportProgress}%` }} />
          </div>
        ) : null}
        <button
          className="export-button"
          type="button"
          onClick={() => void onExport()}
          disabled={exportRunning || !exportReady}
        >
          {exportButtonLabel}
        </button>
      </div>
    </aside>
  )
}
