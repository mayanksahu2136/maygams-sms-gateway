import React from 'react';
import { formatStatusBadgeClass, normalizeDisplayStatus } from '../utils/format';

export const StatusBadge: React.FC<{ status: string; label?: string }> = ({ status, label }) => {
  const display = label ?? normalizeDisplayStatus(status);
  return <span className={formatStatusBadgeClass(status)}>{display}</span>;
};

export const MaygamLogoMark: React.FC<{ size?: number }> = ({ size = 20 }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
    <path
      d="M4 6.5A2.5 2.5 0 0 1 6.5 4h11A2.5 2.5 0 0 1 20 6.5v7A2.5 2.5 0 0 1 17.5 16H10l-4.5 3.5V16H6.5A2.5 2.5 0 0 1 4 13.5v-7Z"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinejoin="round"
    />
    <path
      d="M8.5 11.5 11 9l1.8 1.8L15.5 8"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
  </svg>
);
