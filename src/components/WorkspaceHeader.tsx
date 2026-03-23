import type { NoticeState } from '../workspace-types'

interface WorkspaceHeaderProps {
  imagesCount: number
  currentImageName: string | null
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
  currentImageName,
  notice,
  isImporting,
  exportRunning,
  onImport,
  onClear,
}: WorkspaceHeaderProps) {
  const summary =
    imagesCount === 0
      ? '导入图片后即可实时预览批量水印效果。'
      : `已载入 ${imagesCount} 张图片${currentImageName ? `，当前预览 ${currentImageName}` : '。'}`

  return (
    <header className="workspace-header">
      <div className="workspace-header-copy">
        <span className="workspace-kicker">Watermarker</span>
        <h1>批量水印工作台</h1>
        <p className="workspace-header-summary">{summary}</p>
        {notice ? (
          <p className={`workspace-notice workspace-notice-${notice.kind}`}>
            <span>{getNoticeLabel(notice.kind)}</span>
            <strong>{notice.text}</strong>
          </p>
        ) : null}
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
