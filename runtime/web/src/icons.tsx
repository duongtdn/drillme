import type { CSSProperties, JSX } from 'preact';

type Props = { size?: number; label?: string; color?: string; style?: CSSProperties };

function Icon({
  size = 16,
  label,
  color = 'currentColor',
  style,
  width = 2,
  children,
}: Props & { width?: number; children: JSX.Element | JSX.Element[] }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke={color}
      stroke-width={width}
      stroke-linecap="round"
      stroke-linejoin="round"
      style={style}
      {...(label === undefined ? { 'aria-hidden': 'true' } : { role: 'img', 'aria-label': label })}
    >
      {children}
    </svg>
  );
}

export const Logo = (p: Props) => (
  <Icon {...p}>
    <circle cx="12" cy="12" r="9" />
    <path d="M12 7v10M8 13l4 4 4-4" />
  </Icon>
);

export const Chevron = (p: Props) => (
  <Icon {...p} width={2.5}>
    <path d="M9 6l6 6-6 6" />
  </Icon>
);

export const ChevronDown = (p: Props) => (
  <Icon {...p}>
    <path d="M6 9l6 6 6-6" />
  </Icon>
);

export const Search = (p: Props) => (
  <Icon {...p}>
    <circle cx="11" cy="11" r="7" />
    <path d="M20 20l-3.5-3.5" />
  </Icon>
);

export const Sun = (p: Props) => (
  <Icon {...p}>
    <circle cx="12" cy="12" r="4" />
    <path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" />
  </Icon>
);

export const Moon = (p: Props) => (
  <Icon {...p}>
    <path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z" />
  </Icon>
);

export const Bubble = (p: Props) => (
  <Icon {...p}>
    <path d="M21 12a8 8 0 0 1-11.6 7.1L4 20l1-4.6A8 8 0 1 1 21 12z" />
  </Icon>
);

export const Check = (p: Props) => (
  <Icon {...p} width={2.2}>
    <path d="M5 12.5l4.5 4.5L19 7.5" />
  </Icon>
);

export const Changed = (p: Props) => (
  <Icon {...p} width={2.2}>
    <path d="M20 11a8 8 0 0 0-14.3-4.9L4 8" />
    <path d="M4 3.5V8h4.5" />
    <path d="M4 13a8 8 0 0 0 14.3 4.9L20 16" />
    <path d="M20 20.5V16h-4.5" />
  </Icon>
);

export const Clock = (p: Props) => (
  <Icon {...p} width={2.2}>
    <circle cx="12" cy="12" r="8.5" />
    <path d="M12 7.5V12l3 2" />
  </Icon>
);

export const Here = ({ size = 16, label }: Props) => (
  <svg
    width={size}
    height={size}
    viewBox="0 0 24 24"
    {...(label === undefined ? { 'aria-hidden': 'true' } : { role: 'img', 'aria-label': label })}
  >
    <circle cx="12" cy="12" r="4.5" fill="currentColor" />
  </svg>
);

export const Arrow = (p: Props) => (
  <Icon {...p} width={2.2}>
    <path d="M5 12h14M13 6l6 6-6 6" />
  </Icon>
);

export const Warn = (p: Props) => (
  <Icon {...p}>
    <path d="M12 3l9 16H3z" />
    <path d="M12 10v4M12 17v.5" />
  </Icon>
);

export const Offline = (p: Props) => (
  <Icon {...p}>
    <path d="M2 12h4M18 12h4M8 12a4 4 0 0 1 8 0" />
    <path d="M4 4l16 16" />
  </Icon>
);

export const Info = (p: Props) => (
  <Icon {...p}>
    <circle cx="12" cy="12" r="9" />
    <path d="M12 8v5M12 16.5v.5" />
  </Icon>
);
