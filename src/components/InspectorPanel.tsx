import type { WatermarkSettings } from '../lib/watermark'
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
  return (
    <aside className="inspector-shell">
      <div className="inspector-scroll">
        <section className="inspector-group">
          <div className="inspector-group-header">
            <span className="section-label">Text</span>
            <h2>水印文字</h2>
          </div>

          <label className="inspector-field">
            <span className="field-label">内容</span>
            <input
              className="text-input"
              type="text"
              value={settings.text}
              maxLength={60}
              placeholder="输入水印内容"
              onChange={(event) => updateSetting('text', event.target.value)}
            />
          </label>
        </section>

        <section className="inspector-group">
          <div className="inspector-group-header">
            <span className="section-label">Controls</span>
            <h2>核心参数</h2>
          </div>

          <label className="inspector-field">
            <div className="field-row">
              <span className="field-label">字号</span>
              <strong>{settings.fontSize}px</strong>
            </div>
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
          </label>

          <label className="inspector-field">
            <div className="field-row">
              <span className="field-label">透明度</span>
              <strong>{Math.round(settings.opacity * 100)}%</strong>
            </div>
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
          </label>

          <label className="inspector-field">
            <div className="field-row">
              <span className="field-label">旋转</span>
              <strong>{settings.rotation}°</strong>
            </div>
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
          </label>

          <label className="inspector-field">
            <div className="field-row">
              <span className="field-label">颜色</span>
              <strong>{settings.color.toUpperCase()}</strong>
            </div>
            <div className="color-input-row">
              <input
                className="color-input"
                type="color"
                value={settings.color}
                onChange={(event) => updateSetting('color', event.target.value)}
              />
              <div className="color-swatch-value">{settings.color.toUpperCase()}</div>
            </div>
          </label>

          <p className="inspector-note">平铺密度会根据画布尺寸自动适配。</p>
        </section>

        <section className="inspector-group">
          <div className="inspector-group-header">
            <span className="section-label">Output</span>
            <h2>输出位置</h2>
          </div>

          <div className="output-block">
            <strong>{outputStatusTitle}</strong>
            <p>{outputStatusDetail}</p>
            {isTauri ? (
              <button
                className="toolbar-button toolbar-button-subtle"
                type="button"
                onClick={() => void onPickOutputDir()}
                disabled={exportRunning}
              >
                {outputDir ? '更换输出文件夹' : '选择输出文件夹'}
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
          <span>批次状态</span>
          <strong>{batchStatusText}</strong>
        </div>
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
