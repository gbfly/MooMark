import type { NoticeState } from '../workspace-types'

interface WorkspaceHeaderProps {
  imagesCount: number
  notice: NoticeState | null
  isImporting: boolean
  exportRunning: boolean
  onImport: () => void
  onClear: () => void
}

export function WorkspaceHeader({
  imagesCount,
  notice,
  isImporting,
  exportRunning,
  onImport,
  onClear,
}: WorkspaceHeaderProps) {
  return (
    <header className="workspace-header">
      <div className="workspace-header-copy">
        <h1>Watermarker</h1>
        {notice ? (
          <p className={`workspace-notice workspace-notice-${notice.kind}`}>
            <span>
              {notice.kind === 'error'
                ? '错误'
                : notice.kind === 'success'
                  ? '完成'
                  : '提示'}
            </span>
            <strong>{notice.text}</strong>
          </p>
        ) : (
          <p className="workspace-header-summary">
            {imagesCount === 0
              ? '导入图片，实时预览后批量导出'
              : `已载入 ${imagesCount} 张图片`}
          </p>
        )}
      </div>

      <div className="workspace-header-actions">
        <button
          className="toolbar-button"
          type="button"
          onClick={onImport}
          disabled={isImporting || exportRunning}
        >
          {isImporting ? '载入中…' : '导入图片'}
        </button>
        <button
          className="toolbar-button toolbar-button-subtle"
          type="button"
          onClick={onClear}
          disabled={imagesCount === 0 || exportRunning}
        >
          清空
        </button>
      </div>
    </header>
  )
}
