import { useState } from 'react';
import { Package } from 'lucide-react';

interface ProductVisualProps {
  src: string | null;
  alt: string;
  category: string;
  className?: string;
}

export function ProductVisual({ src, alt, category, className = 'w-16 h-12' }: ProductVisualProps) {
  const [failed, setFailed] = useState(false);

  if (!src || failed) {
    return (
      <div
        className={`flex flex-col items-center justify-center rounded-md border border-[#E2E6EC] bg-[#F1F4F7] text-[#64748B] shrink-0 ${className}`}
        aria-label={alt}
      >
        <Package className="w-4 h-4 stroke-[1.75]" />
        <span className="sr-only">{category}</span>
      </div>
    );
  }

  return (
    <img
      src={src}
      alt={alt}
      referrerPolicy="no-referrer"
      onError={() => setFailed(true)}
      className={`rounded-md border border-[#E2E6EC] object-cover bg-[#F1F4F7] shrink-0 ${className}`}
    />
  );
}
