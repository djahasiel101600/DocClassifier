import { useState } from 'react';
import { BookOpen } from 'lucide-react';

interface CoverThumbnailProps {
  src: string | null | undefined;
  alt: string;
  className?: string;
}

export function CoverThumbnail({ src, alt, className = 'w-9 h-11' }: CoverThumbnailProps) {
  const [errored, setErrored] = useState(false);

  if (!src || errored) {
    return (
      <div
        className={`${className} rounded border border-slate-200 bg-slate-100 flex items-center justify-center shrink-0 text-slate-400`}
        title={alt}
      >
        <BookOpen className="w-4 h-4" />
      </div>
    );
  }

  return (
    <img
      src={src}
      alt={alt}
      referrerPolicy="no-referrer"
      onError={() => setErrored(true)}
      className={`${className} rounded border border-slate-200 object-cover bg-white shrink-0`}
    />
  );
}
