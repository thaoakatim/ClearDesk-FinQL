import { useRef, useState, type DragEvent } from 'react';
import { ImagePlus, Loader2 } from 'lucide-react';

interface ImageDropzoneProps {
  disabled: boolean;
  preparing: boolean;
  onFile: (file: File) => void;
}

/** Drag & drop + file picker (O8). Validation and downscaling happen in `prepareImageForUpload`. */
export function ImageDropzone({ disabled, preparing, onFile }: ImageDropzoneProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [dragging, setDragging] = useState(false);

  const handleDrop = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    setDragging(false);
    if (disabled) return;
    const file = event.dataTransfer.files.item(0);
    if (file) onFile(file);
  };

  return (
    <div
      onDragOver={(event) => {
        event.preventDefault();
        if (!disabled) setDragging(true);
      }}
      onDragLeave={() => setDragging(false)}
      onDrop={handleDrop}
      className={`transition-momo rounded-tile border-[1.5px] border-dashed p-4 text-center text-xs ${
        dragging
          ? 'border-momo-pink-plus2 bg-momo-pink-minus2'
          : 'border-momo-pink-minus1 bg-momo-pink-minus2/50'
      } ${disabled ? 'opacity-60' : ''}`}
    >
      <div className="flex flex-col items-center gap-1.5">
        {preparing ? (
          <Loader2 className="h-5 w-5 animate-spin text-momo-pink-plus2" />
        ) : (
          <ImagePlus className="h-5 w-5 text-momo-pink-plus2" />
        )}
        <div className="text-[13px] text-ink">
          {preparing ? 'Đang nén ảnh trên trình duyệt…' : 'Kéo thả ảnh vào đây hoặc'}{' '}
          {!preparing && (
            <button
              type="button"
              disabled={disabled}
              onClick={() => inputRef.current?.click()}
              className="rounded font-semibold text-momo-pink-plus2 underline-offset-2 hover:text-momo-pink-hover hover:underline disabled:cursor-not-allowed"
            >
              chọn ảnh từ máy
            </button>
          )}
        </div>
        <div className="type-caption text-ink-muted">
          PNG / JPEG / WEBP · tự thu nhỏ về JPEG cạnh dài ≤ 1600px, dưới 3MB trước khi gửi
        </div>
      </div>
      <input
        ref={inputRef}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={(event) => {
          const file = event.target.files?.item(0);
          // Reset so picking the same file again still fires onChange.
          event.target.value = '';
          if (file) onFile(file);
        }}
      />
    </div>
  );
}
