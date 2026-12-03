import { useState } from 'react';
import { FileText } from 'lucide-react';

/** Small preview of a sample image; a missing file shows an icon instead of a broken image. */
export function SampleThumb({ src, alt, className = 'h-10 w-10' }: { src: string; alt: string; className?: string }) {
  const [failed, setFailed] = useState(false);
  if (failed) {
    return (
      <span className={`inline-flex shrink-0 items-center justify-center rounded-lg border border-line bg-subtle ${className}`}>
        <FileText className="h-4 w-4 text-ink-muted" />
      </span>
    );
  }
  return (
    <img
      src={src}
      alt={alt}
      onError={() => setFailed(true)}
      className={`shrink-0 rounded-lg border border-line bg-subtle object-cover ${className}`}
    />
  );
}
