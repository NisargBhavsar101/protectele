import { useId } from 'react';

// Protect Electricals symbol: a "PE" monogram — upright stem, open "e" ring —
// split by a lightning bolt whose middle forms the e's crossbar. Redrawn from
// the company's printed stationery in the website colours.
//
// tone="light" → for light backgrounds (navy letters, blue bolt)
// tone="dark"  → for dark backgrounds (white letters, light-blue bolt)
// badge        → inside a rounded navy square (app icon / favicon style)

const BOLT = 'M55 2 L25 34 H49 L34 62 L60 27 H36 Z';
const RING = 'M49.87 22.04 A15.5 15.5 0 1 0 49.87 41.96';

const TONES = {
  light: { letters: '#0b1f3a', bolt: '#2e7cf6' },
  dark: { letters: '#ffffff', bolt: '#59a6ff' },
} as const;

interface Props {
  tone?: keyof typeof TONES;
  badge?: boolean;
  className?: string;
  title?: string;
}

export function BrandMark({ tone = 'light', badge = false, className = 'h-9 w-9', title }: Props) {
  const mask = `pe-mask-${useId().replace(/:/g, '')}`;
  const colors = badge ? TONES.dark : TONES[tone];
  // The badge has its own padding so the bolt tips never touch the edge.
  const viewBox = badge ? '-10 -10 84 84' : '0 0 64 64';

  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox={viewBox}
      className={className}
      role={title ? 'img' : undefined}
      aria-label={title}
      aria-hidden={title ? undefined : true}
    >
      {badge && <rect x="-10" y="-10" width="84" height="84" rx="18" fill="#0b1f3a" />}
      <defs>
        <mask id={mask} maskUnits="userSpaceOnUse" x="-10" y="-10" width="84" height="84">
          <rect x="-10" y="-10" width="84" height="84" fill="#fff" />
          <path d={BOLT} fill="#000" stroke="#000" strokeWidth="2.6" strokeLinejoin="round" />
        </mask>
      </defs>
      <g mask={`url(#${mask})`}>
        <rect x="7" y="13" width="8" height="38" rx="2" fill={colors.letters} />
        <path d={RING} fill="none" stroke={colors.letters} strokeWidth="7" />
      </g>
      <path d={BOLT} fill={colors.bolt} stroke={colors.bolt} strokeWidth="0.6" strokeLinejoin="round" />
    </svg>
  );
}
