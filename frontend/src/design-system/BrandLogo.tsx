import React from 'react';

interface BrandLogoProps {
  size?: number;
  showWordmark?: boolean;
  className?: string;
}

export const BrandLogo: React.FC<BrandLogoProps> = ({
  size = 36,
  showWordmark = false,
  className = '',
}) => {
  return (
    <div className={`inline-flex items-center gap-2.5 select-none ${className}`}>
      <svg
        width={size}
        height={size}
        viewBox="0 0 512 512"
        fill="none"
        aria-hidden="true"
        className="shrink-0"
      >
        {/* Escudo geométrico deportivo Performance Dark */}
        <rect width="512" height="512" rx="124" fill="#111417" />
        <rect x="18" y="18" width="476" height="476" rx="108" stroke="#252B32" strokeWidth="10" />
        {/* Corte superior sutil de energía */}
        <path d="M92 128L124 96H388L420 128V154H92V128Z" fill="var(--tg-accent, #C4FF43)" fillOpacity="0.16" />
        {/* Monograma TRUE T cinético */}
        <path d="M98 148H414L394 214H294V396L218 368V214H118L98 148Z" fill="var(--tg-accent, #C4FF43)" />
        {/* Discos laterales integrados */}
        <rect
          x="98"
          y="238"
          width="48"
          height="136"
          rx="12"
          fill="#191D21"
          stroke="var(--tg-accent, #C4FF43)"
          strokeWidth="12"
        />
        <rect
          x="366"
          y="238"
          width="48"
          height="136"
          rx="12"
          fill="#191D21"
          stroke="var(--tg-accent, #C4FF43)"
          strokeWidth="12"
        />
      </svg>
      {showWordmark && (
        <div className="flex flex-col leading-none">
          <span className="font-display text-[20px] font-bold tracking-[0.06em] text-[var(--tg-text)]">
            TRUE <span className="text-[var(--tg-accent)]">GYM</span>
          </span>
          <span className="text-[9.5px] font-bold uppercase tracking-[0.22em] text-[var(--tg-text-secondary)] mt-0.5">
            Performance System
          </span>
        </div>
      )}
    </div>
  );
};
