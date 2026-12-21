import React from 'react';

export function VehicleSvgIcon({ type = 'Mini', active = false, className = 'w-9 h-9' }) {
  const stroke = '#000000';
  const fillBg = active ? '#C6E000' : '#F3F3F3';

  switch (type) {
    case 'Women-Only':
      return (
        <svg viewBox="0 0 42 40" fill="none" className={className}>
          <path
            d="M21 4L34 9.5V19C34 27.2 28.4 33.8 21 36.5C13.6 33.8 8 27.2 8 19V9.5L21 4Z"
            fill="#C6E000"
            stroke="#000000"
            strokeWidth="2.3"
            strokeLinejoin="round"
          />
          <path
            d="M15.5 20.5L19.2 24.2L27 16.2"
            stroke="#000000"
            strokeWidth="2.7"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      );
    case 'Bike':
      return (
        <svg viewBox="0 0 40 40" fill="none" className={className}>
          <circle cx="11" cy="27" r="5" fill={fillBg} stroke={stroke} strokeWidth="2.4" />
          <circle cx="29" cy="27" r="5" fill={fillBg} stroke={stroke} strokeWidth="2.4" />
          <path
            d="M11 27L17 17H24L29 27M17 17L14 13H11M24 17L26 12H30"
            stroke={stroke}
            strokeWidth="2.4"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <circle cx="20" cy="13.5" r="2.5" fill="#C6E000" stroke="#000" strokeWidth="1.2" />
        </svg>
      );
    case 'Auto':
      return (
        <svg viewBox="0 0 40 40" fill="none" className={className}>
          <path
            d="M9 26V17C9 13.7 11.7 11 15 11H24L31 19V26H9Z"
            fill="#C6E000"
            stroke={stroke}
            strokeWidth="2.3"
            strokeLinejoin="round"
          />
          <path d="M15 11V26M23 11V19H30" stroke={stroke} strokeWidth="2" />
          <circle cx="13" cy="28" r="3.6" fill="#FFFFFF" stroke={stroke} strokeWidth="2.3" />
          <circle cx="28" cy="28" r="3.6" fill="#FFFFFF" stroke={stroke} strokeWidth="2.3" />
        </svg>
      );
    case 'SUV':
      return (
        <svg viewBox="0 0 44 40" fill="none" className={className}>
          <path
            d="M5 26L7 17L12 11H31L37 17L39 26H5Z"
            fill={fillBg}
            stroke={stroke}
            strokeWidth="2.3"
            strokeLinejoin="round"
          />
          <path d="M13 12L11 18H34L30 12" stroke={stroke} strokeWidth="1.9" />
          <circle cx="13" cy="27.5" r="4" fill="#FFFFFF" stroke={stroke} strokeWidth="2.4" />
          <circle cx="31" cy="27.5" r="4" fill="#FFFFFF" stroke={stroke} strokeWidth="2.4" />
        </svg>
      );
    case 'Sedan':
      return (
        <svg viewBox="0 0 44 40" fill="none" className={className}>
          <path
            d="M5 25L8 18L14 13H29L35 18L39 25H5Z"
            fill={fillBg}
            stroke={stroke}
            strokeWidth="2.3"
            strokeLinejoin="round"
          />
          <path d="M15 13.5L12 18.5H32L28.5 13.5" stroke={stroke} strokeWidth="1.9" />
          <circle cx="13" cy="26.5" r="3.8" fill="#FFFFFF" stroke={stroke} strokeWidth="2.3" />
          <circle cx="31" cy="26.5" r="3.8" fill="#FFFFFF" stroke={stroke} strokeWidth="2.3" />
        </svg>
      );
    case 'Mini':
    default:
      return (
        <svg viewBox="0 0 40 40" fill="none" className={className}>
          <path
            d="M6 25L9 17.5L14 13H26L31 18L34 25H6Z"
            fill={fillBg}
            stroke={stroke}
            strokeWidth="2.3"
            strokeLinejoin="round"
          />
          <path d="M14.5 13.5L12 18.5H28.5L25.5 13.5" stroke={stroke} strokeWidth="1.9" />
          <circle cx="12.5" cy="26.5" r="3.6" fill="#FFFFFF" stroke={stroke} strokeWidth="2.3" />
          <circle cx="27.5" cy="26.5" r="3.6" fill="#FFFFFF" stroke={stroke} strokeWidth="2.3" />
        </svg>
      );
  }
}
