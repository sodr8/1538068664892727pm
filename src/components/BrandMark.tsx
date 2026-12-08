import React from 'react';

interface BrandMarkProps {
  compact?: boolean;
}

export const BrandMark: React.FC<BrandMarkProps> = ({ compact = false }) => {
  return (
    <span className="inline-flex items-center gap-2.5 whitespace-nowrap shrink-0 select-none">
      <svg
        width="30"
        height="30"
        viewBox="0 0 28 28"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        aria-hidden="true"
        className="shrink-0"
      >
        <circle cx="14" cy="14" r="13.5" fill="var(--md-primary)" />
        <path
          d="M7.8 11.2C11.9 9.7 16.9 9.9 20.6 11.9"
          stroke="#FFFFFF"
          strokeWidth="2"
          strokeLinecap="round"
        />
        <path
          d="M9.1 14.8C12.4 13.6 16.4 13.8 19.3 15.4"
          stroke="#FFFFFF"
          strokeWidth="1.75"
          strokeLinecap="round"
        />
        <path
          d="M10.5 18.2C13 17.3 15.8 17.5 17.9 18.7"
          stroke="#FFFFFF"
          strokeWidth="1.5"
          strokeLinecap="round"
        />
      </svg>
      {!compact && (
        <span className="font-display text-[17px] font-bold tracking-tight text-[var(--md-on-surface)]">
          pizzaschleppa Music
        </span>
      )}
    </span>
  );
};
