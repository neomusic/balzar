import { useEffect, useState } from 'react';
import type { ButtonHTMLAttributes, MouseEvent, ReactNode, SelectHTMLAttributes } from 'react';
import type { ProviderKind } from '../shared/model';
import { providerInfo } from '../shared/providers';
import { cx } from './cx';
import { Icon, type IconName } from './icons';

const BUTTON_VARIANTS = {
  default: 'border-line-strong bg-panel hover:enabled:border-[#484848] hover:enabled:bg-panel-hover',
  primary:
    'border-transparent bg-linear-to-br from-accent to-accent-strong font-medium text-white hover:enabled:from-[#cd7681] hover:enabled:to-[#b7616c]',
  danger: 'border-line-strong bg-panel text-danger hover:enabled:bg-panel-hover',
  ghost: 'border-transparent bg-transparent text-muted hover:enabled:bg-panel hover:enabled:text-fg',
} as const;

type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: keyof typeof BUTTON_VARIANTS;
  small?: boolean;
  icon?: IconName;
};

export function Button({ variant = 'default', small, icon, className, children, ...rest }: ButtonProps) {
  return (
    <button
      type="button"
      className={cx(
        'inline-flex cursor-pointer items-center gap-1.5 rounded-[7px] border whitespace-nowrap transition-colors disabled:cursor-default disabled:opacity-45',
        BUTTON_VARIANTS[variant],
        small ? 'h-6 text-xs' : 'h-[30px]',
        children ? (small ? 'px-2' : 'px-3') : cx('justify-center px-0', small ? 'w-6' : 'w-[30px]'),
        className,
      )}
      {...rest}
    >
      {icon && <Icon name={icon} size={small ? 14 : 16} />}
      {children}
    </button>
  );
}

export const inputClass =
  'w-full rounded-[7px] border border-line-strong bg-canvas px-2.5 py-[7px] outline-none select-text placeholder:text-faint focus:border-accent focus:ring-3 focus:ring-accent-soft';

export function Select({ className, children, ...rest }: SelectHTMLAttributes<HTMLSelectElement>) {
  return (
    <div className="relative w-full">
      <select className={cx(inputClass, 'appearance-none pr-8', className)} {...rest}>
        {children}
      </select>
      <span className="pointer-events-none absolute top-1/2 right-2.5 -translate-y-1/2 rotate-90 text-muted">
        <Icon name="chevron" size={14} />
      </span>
    </div>
  );
}

export function Field({ label, hint, children }: { label: string; hint?: ReactNode; children: ReactNode }) {
  return (
    <div className="mb-3.5 flex flex-col gap-1.5">
      <label className="text-xs font-medium text-muted">{label}</label>
      {children}
      {hint && <span className="text-[11.5px] text-faint">{hint}</span>}
    </div>
  );
}

export function Checkbox({
  checked,
  onChange,
  children,
  title,
}: {
  checked: boolean;
  onChange(value: boolean): void;
  children: ReactNode;
  title?: string;
}) {
  return (
    <label className="inline-flex cursor-pointer items-center gap-2 text-muted" title={title}>
      <input type="checkbox" className="accent-accent" checked={checked} onChange={(e) => onChange(e.target.checked)} />
      {children}
    </label>
  );
}

