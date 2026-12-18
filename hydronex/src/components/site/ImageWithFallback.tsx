import React, { useState } from 'react';
import { Droplets } from 'lucide-react';

interface ImageWithFallbackProps {
  src: string;
  alt: string;
  className?: string;
  fallbackTitle?: string;
}

export const ImageWithFallback: React.FC<ImageWithFallbackProps> = ({
  src,
  alt,
  className = '',
  fallbackTitle,
}) => {
  const [failed, setFailed] = useState(false);

  if (failed) {
    return (
      <div
        role="img"
        aria-label={alt}
        className={`flex flex-col items-center justify-center bg-gradient-to-br from-[#091426] via-[#0D1B2E] to-[#050816] border border-[#203C58] text-[#91A6C2] ${className}`}
      >
        <Droplets className="w-8 h-8 text-[#00E5FF]/60 mb-2" />
        <span className="text-xs font-medium text-[#F2F7FF] px-4 text-center">
          {fallbackTitle ?? alt}
        </span>
      </div>
    );
  }

  return (
    <img
      src={src}
      alt={alt}
      referrerPolicy="no-referrer"
      onError={() => setFailed(true)}
      className={className}
    />
  );
};
