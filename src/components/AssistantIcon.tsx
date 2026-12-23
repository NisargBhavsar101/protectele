import { useId } from 'react';

interface Props {
  className?: string;
}

/**
 * AI assistant mark: a friendly robot head with antenna, side "ears", eyes and
 * a smile. Drawn in currentColor; the face is cut out so the background shows
 * through, which keeps it crisp on any colour.
 */
export function AssistantIcon({ className = 'h-5 w-5' }: Props) {
  const mask = `robot-face-${useId().replace(/:/g, '')}`;
  return (
    <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" className={className}>
      <defs>
        <mask id={mask} maskUnits="userSpaceOnUse">
          <rect x="0" y="0" width="24" height="24" fill="white" />
          {/* Eyes */}
          <rect x="7.9" y="10" width="2.6" height="3.4" rx="1.3" fill="black" />
          <rect x="13.5" y="10" width="2.6" height="3.4" rx="1.3" fill="black" />
          {/* Smile */}
          <path d="M9.4 15.4c1.5 1.1 3.7 1.1 5.2 0" stroke="black" strokeWidth="1.3" strokeLinecap="round" fill="none" />
        </mask>
      </defs>
      {/* Antenna */}
      <circle cx="12" cy="2.6" r="1.6" />
      <rect x="11.25" y="3.6" width="1.5" height="3" rx=".75" />
      {/* Ears */}
      <rect x="1.6" y="10" width="2.4" height="5" rx="1.2" opacity=".85" />
      <rect x="20" y="10" width="2.4" height="5" rx="1.2" opacity=".85" />
      {/* Head with the face cut out */}
      <rect x="4.6" y="6.2" width="14.8" height="13.6" rx="4.2" mask={`url(#${mask})`} />
    </svg>
  );
}

/** The assistant's avatar: the robot on a blue gradient tile. */
export function AssistantAvatar({ size = 'md', className = '' }: { size?: 'sm' | 'md' | 'lg'; className?: string }) {
  const box = size === 'sm' ? 'h-7 w-7 rounded-lg' : size === 'lg' ? 'h-12 w-12 rounded-2xl' : 'h-10 w-10 rounded-xl';
  const icon = size === 'sm' ? 'h-4 w-4' : size === 'lg' ? 'h-7 w-7' : 'h-5 w-5';
  return (
    <span
      className={`relative inline-flex shrink-0 items-center justify-center bg-gradient-to-br from-accent-400 via-accent-500 to-accent-700 text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.35)] ${box} ${className}`}
    >
      <AssistantIcon className={icon} />
    </span>
  );
}
