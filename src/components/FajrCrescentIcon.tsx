import React from 'react';

interface FajrCrescentIconProps {
  className?: string;
}

export const FajrCrescentIcon: React.FC<FajrCrescentIconProps> = ({ className = 'w-6 h-6' }) => {
  return (
    <svg
      viewBox="0 0 36 36"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      aria-hidden="true"
    >
      <defs>
        <linearGradient id="fajrGoldCrescent" x1="4" y1="4" x2="30" y2="32" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#FFE199" />
          <stop offset="55%" stopColor="#F5C249" />
          <stop offset="100%" stopColor="#D69516" />
        </linearGradient>
      </defs>
      <path
        d="M20.8 4.8C13.9 5.5 8.8 11.6 9.5 18.6C10.2 25.5 16.4 30.5 23.3 29.8C26.2 29.5 28.8 28.2 30.8 26.2C28.4 27 25.7 27.1 23.1 26.1C17.7 24.1 15 18.1 17 12.7C17.8 10.6 19.1 8.8 20.8 7.5V4.8Z"
        fill="url(#fajrGoldCrescent)"
      />
      <path
        d="M27.2 7.5L28 9.7L30.2 10.5L28 11.3L27.2 13.5L26.4 11.3L24.2 10.5L26.4 9.7L27.2 7.5Z"
        fill="#FFE199"
      />
    </svg>
  );
};
