import React from 'react';

export const HydroNexLogoMark: React.FC<{ size?: number }> = ({ size = 28 }) => (
  <svg
    width={size}
    height={size}
    viewBox="0 0 32 32"
    fill="none"
    xmlns="http://www.w3.org/2000/svg"
    aria-hidden="true"
    className="shrink-0"
  >
    <defs>
      <linearGradient id="hx-brand-grad" x1="4" y1="4" x2="28" y2="28" gradientUnits="userSpaceOnUse">
        <stop stopColor="#00E5FF" />
        <stop offset="1" stopColor="#367BFF" />
      </linearGradient>
    </defs>
    <rect
      x="1.5"
      y="1.5"
      width="29"
      height="29"
      rx="7"
      fill="#091426"
      stroke="url(#hx-brand-grad)"
      strokeWidth="1.5"
    />
    <path
      d="M16 6.5C16 6.5 9.5 13.4 9.5 18.2C9.5 21.8 12.4 24.7 16 24.7C19.6 24.7 22.5 21.8 22.5 18.2C22.5 13.4 16 6.5 16 6.5Z"
      stroke="url(#hx-brand-grad)"
      strokeWidth="1.8"
      fill="rgba(0, 229, 255, 0.14)"
    />
    <path
      d="M12.2 18.6C13.5 17.5 14.8 19.6 16.2 18.6C17.5 17.6 18.6 19.2 19.8 18.4"
      stroke="#00F5C4"
      strokeWidth="1.6"
      strokeLinecap="round"
    />
    <circle cx="16" cy="14" r="1.4" fill="#00E5FF" />
  </svg>
);
