declare module 'exifr/src/core.mjs' {
  export class Exifr {
    constructor(options?: Record<string, unknown>)
    read(input: unknown): Promise<void>
    parse(): Promise<Record<string, unknown> | undefined>
  }
}

declare module 'exifr/src/file-readers/BlobReader.mjs' {}
declare module 'exifr/src/file-parsers/jpeg.mjs' {}
declare module 'exifr/src/file-parsers/png.mjs' {}
declare module 'exifr/src/segment-parsers/tiff-exif.mjs' {}
declare module 'exifr/src/segment-parsers/xmp.mjs' {}
declare module 'exifr/src/segment-parsers/iptc.mjs' {}
declare module 'exifr/src/dicts/tiff-ifd0-keys.mjs' {}
declare module 'exifr/src/dicts/tiff-exif-keys.mjs' {}
declare module 'exifr/src/dicts/tiff-gps-keys.mjs' {}
declare module 'exifr/src/dicts/iptc-keys.mjs' {}
declare module 'exifr/src/dicts/tiff-ifd0-values.mjs' {}
declare module 'exifr/src/dicts/tiff-exif-values.mjs' {}
declare module 'exifr/src/dicts/tiff-revivers.mjs' {}
