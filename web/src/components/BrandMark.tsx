import React, { useEffect, useState } from 'react';

interface Props {
  size?: 'sm' | 'lg';
  logoUrl?: string;
}

export const BrandMark: React.FC<Props> = ({ size = 'sm', logoUrl }) => {
  const [imgFailed, setImgFailed] = useState(false);

  useEffect(() => {
    setImgFailed(false);
  }, [logoUrl]);

  const dim = size === 'lg' ? 'h-14 w-14 rounded-2xl' : 'h-8 w-8 rounded-lg';
  const svgSize = size === 'lg' ? 30 : 18;

  if (logoUrl && !imgFailed) {
    return (
      <div
        className={`flex shrink-0 items-center justify-center overflow-hidden border ${dim}`}
        style={{
          backgroundColor: 'var(--bg-surface)',
          borderColor: 'var(--border)',
        }}
      >
        <img
          src={logoUrl}
          alt="Application logo"
          onError={() => setImgFailed(true)}
          className="h-full w-full object-contain p-1"
        />
      </div>
    );
  }

  return (
    <div
      className={`flex shrink-0 items-center justify-center ${dim}`}
      style={{ backgroundColor: 'var(--accent)' }}
      aria-hidden="true"
    >
      <svg
        width={svgSize}
        height={svgSize}
        viewBox="0 0 24 24"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
      >
        <circle cx="12" cy="12" r="9.25" stroke="#ffffff" strokeWidth="1.9" />
        <path d="M10 8.5L16 12L10 15.5V8.5Z" fill="#ffffff" />
      </svg>
    </div>
  );
};
