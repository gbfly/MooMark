import { describe, expect, it, vi } from 'vitest'

import {
  detectMimeTypeFromBytes,
  formatFileSize,
  normalizeImageFile,
  runWithConcurrency,
} from './files'
import { DecodedImageCache } from './imageCache'

describe('file helpers', () => {
  it('detects png and jpeg formats from magic bytes and rejects other payloads', () => {
    const pngBytes = new Uint8Array([
      0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d,
    ])
    const jpegBytes = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10])
    const gifBytes = new Uint8Array([0x47, 0x49, 0x46, 0x38, 0x39, 0x61])
    const shortBytes = new Uint8Array([0x89, 0x50])

    expect(detectMimeTypeFromBytes(pngBytes)).toBe('image/png')
    expect(detectMimeTypeFromBytes(jpegBytes)).toBe('image/jpeg')
    expect(detectMimeTypeFromBytes(gifBytes)).toBeNull()
    expect(detectMimeTypeFromBytes(shortBytes)).toBeNull()
  })

  it('normalizes missing or mismatched extensions to match detected mime type', () => {
    const matching = new File(['x'], 'photo.png', { type: 'image/png' })
    expect(normalizeImageFile(matching, 'image/png', 0)).toBe(matching)

    const mismatched = new File(['x'], 'photo.png', { type: 'image/png' })
    const fixed = normalizeImageFile(mismatched, 'image/jpeg', 0)
    expect(fixed.name).toBe('photo.jpg')
    expect(fixed.type).toBe('image/jpeg')

    const unnamed = new File(['x'], '', { type: 'image/png' })
    const named = normalizeImageFile(unnamed, 'image/png', 2, 'paste')
    expect(named.name.startsWith('paste-')).toBe(true)
    expect(named.name.endsWith('-3.png')).toBe(true)
  })

  it('formats byte sizes cleanly including edge values', () => {
    expect(formatFileSize(0)).toBe('0 B')
    expect(formatFileSize(-12)).toBe('0 B')
    expect(formatFileSize(512)).toBe('512 B')
    expect(formatFileSize(1536)).toBe('1.5 KB')
    expect(formatFileSize(2 * 1024 * 1024)).toBe('2.00 MB')
  })

  it('limits async worker concurrency while preserving result order', async () => {
    let active = 0
    let peak = 0

    const results = await runWithConcurrency([1, 2, 3, 4, 5], 2, async (item) => {
      active += 1
      peak = Math.max(peak, active)
      await new Promise((resolve) => setTimeout(resolve, 10))
      active -= 1
      if (item === 3) {
        throw new Error('boom')
      }
      return item * 10
    })

    expect(peak).toBeLessThanOrEqual(2)
    expect(results[0]).toEqual({ status: 'fulfilled', value: 10 })
    expect(results[2].status).toBe('rejected')
    expect(results[4]).toEqual({ status: 'fulfilled', value: 50 })
  })
})

describe('DecodedImageCache', () => {
  it('evicts the least recently used entry and closes released resources', () => {
    const cache = new DecodedImageCache(2)
    const makeEntry = () => ({
      source: {} as CanvasImageSource,
      width: 10,
      height: 10,
      close: vi.fn(),
    })

    const a = makeEntry()
    const b = makeEntry()
    const c = makeEntry()

    cache.set('a', a)
    cache.set('b', b)
    // Touch 'a' so 'b' becomes least recently used.
    expect(cache.get('a')).toBe(a)
    cache.set('c', c)

    expect(b.close).toHaveBeenCalledTimes(1)
    expect(a.close).not.toHaveBeenCalled()
    expect(cache.get('b')).toBeUndefined()

    cache.clear()
    expect(a.close).toHaveBeenCalledTimes(1)
    expect(c.close).toHaveBeenCalledTimes(1)
  })
})
