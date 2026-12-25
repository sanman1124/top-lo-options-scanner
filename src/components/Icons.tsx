import type { ReactNode, SVGProps } from 'react';

interface IconProps extends Omit<SVGProps<SVGSVGElement>, 'children'> {
  size?: number;
}

function Base({ size = 18, children, ...props }: IconProps & { children: ReactNode }) {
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
      aria-hidden="true"
      {...props}
    >
      {children}
    </svg>
  );
}

export const IconRefresh = (p: IconProps) => (
  <Base {...p}><path d="M20 11a8 8 0 0 0-14.7-3.6L4 9" /><path d="M4 4v5h5" /><path d="M4 13a8 8 0 0 0 14.7 3.6L20 15" /><path d="M20 20v-5h-5" /></Base>
);
export const IconSliders = (p: IconProps) => (
  <Base {...p}><path d="M4 6h10M18 6h2M4 12h2M10 12h10M4 18h7M15 18h5" /><circle cx="16" cy="6" r="2" /><circle cx="8" cy="12" r="2" /><circle cx="13" cy="18" r="2" /></Base>
);
export const IconArrowUpRight = (p: IconProps) => (
  <Base {...p}><path d="M7 17 17 7" /><path d="M8 7h9v9" /></Base>
);
export const IconArrowDownRight = (p: IconProps) => (
  <Base {...p}><path d="M7 7l10 10" /><path d="M17 8v9H8" /></Base>
);
export const IconArrowRight = (p: IconProps) => (
  <Base {...p}><path d="M5 12h14" /><path d="m13 6 6 6-6 6" /></Base>
);
export const IconMinus = (p: IconProps) => (
  <Base {...p}><path d="M5 12h14" /></Base>
);
export const IconX = (p: IconProps) => (
  <Base {...p}><path d="M6 6l12 12M18 6 6 18" /></Base>
);
export const IconInfo = (p: IconProps) => (
  <Base {...p}><circle cx="12" cy="12" r="9" /><path d="M12 11v5M12 8h.01" /></Base>
);
export const IconExternal = (p: IconProps) => (
  <Base {...p}><path d="M14 4h6v6" /><path d="M20 4 10 14" /><path d="M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5" /></Base>
);
export const IconSearch = (p: IconProps) => (
  <Base {...p}><circle cx="11" cy="11" r="6.5" /><path d="m16 16 4.5 4.5" /></Base>
);
export const IconFlame = (p: IconProps) => (
  <Base {...p}><path d="M12 3c1 4-4 5.5-4 10a4 4 0 0 0 8 0c0-2-1.2-3.2-2-4.2-.3 2-1.4 3-2.4 3.2C12.8 9.8 14 6.2 12 3Z" /><path d="M12 21a6 6 0 0 0 6-6" /></Base>
);
export const IconClock = (p: IconProps) => (
  <Base {...p}><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3.2 2" /></Base>
);
export const IconChevronLeft = (p: IconProps) => (
  <Base {...p}><path d="m14.5 6-6 6 6 6" /></Base>
);
export const IconChevronRight = (p: IconProps) => (
  <Base {...p}><path d="m9.5 6 6 6-6 6" /></Base>
);
export const IconChevronDown = (p: IconProps) => (
  <Base {...p}><path d="m6 9.5 6 6 6-6" /></Base>
);
export const IconBook = (p: IconProps) => (
  <Base {...p}><path d="M4 5.5A2.5 2.5 0 0 1 6.5 3H20v16H6.5A2.5 2.5 0 0 0 4 21.5Z" /><path d="M4 5.5v16" /><path d="M8 7h8M8 11h5" /></Base>
);
export const IconCheck = (p: IconProps) => (
  <Base {...p}><path d="m5 12.5 4.5 4.5L19 7.5" /></Base>
);
export const IconAlert = (p: IconProps) => (
  <Base {...p}><path d="M12 4 3 20h18Z" /><path d="M12 10v4M12 17h.01" /></Base>
);
export const IconShield = (p: IconProps) => (
  <Base {...p}><path d="M12 3 4.5 6v6c0 4.4 3.1 7.5 7.5 9 4.4-1.5 7.5-4.6 7.5-9V6Z" /><path d="m9 12 2.2 2.2L15.2 10" /></Base>
);
export const IconActivity = (p: IconProps) => (
  <Base {...p}><path d="M3 12h4l2.5-7 4.5 14 3-7h4" /></Base>
);
export const IconLayers = (p: IconProps) => (
  <Base {...p}><path d="m12 3 9 5-9 5-9-5Z" /><path d="m3 13 9 5 9-5" /></Base>
);
