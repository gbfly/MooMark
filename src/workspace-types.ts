import type { SupportedMimeType } from './lib/watermark'

export type ImageSource =
  | {
      kind: 'path'
      path: string
    }
  | {
      kind: 'file'
      file: File
    }

export interface SelectedImage {
  id: string
  sourceKey: string
  name: string
  mimeType: SupportedMimeType
  width: number
  height: number
  sizeBytes: number
  source: ImageSource
  thumbnailUrl: string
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
