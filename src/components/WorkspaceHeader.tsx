import type { NoticeState } from '../workspace-types'

interface WorkspaceHeaderProps {
  imagesCount: number
  notice: NoticeState | null
  isImporting: boolean
  exportRunning: boolean
  onImport: () => void
  onClear: () => void
}

function getNoticeLabel(kind: NoticeState['kind']) {
  if (kind === 'error') {
    return '错误'
  }

  if (kind === 'success') {
    return '完成'
  }

  return '状态'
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
        <h1>批量水印工作台</h1>
        {notice ? (
          <p className={`workspace-notice workspace-notice-${notice.kind}`}>
            <span>{getNoticeLabel(notice.kind)}</span>
            <strong>{notice.text}</strong>
          </p>
        ) : (
          <p className="workspace-header-summary">
            {imagesCount === 0 ? '导入图片开始处理' : `已载入 ${imagesCount} 张图片`}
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
          {isImporting ? '载入中...' : '导入图片'}
        </button>
        <button
          className="toolbar-button toolbar-button-subtle"
          type="button"
          onClick={onClear}
          disabled={imagesCount === 0 || exportRunning}
        >
          清空列表
        </button>
      </div>
    </header>
  )
}
