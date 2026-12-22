// Hand-drawn icon set: square terminals, 1.75 stroke, matching the technical-poster language.
import type { JSX, SVGAttributes } from 'preact';
type P = SVGAttributes<SVGSVGElement>;
const S = (props: P & { children: JSX.Element | JSX.Element[] }) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="square" aria-hidden="true" {...props} />
);
export const IconArrow = (p: P) => <S {...p}><path d="M6 18 18 6M9 6h9v9" /></S>;
export const IconCorner = (p: P) => <svg viewBox="0 0 20 20" aria-hidden="true" {...p}><path d="M3 15V3h12" fill="none" stroke="currentColor" stroke-width="3" /><path d="m3 3 8 8" stroke="currentColor" stroke-width="3" /></svg>;
export const IconSearch = (p: P) => <S {...p}><circle cx="10.5" cy="10.5" r="6.5" /><path d="m15.5 15.5 5 5" /></S>;
export const IconSettings = (p: P) => <S {...p}><path d="M4 7h10M18 7h2M4 17h2M10 17h10" /><circle cx="16" cy="7" r="2" /><circle cx="8" cy="17" r="2" /></S>;
export const IconBell = (p: P) => <S {...p}><path d="M6 17V11a6 6 0 0 1 12 0v6l1.5 2h-15z" /><path d="M10 21h4" /></S>;
export const IconBack = (p: P) => <S {...p}><path d="M15 5 8 12l7 7" /></S>;
export const IconClose = (p: P) => <S {...p}><path d="m6 6 12 12M18 6 6 18" /></S>;
export const IconBookmark = (p: P & { filled?: boolean }) => <S {...p}><path d="M6 3h12v18l-6-4-6 4z" fill={p.filled ? 'currentColor' : 'none'} /></S>;
export const IconClock = (p: P) => <S {...p}><circle cx="12" cy="12" r="8" /><path d="M12 8v4l3 2" /></S>;
export const IconCopy = (p: P) => <S {...p}><rect x="8" y="8" width="12" height="12" /><path d="M16 4H4v12" /></S>;
export const IconExternal = (p: P) => <S {...p}><path d="M14 4h6v6M20 4l-9 9M18 14v6H4V6h6" /></S>;
export const IconRefresh = (p: P) => <S {...p}><path d="M20 12a8 8 0 1 1-2.3-5.6M20 4v5h-5" /></S>;
export const IconSend = (p: P) => <S {...p}><path d="M4 12h14M12 5l7 7-7 7" /></S>;
export const IconStop = (p: P) => <S {...p}><rect x="7" y="7" width="10" height="10" /></S>;

export const IconPause = (p: P) => <S {...p}><path d="M8 6v12M16 6v12" stroke-width="3" /></S>;
export const IconPlay = (p: P) => <S {...p}><path d="M8 5.5 18 12 8 18.5z" fill="currentColor" /></S>;

/** Assistant symbol: an eight-point relay burst. */
export const Burst = (p: P) => (
  <svg viewBox="0 0 32 32" aria-hidden="true" {...p}>
    <g stroke="currentColor" stroke-width="3.2" stroke-linecap="butt">
      <path d="M16 3v26M3 16h26M6.8 6.8l18.4 18.4M25.2 6.8 6.8 25.2" />
    </g>
    <circle cx="16" cy="16" r="4.2" fill="currentColor" />
  </svg>
);

/** Volume mark for spines: five dots forming an up-right arrow. */
export const DotMark = (p: P) => (
  <svg viewBox="0 0 26 26" aria-hidden="true" {...p}>
    {[[19, 7], [13, 7], [19, 13], [13, 13], [7, 19]].map(([x, y]) => <circle cx={x} cy={y} r="2.6" fill="currentColor" />)}
  </svg>
);
