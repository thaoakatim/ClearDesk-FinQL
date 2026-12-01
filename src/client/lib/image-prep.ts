/** Server limit (O2) is 3MB of decoded bytes; 3,000,000 stays under it whether "MB" means 10^6 or 2^20. */
export const MAX_UPLOAD_BYTES = 3_000_000;
/** Long edge after downscale (O8). */
export const MAX_LONG_EDGE_PX = 1600;
/** Refuse to decode absurdly large originals in the browser. */
const MAX_SOURCE_BYTES = 25 * 1024 * 1024;
const JPEG_QUALITIES = [0.85, 0.75, 0.65, 0.5] as const;
const MIN_LONG_EDGE_PX = 640;

export class ImagePrepError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ImagePrepError';
  }
}

export interface PreparedImage {
  /** Raw base64 without the `data:` prefix, as POST /vision expects. */
  base64: string;
  mimeType: 'image/jpeg';
  bytes: number;
  width: number;
  height: number;
  originalBytes: number;
  /** Object URL of the compressed JPEG; the caller revokes it. */
  previewUrl: string;
}

interface DecodedImage {
  source: CanvasImageSource;
  width: number;
  height: number;
  release: () => void;
}

async function decodeImage(file: File): Promise<DecodedImage> {
  if (typeof createImageBitmap === 'function') {
    try {
      const bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
      return { source: bitmap, width: bitmap.width, height: bitmap.height, release: () => bitmap.close() };
    } catch (err) {
      console.warn('[Image] createImageBitmap thất bại, thử lại bằng <img>:', err);
    }
  }
  const url = URL.createObjectURL(file);
  const img = new Image();
  img.src = url;
  try {
    await img.decode();
  } catch (err) {
    URL.revokeObjectURL(url);
    console.warn('[Image] Không giải mã được ảnh:', err);
    throw new ImagePrepError(
      `Trình duyệt không đọc được ảnh "${file.name}" (định dạng không hỗ trợ hoặc tệp hỏng). Hãy chọn ảnh PNG, JPEG hoặc WEBP.`,
    );
  }
  return { source: img, width: img.naturalWidth, height: img.naturalHeight, release: () => URL.revokeObjectURL(url) };
}

function canvasToJpeg(canvas: HTMLCanvasElement, quality: number): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => (blob ? resolve(blob) : reject(new ImagePrepError('Không nén được ảnh trên trình duyệt này.'))),
      'image/jpeg',
      quality,
    );
  });
}

function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = typeof reader.result === 'string' ? reader.result : '';
      const comma = result.indexOf(',');
      if (comma < 0) {
        reject(new ImagePrepError('Không mã hóa được ảnh.'));
        return;
      }
      resolve(result.slice(comma + 1));
    };
    reader.onerror = () => reject(new ImagePrepError('Không đọc được ảnh đã nén.'));
    reader.readAsDataURL(blob);
  });
}

/**
 * Downscales any browser-decodable image to a JPEG whose long edge is at most 1600px (quality 0.85),
 * lowering quality and then size until it fits under 3MB. Non-image files are refused in Vietnamese.
 */
export async function prepareImageForUpload(file: File): Promise<PreparedImage> {
  if (!file.type.startsWith('image/')) {
    throw new ImagePrepError(`Tệp "${file.name}" không phải ảnh. Chỉ nhận ảnh PNG, JPEG hoặc WEBP.`);
  }
  if (file.size > MAX_SOURCE_BYTES) {
    throw new ImagePrepError('Ảnh gốc lớn hơn 25MB. Hãy chụp lại hoặc chọn ảnh nhỏ hơn.');
  }

  const decoded = await decodeImage(file);
  try {
    if (decoded.width === 0 || decoded.height === 0) throw new ImagePrepError('Ảnh không có kích thước hợp lệ.');
    let longEdge = Math.min(MAX_LONG_EDGE_PX, Math.max(decoded.width, decoded.height));
    while (longEdge >= MIN_LONG_EDGE_PX) {
      const scale = longEdge / Math.max(decoded.width, decoded.height);
      const width = Math.max(1, Math.round(decoded.width * scale));
      const height = Math.max(1, Math.round(decoded.height * scale));
      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new ImagePrepError('Trình duyệt không hỗ trợ canvas để nén ảnh.');
      // JPEG has no alpha: paint transparent areas white instead of black.
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, width, height);
      ctx.drawImage(decoded.source, 0, 0, width, height);

      for (const quality of JPEG_QUALITIES) {
        const blob = await canvasToJpeg(canvas, quality);
        if (blob.size <= MAX_UPLOAD_BYTES) {
          return {
            base64: await blobToBase64(blob),
            mimeType: 'image/jpeg',
            bytes: blob.size,
            width,
            height,
            originalBytes: file.size,
            previewUrl: URL.createObjectURL(blob),
          };
        }
      }
      longEdge = Math.floor(longEdge * 0.8);
    }
    throw new ImagePrepError('Không nén được ảnh xuống dưới 3MB. Hãy chọn ảnh khác.');
  } finally {
    decoded.release();
  }
}
