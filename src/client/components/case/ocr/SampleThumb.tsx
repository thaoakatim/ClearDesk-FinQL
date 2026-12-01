import { useState } from 'react';
import { FileText } from 'lucide-react';

/** Small preview of a sample image; a missing file shows an icon instead of a broken image. */
export function SampleThumb({ src, alt, className = 'h-7 w-7' }: { src: string; alt: string; className?: string }) {
  const [failed, setFailed] = useState(false);
  if (failed) {
    return (
      <span className={`inline-flex shrink-0 items-center justify-center rounded border border-slate-700 bg-slate-950 ${className}`}>
        <FileText className="h-3.5 w-3.5 text-slate-500" />
      </span>
    );
  }
  return (
    <img
      src={src}
      alt={alt}
      onError={() => setFailed(true)}
      className={`shrink-0 rounded border border-slate-700 bg-slate-950 object-cover ${className}`}
    />
  );
}