export function Segmented<T extends string>({
  value,
  options,
  onChange,
}: {
  value: T;
  options: readonly { value: T; label: string }[];
  onChange(value: T): void;
}) {
  return (
    <div className="inline-flex gap-0.5 rounded-lg border border-line bg-canvas p-[3px]">
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          className={cx(
            'cursor-pointer rounded-md px-3 py-[5px]',
            o.value === value ? 'bg-panel-hover text-fg' : 'text-muted hover:text-fg',
          )}
          onClick={() => onChange(o.value)}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

const BADGE_TONES = {
  neutral: 'border-line bg-panel-hover text-muted',
  accent: 'border-transparent bg-accent-soft text-[#e8b7bd]',
  success: 'border-transparent bg-success/15 text-success',
  warning: 'border-transparent bg-warning/15 text-warning',
  danger: 'border-transparent bg-danger/15 text-danger',
  head: 'border-transparent bg-accent-2/15 text-accent-2',
} as const;

export type BadgeTone = keyof typeof BADGE_TONES;

export function Badge({
  tone = 'neutral',
  icon,
  title,
  children,
}: {
  tone?: BadgeTone;
  icon?: IconName;
  title?: string;
  children: ReactNode;
}) {
  return (
    <span
      title={title}
      className={cx(
        'inline-flex h-5 shrink-0 items-center gap-1 rounded-full border px-[7px] text-[11px] font-medium whitespace-nowrap',
        BADGE_TONES[tone],
      )}
    >
      {icon && <Icon name={icon} size={11} />}
      {children}
    </span>
  );
}

export function StatusDot({ letter, className }: { letter: string; className: string }) {
  return (
    <span className={cx('grid size-[18px] shrink-0 place-items-center rounded-[5px] text-[10px] font-extrabold', className)}>{letter}</span>
  );
}

export function Card({ className, onClick, children }: { className?: string; onClick?(): void; children: ReactNode }) {
  return (
    <div
      onClick={onClick}
      className={cx(
        'rounded-xl border border-line bg-panel p-4',
        onClick && 'cursor-pointer transition-colors hover:border-[#484848]',
        className,
      )}
    >
      {children}
    </div>
  );
}

export function PageHeader({ title, subtitle, children }: { title: string; subtitle?: ReactNode; children?: ReactNode }) {
  return (
    <div className="mb-5.5 flex items-end justify-between gap-4">
      <div className="min-w-0">
        <h1 className="m-0 text-[22px] font-semibold tracking-tight">{title}</h1>
        {subtitle && <p className="mt-1 mb-0 truncate text-muted">{subtitle}</p>}
      </div>
      {children && <div className="flex items-center gap-2">{children}</div>}
    </div>
  );
}

export function Page({ narrow, children }: { narrow?: boolean; children: ReactNode }) {
  return (
    <div className="flex-1 overflow-auto px-9 pt-7 pb-10">
      <div className={narrow ? 'max-w-[880px]' : undefined}>{children}</div>
    </div>
  );
}

export function SectionTitle({ children, first, className }: { children: ReactNode; first?: boolean; className?: string }) {
  return (
    <div className={cx('mb-2.5 text-[11px] font-semibold tracking-[0.08em] text-faint uppercase', first ? 'mt-0' : 'mt-5.5', className)}>
      {children}
    </div>
  );
}

export function List({ className, children }: { className?: string; children: ReactNode }) {
  return <div className={cx('overflow-hidden rounded-[10px] border border-line', className)}>{children}</div>;
}

export function ListRow({ active, onClick, children }: { active?: boolean; onClick?(): void; children: ReactNode }) {
  return (
    <div
      onClick={onClick}
      className={cx(
        'flex items-center gap-3 border-b border-line px-3.5 py-[11px] last:border-b-0',
        active ? 'bg-accent-soft' : 'bg-panel',
        onClick && !active && 'cursor-pointer hover:bg-panel-hover',
        onClick && 'cursor-pointer',
      )}
    >
      {children}
    </div>
  );
}

export function Callout({ tone = 'neutral', icon, children }: { tone?: 'neutral' | 'ok' | 'warn'; icon?: IconName; children: ReactNode }) {
  return (
    <div
      className={cx(
        'flex items-center gap-2.5 rounded-[9px] border bg-panel px-3 py-2.5 text-muted',
        tone === 'ok' ? 'border-success/35' : tone === 'warn' ? 'border-warning/35' : 'border-line',
      )}
    >
      {icon && <Icon name={icon} size={16} />}
      {children}
    </div>
  );
}

export function Spinner() {
  return <span className="inline-block size-3.5 animate-spin rounded-full border-2 border-line-strong border-t-accent" />;
}

export function Modal({
  title,
  wide,
  children,
  footer,
  onClose,
}: {
  title: string;
  wide?: boolean;
  children: ReactNode;
  footer: ReactNode;
  onClose(): void;
}) {
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  return (
    <div
      className="fixed inset-0 z-50 grid place-items-center bg-[#05060a]/60 backdrop-blur-[3px]"
      onMouseDown={(e) => e.target === e.currentTarget && onClose()}
    >
      <div
        role="dialog"
        aria-label={title}
        className={cx(
          'flex max-h-[calc(100vh-64px)] flex-col rounded-[14px] border border-line-strong bg-raised shadow-[0_24px_60px_rgba(0,0,0,0.5)]',
          wide ? 'w-[min(860px,calc(100vw-48px))]' : 'w-[min(620px,calc(100vw-48px))]',
        )}
      >
        <h2 className="m-0 px-5 pt-[18px] text-[17px] font-semibold">{title}</h2>
        <div className="overflow-auto px-5 py-[18px]">{children}</div>
        <div className="flex items-center justify-end gap-2 border-t border-line px-5 py-3.5">{footer}</div>
      </div>
    </div>
  );
}

export function Empty({ icon, title, children }: { icon: IconName; title: string; children?: ReactNode }) {
  return (
    <div className="flex flex-col items-center justify-center gap-2.5 px-6 py-12 text-center text-muted">
      <Icon name={icon} size={34} />
      <h3 className="m-0 text-base font-semibold text-fg">{title}</h3>
      {children}
    </div>
  );
}

export function KeyValues({ rows }: { rows: [string, ReactNode][] }) {
  return (
    <dl className="m-0 grid grid-cols-[150px_1fr] items-baseline gap-x-3.5 gap-y-2">
      {rows.map(([key, value]) => (
        <div key={key} className="contents">
          <dt className="text-muted">{key}</dt>
          <dd className="m-0 font-mono text-xs break-all select-text">{value}</dd>
        </div>
      ))}
    </dl>
  );
}

const MARKS: Record<string, string> = { github: 'GH', gitlab: 'GL', bitbucket: 'BB', azure: 'AZ', gitea: 'GT', custom: 'G' };

export function ProviderMark({ kind }: { kind: ProviderKind }) {
  const info = providerInfo(kind);
  return (
    <span
      className="grid size-7 shrink-0 place-items-center rounded-[7px] text-xs font-extrabold text-canvas"
      style={{ background: info.accent }}
    >
      {MARKS[info.family]}
    </span>
  );
}

const AVATAR_COLORS = ['#bd6671', '#3c728c', '#3fb97f', '#e3a33b', '#ef5d6c', '#a78bfa', '#14b8a6'];

export function Avatar({ name }: { name: string }) {
  const hash = [...name].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7);
  const initials = name
    .split(/[\s._-]+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]!.toUpperCase())
    .join('');
  return (
    <span
      className="grid size-9 shrink-0 place-items-center rounded-[9px] font-bold text-white"
      style={{ background: AVATAR_COLORS[hash % AVATAR_COLORS.length] }}
    >
      {initials || '?'}
    </span>
  );
}

