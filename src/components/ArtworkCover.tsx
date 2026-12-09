import React, { useEffect, useState } from 'react';
import { Disc3 } from 'lucide-react';
import { resolveMediaUrl } from '../api/client';

interface ArtworkCoverProps {
  src?: string;
  alt: string;
  title?: string;
  accentHue?: string;
  className?: string;
  size?: 'xs' | 'sm' | 'md' | 'lg' | 'xl';
}

const SIZE_CLASSES: Record<NonNullable<ArtworkCoverProps['size']>, string> = {
  xs: 'w-10 h-10 rounded-[4px]',
  sm: 'w-12 h-12 rounded-[6px]',
  md: 'w-14 h-14 rounded-md',
  lg: 'w-full aspect-square rounded-md shadow-lg shadow-black/30',
  xl: 'w-full aspect-square rounded-lg shadow-2xl shadow-black/50',
};

export const ArtworkCover: React.FC<ArtworkCoverProps> = ({
  src,
  alt,
  title,
  accentHue = '#2563EB',
  className = '',
  size = 'md',
}) => {
  const resolvedSrc = resolveMediaUrl(src);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setFailed(false);
  }, [resolvedSrc]);

  const sizeClass = SIZE_CLASSES[size];

  if (!resolvedSrc || failed) {
    return (
      <div
        className={`relative overflow-hidden flex flex-col items-center justify-center bg-[var(--md-surface-container-high)] text-[var(--md-on-surface)] shrink-0 ${sizeClass} ${className}`}
        style={{
          backgroundImage: `radial-gradient(circle at 25% 20%, ${accentHue}40, transparent 70%)`,
        }}
        role="img"
        aria-label={alt}
      >
        <Disc3 className="w-1/3 h-1/3 opacity-75" />
        {title && size !== 'xs' && size !== 'sm' && size !== 'md' && (
          <span className="mt-2 px-3 text-center text-xs font-medium opacity-80 line-clamp-2">
            {title}
          </span>
        )}
      </div>
    );
  }

  const cropClass = resolvedSrc.includes('album_nachtschicht')
    ? 'scale-[1.18]'
    : resolvedSrc.includes('album_stadtregen')
      ? 'scale-[1.06]'
      : '';

  return (
    <div
      className={`relative overflow-hidden bg-[var(--md-surface-container-high)] shrink-0 ${sizeClass} ${className}`}
    >
      <img
        src={resolvedSrc}
        alt={alt}
        referrerPolicy="no-referrer"
        onError={() => setFailed(true)}
        className={`w-full h-full object-cover transition-transform duration-300 ${cropClass}`}
      />
    </div>
  );
};
