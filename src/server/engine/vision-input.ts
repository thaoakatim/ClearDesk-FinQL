import { z } from 'zod';
import type { VisionImageMimeType, VisionTarget } from '@shared/types';
import { getVisionSample, type VisionSampleEntry } from '@server/ai/sample-registry';
import { VisionError } from './vision-errors';

/**
 * O2 input checks for POST /api/runs/:runId/vision. Pure: no DB, no disk, no AI. The image bytes are
 * only held in memory; nothing here logs or stores them.
 */

/** Decoded upload limit. The Lambda proxy caps the request at ~6MB once the image is base64 + JSON. */
export const MAX_VISION_IMAGE_BYTES = 3 * 1024 * 1024;

export const VISION_TARGETS = ['PB2_BILL', 'PB4_DEATH_CERT', 'PB4_NOTARIZED'] as const satisfies readonly VisionTarget[];

const ALLOWED_MIME_TYPES: readonly VisionImageMimeType[] = ['image/png', 'image/jpeg', 'image/webp'];

/**
 * Shape check only. `sampleId` and `mimeType` stay free strings here so an unknown sample or a
 * disallowed type gets its own error code instead of a generic ERR_VALIDATION.
 */
export const VisionAnalyzeRequestSchema = z.object({
  target: z.enum(VISION_TARGETS),
  sampleId: z.string().nullish(),
  imageBase64: z.string().nullish(),
  mimeType: z.string().nullish(),
});

export type VisionAnalyzeInput = z.infer<typeof VisionAnalyzeRequestSchema>;

export type VisionImageSource =
  | { kind: 'sample'; entry: VisionSampleEntry }
  | { kind: 'upload'; image: Buffer; mimeType: VisionImageMimeType };

const PNG_MAGIC = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

/** True when the first bytes are the signature of the declared type (a renamed text file is not a PNG). */
export function matchesImageMagic(image: Buffer, mimeType: VisionImageMimeType): boolean {
  switch (mimeType) {
    case 'image/png':
      return image.length >= PNG_MAGIC.length && image.subarray(0, PNG_MAGIC.length).equals(PNG_MAGIC);
    case 'image/jpeg':
      return image.length >= 3 && image[0] === 0xff && image[1] === 0xd8 && image[2] === 0xff;
    case 'image/webp':
      return image.length >= 12 && image.toString('latin1', 0, 4) === 'RIFF' && image.toString('latin1', 8, 12) === 'WEBP';
  }
}

function isAllowedMimeType(value: string): value is VisionImageMimeType {
  return (ALLOWED_MIME_TYPES as readonly string[]).includes(value);
}

const BASE64_BODY = /^[A-Za-z0-9+/]*={0,2}$/;

/**
 * Strict standard base64 (line breaks tolerated). Throws 413 before decoding anything larger than the
 * limit, and 400 for a `data:` URL or any non-base64 text.
 */
export function decodeImageBase64(raw: string): Buffer {
  const clean = raw.replace(/[\r\n\t ]/g, '');
  if (/^data:/i.test(clean)) {
    throw new VisionError(400, 'ERR_VISION_BAD_IMAGE', 'imageBase64 phải là base64 thuần, không kèm tiền tố "data:...;base64,".');
  }
  // Upper bound of the decoded size, checked before allocating the buffer.
  if (Math.floor((clean.length * 3) / 4) > MAX_VISION_IMAGE_BYTES + 2) {
    throw tooLarge();
  }
  if (clean.length === 0 || clean.length % 4 !== 0 || !BASE64_BODY.test(clean)) {
    throw new VisionError(400, 'ERR_VISION_BAD_IMAGE', 'imageBase64 không phải chuỗi base64 hợp lệ.');
  }
  const image = Buffer.from(clean, 'base64');
  if (image.length > MAX_VISION_IMAGE_BYTES) throw tooLarge();
  return image;
}

function tooLarge(): VisionError {
  return new VisionError(413, 'ERR_VISION_IMAGE_TOO_LARGE', 'Ảnh vượt quá 3MB. Vui lòng nén ảnh (JPEG, cạnh dài ≤ 1600px) rồi tải lại.', {
    maxBytes: MAX_VISION_IMAGE_BYTES,
  });
}

/**
 * Exactly one source: a registered sample (allowlist lookup, never a path from the request) or an
 * uploaded image whose bytes match its declared PNG/JPEG/WEBP type.
 */
export function resolveImageSource(input: VisionAnalyzeInput): VisionImageSource {
  const hasSample = input.sampleId !== undefined && input.sampleId !== null;
  const uploadParts =
    Number(input.imageBase64 !== undefined && input.imageBase64 !== null) +
    Number(input.mimeType !== undefined && input.mimeType !== null);
  const isSample = hasSample && uploadParts === 0;
  const isUpload = !hasSample && uploadParts === 2;

  if (!isSample && !isUpload) {
    throw new VisionError(
      400,
      'ERR_VISION_SOURCE',
      'Cần đúng 1 nguồn ảnh: sampleId (ảnh mẫu) hoặc imageBase64 + mimeType (ảnh tải lên).',
    );
  }

  if (isSample) {
    const entry = getVisionSample(input.sampleId ?? '');
    if (!entry) {
      throw new VisionError(400, 'ERR_VISION_UNKNOWN_SAMPLE', 'Ảnh mẫu không có trong danh sách cho phép.');
    }
    if (entry.target !== input.target) {
      throw new VisionError(400, 'ERR_VISION_SAMPLE_TARGET_MISMATCH', 'Ảnh mẫu này không thuộc loại chứng từ đã chọn.', {
        sampleId: entry.id,
        sampleTarget: entry.target,
        target: input.target,
      });
    }
    return { kind: 'sample', entry };
  }

  // MIME types are case-insensitive (RFC 2045).
  const mimeType = (input.mimeType ?? '').trim().toLowerCase();
  if (!isAllowedMimeType(mimeType)) {
    throw new VisionError(400, 'ERR_VISION_UNSUPPORTED_MIME', 'Chỉ nhận ảnh PNG, JPEG hoặc WEBP.', {
      allowed: [...ALLOWED_MIME_TYPES],
    });
  }
  const image = decodeImageBase64(input.imageBase64 ?? '');
  if (!matchesImageMagic(image, mimeType)) {
    throw new VisionError(400, 'ERR_VISION_BAD_IMAGE', `Nội dung tệp không phải ảnh ${mimeType} như đã khai báo.`);
  }
  return { kind: 'upload', image, mimeType };
}