export const copyText = async (value: string): Promise<void> => {
  await navigator.clipboard.writeText(value);
};

export function CopyButton({ value, className }: { value: string; className?: string }) {
  const [copied, setCopied] = useState(false);

  async function handleClick(e: MouseEvent) {
    e.stopPropagation();
    try {
      await copyText(value);
    } catch {
      // Clipboard access denied or unavailable; nothing useful to recover into.
    }
    setCopied(true);
    setTimeout(() => setCopied(false), 1200);
  }

  return (
    <button
      type="button"
      onClick={handleClick}
      title="Copy"
      className={cx(
        'grid size-[22px] shrink-0 cursor-pointer place-items-center rounded-md text-faint transition-colors hover:bg-panel-hover hover:text-fg',
        copied && 'text-success',
        className,
      )}
    >
      <Icon name={copied ? 'check' : 'copy'} size={13} />
    </button>
  );
}

export function relativeTime(iso: string | undefined): string {
  if (!iso) return '';
  const units: [number, Intl.RelativeTimeFormatUnit][] = [
    [60, 'second'],
    [60, 'minute'],
    [24, 'hour'],
    [30, 'day'],
    [12, 'month'],
    [Number.POSITIVE_INFINITY, 'year'],
  ];
  let value = (Date.now() - new Date(iso).getTime()) / 1000;
  for (const [size, unit] of units) {
    if (Math.abs(value) < size) return new Intl.RelativeTimeFormat('en', { numeric: 'auto' }).format(-Math.round(value), unit);
    value /= size;
  }
  return '';
}
