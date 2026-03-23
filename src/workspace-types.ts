import type { SupportedMimeType } from './lib/watermark'

export interface SelectedImage {
  id: string
  sourceKey: string
  name: string
  bytes: Uint8Array
  mimeType: SupportedMimeType
  width: number
  height: number
  sizeBytes: number
  path?: string
}

export interface ExportResult {
  imageName: string
  status: 'success' | 'error'
  detail: string
}

export interface ExportState {
  status: 'idle' | 'running' | 'done'
  current: number
  total: number
  results: ExportResult[]
}

export interface NoticeState {
  kind: 'info' | 'success' | 'error'
  text: string
}

export interface SavedExportResult {
  fileName: string
  filePath: string
}
