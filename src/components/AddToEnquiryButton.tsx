import { Check, ListPlus } from 'lucide-react';
import { useEnquiry } from '@/context/EnquiryContext';
import type { EnquiryTarget } from '@/enquiries/items';
import { track } from '@/lib/analytics';

interface Props {
  target: EnquiryTarget;
  /** Shown for screen readers and as the tooltip, e.g. the product name. */
  name: string;
  /** Icon only (compact rows and cards). */
  compact?: boolean;
  /** Short visible label ("Add to list" / "Added"), sized by className. */
  short?: boolean;
  className?: string;
}

/** Adds to / removes from the visitor's enquiry list, so several items can be enquired about together. */
export function AddToEnquiryButton({ target, name, compact, short, className = '' }: Props) {
  const { isInList, toggleInList } = useEnquiry();
  const added = isInList(target);

  const onClick = () => {
    if (!added) track('enquiry_started', { source: 'add_to_list', product: name });
    toggleInList(target);
  };

  const label = added ? `Remove ${name} from enquiry list` : `Add ${name} to enquiry list`;

  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={added}
      aria-label={label}
      title={label}
      className={`inline-flex items-center justify-center gap-1.5 rounded-lg border font-semibold transition-all ${
        added
          ? 'border-green-300 bg-green-50 text-green-700 hover:bg-green-100'
          : 'border-navy-200 bg-white text-navy-700 hover:border-accent-300 hover:text-accent-600'
      } ${short ? '' : compact ? 'px-2 py-1.5 text-xs' : 'px-4 py-2.5 text-sm'} ${className}`}
    >
      {added ? <Check className={`shrink-0 ${compact ? 'h-3.5 w-3.5' : 'h-4 w-4'}`} /> : <ListPlus className={`shrink-0 ${compact ? 'h-3.5 w-3.5' : 'h-4 w-4'}`} />}
      {short ? (added ? 'Added' : 'Add to list') : !compact && (added ? 'In enquiry list' : 'Add to enquiry')}
    </button>
  );
}
