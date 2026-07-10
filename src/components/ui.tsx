import type { ButtonHTMLAttributes, ReactNode } from "react";
import { cn } from "@/lib/cn";

/* ---- Card ------------------------------------------------------------- */
export function Card({
  className,
  children,
}: {
  className?: string;
  children: ReactNode;
}) {
  return (
    <div className={cn("rounded-xl bg-surface shadow-card", className)}>
      {children}
    </div>
  );
}

/* ---- Button ----------------------------------------------------------- */
type Variant = "primary" | "secondary" | "ghost" | "danger" | "success";
type Size = "sm" | "md";

const VARIANTS: Record<Variant, string> = {
  primary: "bg-brand text-brand-fg hover:brightness-110 shadow-card",
  secondary: "bg-surface text-fg border border-hairline hover:bg-slate-50",
  ghost: "text-muted hover:bg-slate-100 hover:text-fg",
  danger: "bg-danger text-white hover:brightness-110 shadow-card",
  success: "bg-success text-white hover:brightness-110 shadow-card",
};
const SIZES: Record<Size, string> = {
  sm: "px-3 py-1.5 text-xs",
  md: "px-5 py-2.5 text-sm",
};

export function Button({
  variant = "primary",
  size = "md",
  className,
  children,
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: Variant; size?: Size }) {
  return (
    <button
      className={cn(
        // BCC buttons use a 4px radius.
        "inline-flex items-center justify-center gap-1.5 rounded font-semibold transition-all",
        "disabled:opacity-50",
        VARIANTS[variant],
        SIZES[size],
        className,
      )}
      {...props}
    >
      {children}
    </button>
  );
}

/* ---- Badge ------------------------------------------------------------ */
type Tone = "neutral" | "brand" | "success" | "warn" | "danger";
const TONES: Record<Tone, string> = {
  neutral: "bg-slate-100 text-slate-600",
  brand: "bg-brand-weak text-brand",
  success: "bg-success-weak text-success",
  warn: "bg-warn-weak text-warn",
  danger: "bg-danger-weak text-danger",
};

export function Badge({
  tone = "neutral",
  className,
  children,
}: {
  tone?: Tone;
  className?: string;
  children: ReactNode;
}) {
  return (
    <span
      className={cn(
        "inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-medium",
        TONES[tone],
        className,
      )}
    >
      {children}
    </span>
  );
}

/* ---- Stat ------------------------------------------------------------- */
export function Stat({
  label,
  value,
  hint,
  tone,
}: {
  label: string;
  value: ReactNode;
  hint?: ReactNode;
  tone?: "default" | "success" | "danger";
}) {
  const valueColor =
    tone === "success" ? "text-success" : tone === "danger" ? "text-danger" : "text-fg";
  return (
    <Card className="p-5">
      <p className="text-xs font-semibold uppercase tracking-widest text-muted">{label}</p>
      <p className={cn("mt-1.5 text-3xl font-bold tabular-nums tracking-tight", valueColor)}>
        {value}
      </p>
      {hint ? <p className="mt-1.5 text-xs text-muted">{hint}</p> : null}
    </Card>
  );
}

/* ---- Page header ------------------------------------------------------ */
export function PageHeader({
  title,
  description,
  actions,
}: {
  title: string;
  description?: string;
  actions?: ReactNode;
}) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-4">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-fg">{title}</h1>
        {description ? <p className="mt-1 text-sm text-muted">{description}</p> : null}
      </div>
      {actions ? <div className="flex items-center gap-2">{actions}</div> : null}
    </div>
  );
}

/* ---- Section label ---------------------------------------------------- */
export function SectionLabel({ children }: { children: ReactNode }) {
  return (
    <h2 className="text-sm font-semibold tracking-tight text-fg">{children}</h2>
  );
}

/* ---- Empty state ------------------------------------------------------ */
export function EmptyState({ children }: { children: ReactNode }) {
  return (
    <div className="rounded-lg bg-slate-50 px-4 py-8 text-center">
      <div
        aria-hidden
        className="mx-auto mb-2.5 grid h-9 w-9 place-items-center rounded-full bg-success-weak text-base text-success"
      >
        ✓
      </div>
      <p className="text-sm text-muted">{children}</p>
    </div>
  );
}

/* ---- Form control (shared className for inputs/selects/textareas) ------ */
export const control =
  "w-full rounded border border-hairline bg-surface px-3 py-2 text-sm text-fg " +
  "placeholder:text-muted/70 disabled:bg-slate-50";

/* ---- Labelled field --------------------------------------------------- */
export function Field({
  label,
  hint,
  children,
}: {
  label: string;
  hint?: string;
  children: ReactNode;
}) {
  return (
    <label className="block text-sm">
      <span className="font-medium">{label}</span>
      {hint ? <span className="ml-1 text-muted">· {hint}</span> : null}
      <div className="mt-1">{children}</div>
    </label>
  );
}

/* ---- Alert ------------------------------------------------------------ */
export function Alert({
  tone = "ok",
  className,
  children,
}: {
  tone?: "ok" | "error" | "warn";
  className?: string;
  children: ReactNode;
}) {
  const styles = {
    ok: "border border-success/20 bg-success-weak text-success",
    error: "border border-danger/20 bg-danger-weak text-danger",
    // Warning reads as intentional with a solid amber left-border accent.
    warn: "border-l-4 border-warn bg-warn-weak text-warn",
  }[tone];
  return (
    <div
      role={tone === "error" ? "alert" : undefined}
      className={cn("rounded-lg px-4 py-2.5 text-sm", styles, className)}
    >
      {children}
    </div>
  );
}
