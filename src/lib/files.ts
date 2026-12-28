import { extensionForMimeType, isSupportedImage } from './watermark'
import type { SupportedMimeType } from './watermark'

const DOWNLOAD_REVOKE_DELAY_MS = 60_000

const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]
const JPEG_SIGNATURE = [0xff, 0xd8, 0xff]

export function createId() {
  return typeof crypto.randomUUID === 'function'
    ? crypto.randomUUID()
    : `${Date.now()}-${Math.random().toString(16).slice(2)}`
}

export function formatFileSize(sizeBytes: number) {
  if (!Number.isFinite(sizeBytes) || sizeBytes <= 0) {
    return '0 B'
  }

  if (sizeBytes < 1024) {
    return `${Math.round(sizeBytes)} B`
  }

  if (sizeBytes < 1024 * 1024) {
    return `${(sizeBytes / 1024).toFixed(1)} KB`
  }

  return `${(sizeBytes / (1024 * 1024)).toFixed(2)} MB`
}

export function detectMimeTypeFromBytes(
  bytes: Uint8Array,
): SupportedMimeType | null {
  if (
    bytes.length >= PNG_SIGNATURE.length &&
    PNG_SIGNATURE.every((value, index) => bytes[index] === value)
  ) {
    return 'image/png'
  }

  if (
    bytes.length >= JPEG_SIGNATURE.length &&
    JPEG_SIGNATURE.every((value, index) => bytes[index] === value)
  ) {
    return 'image/jpeg'
  }

  return null
}

export async function detectImageMimeType(
  file: File,
): Promise<SupportedMimeType | null> {
  const headerBuffer = await file.slice(0, 12).arrayBuffer()
  return detectMimeTypeFromBytes(new Uint8Array(headerBuffer))
}

export function normalizeImageFile(
  file: File,
  detectedMimeType: SupportedMimeType,
  index: number,
  prefix = 'image',
) {
  if (file.name && isSupportedImage(file.name)) {
    const extMatches =
      detectedMimeType === 'image/png'
        ? file.name.toLowerCase().endsWith('.png')
        : /\.(jpg|jpeg)$/i.test(file.name)

    if (extMatches) {
      return file
    }

    const baseWithoutExt = file.name.replace(/\.[^.]+$/, '') || `${prefix}-${index + 1}`
    const correctExt = extensionForMimeType(detectedMimeType)
    return new File([file], `${baseWithoutExt}.${correctExt}`, {
      type: detectedMimeType,
      lastModified: file.lastModified || Date.now() + index,
    })
  }

  const stamp = new Date().toISOString().replace(/[:.]/g, '-')
  const ext = extensionForMimeType(detectedMimeType)
  const name = file.name
    ? `${file.name}.${ext}`
    : `${prefix}-${stamp}-${index + 1}.${ext}`

  return new File([file], name, {
    type: detectedMimeType,
    lastModified: file.lastModified || Date.now() + index,
  })
}

export function isEditableElement(target: EventTarget | null) {
  if (!(target instanceof HTMLElement)) {
    return false
  }

  if (target.isContentEditable) {
    return true
  }

  const tagName = target.tagName.toLowerCase()
  return tagName === 'input' || tagName === 'textarea' || tagName === 'select'
}

export function downloadBlob(blob: Blob, fileName: string) {
  const objectUrl = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = objectUrl
  link.download = fileName
  link.rel = 'noopener'
  link.style.display = 'none'
  document.body.appendChild(link)

  try {
    link.click()
  } finally {
    document.body.removeChild(link)
    window.setTimeout(() => URL.revokeObjectURL(objectUrl), DOWNLOAD_REVOKE_DELAY_MS)
  }
}

export function delay(ms: number) {
  return new Promise<void>((resolve) => {
    window.setTimeout(resolve, ms)
  })
}

export async function runWithConcurrency<T, R>(
  items: T[],
  limit: number,
  worker: (item: T, index: number) => Promise<R>,
): Promise<PromiseSettledResult<R>[]> {
  if (items.length === 0) {
    return []
  }

  const results = new Array<PromiseSettledResult<R>>(items.length)
  const workerCount = Math.max(1, Math.min(limit, items.length))
  let nextIndex = 0

  async function runWorker() {
    while (nextIndex < items.length) {
      const currentIndex = nextIndex
      nextIndex += 1

      try {
        const value = await worker(items[currentIndex], currentIndex)
        results[currentIndex] = { status: 'fulfilled', value }
      } catch (reason) {
        results[currentIndex] = { status: 'rejected', reason }
      }
    }
  }

  await Promise.all(Array.from({ length: workerCount }, () => runWorker()))
  return results
}
