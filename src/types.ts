import type { SupportedMimeType } from './lib/watermark'

export interface SelectedImage {
  id: string
  sourceKey: string
  name: string
  mimeType: SupportedMimeType
  width: number
  height: number
  sizeBytes: number
  file: File
  thumbnailUrl: string
}

export interface NoticeState {
  kind: 'info' | 'success' | 'error'
  text: string
}

export interface ExportProgress {
  running: boolean
  current: number
  total: number
}
