import { AppError } from './errors'

export interface DecodedImage {
  source: CanvasImageSource
  width: number
  height: number
  close: () => void
}

function loadHtmlImage(src: string) {
  return new Promise<HTMLImageElement>((resolve, reject) => {
    const image = new Image()
    image.onload = () => resolve(image)
    image.onerror = () =>
      reject(new AppError('imageDecodeFailed', 'Unable to decode image.'))
    image.src = src
  })
}

export async function decodeImageFile(file: File): Promise<DecodedImage> {
  if (typeof createImageBitmap === 'function') {
    try {
      const bitmap = await createImageBitmap(file, {
        imageOrientation: 'from-image',
      })
      if (bitmap.width <= 0 || bitmap.height <= 0) {
        bitmap.close()
        throw new AppError('invalidImageSize', 'Invalid image dimensions.')
      }
      return {
        source: bitmap,
        width: bitmap.width,
        height: bitmap.height,
        close: () => bitmap.close(),
      }
    } catch {
      // Fall back to HTMLImageElement if createImageBitmap fails on this browser.
    }
  }

  const objectUrl = URL.createObjectURL(file)
  try {
    const image = await loadHtmlImage(objectUrl)
    if (image.naturalWidth <= 0 || image.naturalHeight <= 0) {
      throw new AppError('invalidImageSize', 'Invalid image dimensions.')
    }
    return {
      source: image,
      width: image.naturalWidth,
      height: image.naturalHeight,
      close: () => {
        image.src = ''
      },
    }
  } finally {
    URL.revokeObjectURL(objectUrl)
  }
}

export class DecodedImageCache {
  private readonly maxEntries: number
  private readonly cache = new Map<string, DecodedImage>()

  constructor(maxEntries = 4) {
    this.maxEntries = Math.max(1, maxEntries)
  }

  get(key: string): DecodedImage | undefined {
    const entry = this.cache.get(key)
    if (!entry) {
      return undefined
    }

    // Refresh recency order.
    this.cache.delete(key)
    this.cache.set(key, entry)
    return entry
  }

  set(key: string, value: DecodedImage) {
    const existing = this.cache.get(key)
    if (existing && existing !== value) {
      existing.close()
      this.cache.delete(key)
    }

    this.cache.set(key, value)

    while (this.cache.size > this.maxEntries) {
      const oldestKey = this.cache.keys().next().value
      if (oldestKey === undefined) {
        break
      }
      const oldest = this.cache.get(oldestKey)
      this.cache.delete(oldestKey)
      oldest?.close()
    }
  }

  delete(key: string) {
    const existing = this.cache.get(key)
    if (!existing) {
      return
    }
    this.cache.delete(key)
    existing.close()
  }

  clear() {
    for (const entry of this.cache.values()) {
      entry.close()
    }
    this.cache.clear()
  }
}
