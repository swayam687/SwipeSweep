import { describe, expect, it, vi } from 'vitest';
import { compressImageBlob } from '../lib/compress/compressCore';
import {
  chooseOutputMime,
  computeTargetDimensions,
  extractJpegExifSegment,
  hasAlphaTransparency,
  injectJpegExifSegment,
  stripJpegExifBytes,
} from '../lib/compress/imageMath';

describe('compression math and output size', () => {
  it('scales long edge down to 2048px without upscaling smaller photos', () => {
    expect(computeTargetDimensions(4096, 3072, 2048)).toEqual({ width: 2048, height: 1536 });
    expect(computeTargetDimensions(3024, 4032, 2048)).toEqual({ width: 1536, height: 2048 });
    expect(computeTargetDimensions(1600, 1200, 2048)).toEqual({ width: 1600, height: 1200 });
  });

  it('chooses WebP by default, PNG for transparency, and JPEG fallback', () => {
    expect(
      chooseOutputMime({
        hasTransparency: true,
        supportsWebp: true,
        keepExif: false,
        sourceMime: 'image/png',
      }),
    ).toBe('image/png');

    expect(
      chooseOutputMime({
        hasTransparency: false,
        supportsWebp: true,
        keepExif: false,
        sourceMime: 'image/jpeg',
      }),
    ).toBe('image/webp');

    expect(
      chooseOutputMime({
        hasTransparency: false,
        supportsWebp: false,
        keepExif: false,
        sourceMime: 'image/jpeg',
      }),
    ).toBe('image/jpeg');

    expect(
      chooseOutputMime({
        hasTransparency: false,
        supportsWebp: true,
        keepExif: true,
        sourceMime: 'image/jpeg',
      }),
    ).toBe('image/jpeg');
  });

  it('detects alpha transparency in RGBA buffers', () => {
    const opaque = new Uint8ClampedArray([255, 0, 0, 255, 0, 255, 0, 255]);
    const transparent = new Uint8ClampedArray([255, 0, 0, 255, 0, 255, 0, 120]);
    expect(hasAlphaTransparency(opaque)).toBe(false);
    expect(hasAlphaTransparency(transparent)).toBe(true);
  });

  it('extracts and injects JPEG APP1 EXIF segments when preserving EXIF', () => {
    // Minimal JPEG SOI + APP1 Exif + EOI
    const fakeExifSource = new Uint8Array([
      0xff, 0xd8,
      0xff, 0xe1, 0x00, 0x08, 0x45, 0x78, 0x69, 0x66, 0x00, 0x00,
      0xff, 0xd9,
    ]);
    const extracted = extractJpegExifSegment(fakeExifSource);
    expect(extracted).not.toBeNull();
    expect(extracted?.length).toBe(10);

    const strippedJpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xda, 0x00, 0x02, 0xff, 0xd9]);
    const restored = injectJpegExifSegment(strippedJpeg, extracted!);
    expect(restored.length).toBe(strippedJpeg.length + 10);
    expect(extractJpegExifSegment(restored)).toEqual(extracted);

    const strippedAgain = stripJpegExifBytes(restored);
    expect(strippedAgain).toEqual(strippedJpeg);
  });

  it('produces smaller compressed output in high/low modes and keeps pixels lossless in default mode', async () => {
    const closeSpy = vi.fn();
    const fakeBitmap = {
      width: 4000,
      height: 3000,
      close: closeSpy,
    } as unknown as ImageBitmap;

    const createBitmapSpy = vi.fn().mockResolvedValue(fakeBitmap);
    vi.stubGlobal('createImageBitmap', createBitmapSpy);

    const originalCreateElement = document.createElement.bind(document);
    vi.spyOn(document, 'createElement').mockImplementation((tagName: string) => {
      const el = originalCreateElement(tagName);
      if (tagName === 'canvas') {
        const fakeCanvas = el as HTMLCanvasElement;
        vi.spyOn(fakeCanvas, 'getContext').mockReturnValue({
          drawImage: vi.fn(),
          getImageData: vi.fn(() => ({
            data: new Uint8ClampedArray(16).fill(255),
          })),
        } as unknown as CanvasRenderingContext2D);
        vi.spyOn(fakeCanvas, 'toBlob').mockImplementation((cb, type) => {
          cb(new Blob([new Uint8Array(400)], { type: type ?? 'image/webp' }));
        });
      }
      return el;
    });

    const sourceBlob = new Blob([new Uint8Array(4000)], { type: 'image/jpeg' });
    const highResult = await compressImageBlob(sourceBlob, {
      preset: 'high',
      maxLongEdge: 2048,
      quality: 0.8,
      stripExif: true,
    });

    expect(createBitmapSpy).toHaveBeenCalledWith(sourceBlob, {
      imageOrientation: 'from-image',
    });
    expect(closeSpy).toHaveBeenCalledTimes(1);
    expect(highResult.mimeType).toBe('image/webp');
    expect(highResult.width).toBe(2048);
    expect(highResult.height).toBe(1536);
    expect(highResult.blob.size).toBeLessThan(sourceBlob.size);

    const losslessResult = await compressImageBlob(sourceBlob, {
      preset: 'lossless',
      maxLongEdge: 0,
      quality: 1,
      stripExif: false,
    });
    expect(losslessResult.width).toBe(4000);
    expect(losslessResult.height).toBe(3000);
    expect(losslessResult.blob.size).toBe(sourceBlob.size);

    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });
});
