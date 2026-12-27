import type { ReactElement } from 'react';

const PATHS = {
  repo: 'M4 4.5A2.5 2.5 0 0 1 6.5 2H20v16H6.5a2.5 2.5 0 0 0 0 5H20M4 4.5v15M8 6h8',
  cloud: 'M7 18a5 5 0 1 1 .9-9.92A6 6 0 0 1 19.5 10 4 4 0 0 1 18 18H7Z',
  user: 'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8Zm-7 9a7 7 0 0 1 14 0',
  settings:
    'M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6Zm7.4-3a7.4 7.4 0 0 0-.1-1.2l2-1.6-2-3.4-2.4 1a7 7 0 0 0-2-1.2L14.5 2h-5l-.4 2.6a7 7 0 0 0-2 1.2l-2.4-1-2 3.4 2 1.6a7.4 7.4 0 0 0 0 2.4l-2 1.6 2 3.4 2.4-1a7 7 0 0 0 2 1.2l.4 2.6h5l.4-2.6a7 7 0 0 0 2-1.2l2.4 1 2-3.4-2-1.6c.1-.4.1-.8.1-1.2Z',
  plus: 'M12 5v14M5 12h14',
  download: 'M12 3v12m0 0-4-4m4 4 4-4M4 19h16',
  upload: 'M12 21V9m0 0-4 4m4-4 4 4M4 5h16',
  refresh: 'M20 11a8 8 0 1 0-2.3 5.7M20 4v7h-7',
  branch: 'M6 3v12m0 0a3 3 0 1 0 0 6 3 3 0 0 0 0-6Zm12-6a3 3 0 1 0 0-6 3 3 0 0 0 0 6Zm0 0a9 9 0 0 1-9 9',
  tag: 'M3 12V3h9l9 9-9 9-9-9Zm5-4.5h.01',
  archive: 'M3 4h18v5H3zM5 9v11h14V9M10 13h4',
  history: 'M3 12a9 9 0 1 0 3-6.7M3 4v5h5M12 7v5l3 2',
  changes: 'M12 3v18M3 12h18',
  globe: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18Zm-9-9h18M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18',
  key: 'M15 7a4 4 0 1 1-3.9 4.9L3 20v-3h3v-3h3l2.1-2.1A4 4 0 0 1 15 7Z',
  folder: 'M3 6a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6Z',
  trash: 'M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3',
  check: 'M5 12l5 5L20 7',
  shield: 'M12 3 4 6v6c0 5 3.5 8 8 9 4.5-1 8-4 8-9V6l-8-3Z',
  lock: 'M6 11h12v10H6zM8 11V7a4 4 0 1 1 8 0v4',
  link: 'M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1',
  back: 'M15 18 9 12l6-6',
  chevron: 'M9 6l6 6-6 6',
  server: 'M4 4h16v6H4zM4 14h16v6H4zM8 7h.01M8 17h.01',
  stash: 'M4 8h16v4H4zM6 12v8h12v-8M9 3h6l1 5H8z',
  copy: 'M9 9h10v10H9zM6 15H4V5a1 1 0 0 1 1-1h10v2',
  layers: 'M12 3 20 8 12 13 4 8 12 3ZM4 13l8 5 8-5M4 17l8 5 8-5',
  search: 'M11 19a8 8 0 1 0 0-16 8 8 0 0 0 0 16ZM21 21l-4.35-4.35',
  close: 'M18 6 6 18M6 6l12 12',
} as const;

export type IconName = keyof typeof PATHS;

export function Icon({ name, size = 18 }: { name: IconName; size?: number }): ReactElement {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.8}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
    >
      <path d={PATHS[name]} />
    </svg>
  );
}

export function Logo({ size = 34 }: { size?: number }): ReactElement {
  return (
    <svg width={size} height={size} viewBox="0 0 1024 1024" aria-label="Balzar">
      <defs>
        <clipPath id="balzar-logo-clip">
          <rect width="1024" height="1024" rx="190" />
        </clipPath>
      </defs>
      <g clipPath="url(#balzar-logo-clip)">
        <rect width="1024" height="1024" fill="#050F0A" />
        <circle cx="512" cy="512" r="380" fill="#181818" />
        <circle cx="512" cy="512" r="380" fill="none" stroke="#BA6571" strokeWidth={24} />
        <polygon
          points="462,930 562,930 536,360 512,330 488,360"
          fill="#F2F1EE"
          stroke="#050F0A"
          strokeWidth={12}
          strokeLinejoin="round"
        />
        <ellipse cx="512" cy="300" rx="58" ry="52" fill="#BA6571" />
        <circle cx="512" cy="230" r="42" fill="#BA6571" />
        <polygon points="476,216 480,166 506,200" fill="#BA6571" />
        <polygon points="548,216 544,166 518,200" fill="#BA6571" />
        <path d="M570,320 q70,-10 66,-70 q-4,-30 -26,-34" fill="none" stroke="#BA6571" strokeWidth={16} strokeLinecap="round" />
        <ellipse cx="496" cy="226" rx="7" ry="10" fill="#050F0A" />
        <ellipse cx="528" cy="226" rx="7" ry="10" fill="#050F0A" />
        <rect x="410" y="930" width="204" height="30" rx="8" fill="#386E8A" />
      </g>
    </svg>
  );
}
