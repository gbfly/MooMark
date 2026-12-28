export type ErrorCode =
  | 'canvasContextUnavailable'
  | 'thumbnailEncodeFailed'
  | 'imageDecodeFailed'
  | 'invalidImageSize'
  | 'emptyFile'
  | 'fileTooLarge'
  | 'unsupportedFormat'
  | 'resolutionTooHigh'
  | 'exportResolutionTooHigh'
  | 'exportEncodeFailed'

export type ErrorParams = Record<string, string | number>

export class AppError extends Error {
  readonly code: ErrorCode
  readonly params?: ErrorParams

  constructor(code: ErrorCode, fallbackMessage: string, params?: ErrorParams) {
    super(fallbackMessage)
    this.name = 'AppError'
    this.code = code
    this.params = params
  }
}
