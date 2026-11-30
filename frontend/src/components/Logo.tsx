import React from "react";

export function Logo() {
  return (
    <div className="flex items-center gap-3">
      <svg
        className="h-9 w-9 shrink-0"
        viewBox="0 0 36 36"
        fill="none"
        aria-hidden="true"
      >
        <rect
          x="3"
          y="5"
          width="24"
          height="24"
          rx="6"
          stroke="#1c2a3a"
          strokeWidth="2.5"
          fill="#ffffff"
        />
        <circle cx="9" cy="11" r="1.75" fill="#1c2a3a" />
        <path
          d="M9.5 19.5L13 23L20.5 14.5"
          stroke="#1d4ed8"
          strokeWidth="2.5"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <circle
          cx="27"
          cy="25"
          r="4.5"
          fill="#ffffff"
          stroke="#1c2a3a"
          strokeWidth="2.2"
        />
        <path
          d="M30.5 28.5L33.5 31.5"
          stroke="#1c2a3a"
          strokeWidth="2.4"
          strokeLinecap="round"
        />
      </svg>
      <div className="leading-tight">
        <span className="block text-lg font-bold tracking-tight text-brand-deep">
          LabelSaathi
        </span>
        <span className="block text-xs font-medium text-muted">लेबल साथी</span>
      </div>
    </div>
  );
}
