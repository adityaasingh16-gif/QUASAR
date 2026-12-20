import { DirectoryCategory } from '../data/campusData';

/**
 * Custom architectural brand identity and wayfinding pictograms
 * designed with unified geometric line weight and midnight/orange/cyan visual language.
 */

export function VppcoeEmblem({ className = 'w-7 h-7' }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 40 40"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      aria-hidden="true"
    >
      {/* Outer architectural hexagon frame */}
      <path
        d="M20 3L35 11.5V28.5L20 37L5 28.5V11.5L20 3Z"
        stroke="#F97316"
        strokeWidth="2"
      />
      {/* 7-level floor strata lines inside emblem */}
      <path d="M12 15H28" stroke="#38BDF8" strokeWidth="1.6" strokeLinecap="round" />
      <path d="M10 20H30" stroke="#F8FAFC" strokeWidth="1.8" strokeLinecap="round" />
      <path d="M12 25H28" stroke="#F97316" strokeWidth="1.6" strokeLinecap="round" />
      {/* Vertical structural axis */}
      <path d="M20 8V32" stroke="#F8FAFC" strokeWidth="1.4" strokeOpacity="0.65" />
      <circle cx="20" cy="20" r="2.2" fill="#22D3EE" />
    </svg>
  );
}

export function CategoryPictogram({
  category,
  className = 'w-5 h-5',
  color = 'currentColor',
}: {
  category: DirectoryCategory;
  className?: string;
  color?: string;
}) {
  switch (category) {
    case 'Academic':
      return (
        <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
          <path d="M3 8L12 4L21 8L12 12L3 8Z" stroke={color} strokeWidth="1.7" strokeLinejoin="round" />
          <path d="M6 10.5V16.5C6 18 8.7 19.5 12 19.5C15.3 19.5 18 18 18 16.5V10.5" stroke={color} strokeWidth="1.7" strokeLinecap="round" />
        </svg>
      );
    case 'Laboratories':
      return (
        <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
          <path d="M9 3H15M10 3V9L5.5 17.5C4.8 18.8 5.7 20.5 7.2 20.5H16.8C18.3 20.5 19.2 18.8 18.5 17.5L14 9V3" stroke={color} strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" />
          <path d="M7.5 15H16.5" stroke={color} strokeWidth="1.5" strokeLinecap="round" />
        </svg>
      );
    case 'Administration':
      return (
        <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
          <rect x="4" y="4" width="16" height="16" rx="2" stroke={color} strokeWidth="1.7" />
          <path d="M8 9H16M8 13H16M8 17H12" stroke={color} strokeWidth="1.7" strokeLinecap="round" />
        </svg>
      );
    case 'Fine Arts':
      return (
        <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
          <circle cx="12" cy="12" r="8.5" stroke={color} strokeWidth="1.7" />
          <path d="M12 6.5V12L16 14.5" stroke={color} strokeWidth="1.7" strokeLinecap="round" />
          <circle cx="9" cy="15.5" r="1.2" fill={color} />
        </svg>
      );
    case 'Applied Arts':
      return (
        <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
          <path d="M4 19L10.5 5L17 19" stroke={color} strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" />
          <path d="M6.5 14.5H14.5" stroke={color} strokeWidth="1.7" strokeLinecap="round" />
          <rect x="16" y="5" width="4" height="4" stroke={color} strokeWidth="1.5" />
        </svg>
      );
    case 'Workshops':
      return (
        <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
          <path d="M14.7 6.3A4.5 4.5 0 0 0 8.2 12.2L4.2 16.2A1.8 1.8 0 0 0 6.8 18.8L10.8 14.8A4.5 4.5 0 0 0 17.7 9.3L14.9 12.1L11.9 9.1L14.7 6.3Z" stroke={color} strokeWidth="1.7" strokeLinejoin="round" />
        </svg>
      );
    case 'Student Facilities':
      return (
        <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
          <path d="M4 19V7C4 5.9 4.9 5 6 5H12V19H6C4.9 19 4 19.9 4 19ZM12 5H18C19.1 5 20 5.9 20 7V19C20 19.9 19.1 19 18 19H12V5Z" stroke={color} strokeWidth="1.7" strokeLinejoin="round" />
        </svg>
      );
    case 'Medical Facilities':
      return (
        <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
          <rect x="3.5" y="3.5" width="17" height="17" rx="3" stroke={color} strokeWidth="1.7" />
          <path d="M12 7.5V16.5M7.5 12H16.5" stroke={color} strokeWidth="2" strokeLinecap="round" />
        </svg>
      );
    case 'Events & Seminar Spaces':
    default:
      return (
        <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
          <path d="M4 18V7C4 5.9 4.9 5 6 5H18C19.1 5 20 5.9 20 7V18" stroke={color} strokeWidth="1.7" strokeLinecap="round" />
          <path d="M2 18H22" stroke={color} strokeWidth="1.7" strokeLinecap="round" />
          <path d="M9 11L12 9L15 11" stroke={color} strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      );
  }
}

export function WayfindingDirectionGlyph({
  action,
  className = 'w-5 h-5',
}: {
  action: 'depart' | 'corridor' | 'vertical-up' | 'vertical-down' | 'arrive';
  className?: string;
}) {
  if (action === 'vertical-up') {
    return (
      <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
        <path d="M12 19V5M12 5L6 11M12 5L18 11" stroke="#22D3EE" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    );
  }
  if (action === 'vertical-down') {
    return (
      <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
        <path d="M12 5V19M12 19L6 13M12 19L18 13" stroke="#22D3EE" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    );
  }
  if (action === 'arrive') {
    return (
      <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
        <circle cx="12" cy="12" r="7" stroke="#22D3EE" strokeWidth="2" />
        <circle cx="12" cy="12" r="2.5" fill="#22D3EE" />
      </svg>
    );
  }
  if (action === 'depart') {
    return (
      <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
        <circle cx="12" cy="12" r="6" stroke="#F97316" strokeWidth="2" />
        <circle cx="12" cy="12" r="2" fill="#F97316" />
      </svg>
    );
  }
  return (
    <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
      <path d="M5 12H19M19 12L13 6M19 12L13 18" stroke="#94A3B8" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}
