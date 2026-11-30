import {
  cloneElement,
  isValidElement,
  useId,
  type ReactElement,
  type ReactNode,
} from "react";
import {
  ArrowLeft,
  ArrowUpRight,
  ChevronRight,
  X,
  Loader2,
  Check,
  AlertCircle,
} from "lucide-react";
import * as Dialog from "@radix-ui/react-dialog";
export function Button({
  children,
  onClick,
  secondary = false,
  disabled = false,
  type = "button",
  className = "",
  ...rest
}: React.ButtonHTMLAttributes<HTMLButtonElement> & { secondary?: boolean }) {
  return (
    <button
      {...rest}
      type={type}
      onClick={onClick}
      disabled={disabled}
      className={`mv-btn ${secondary ? "secondary" : ""} ${className}`}
    >
      {children}
    </button>
  );
}
export function IconButton({
  label,
  children,
  ...rest
}: React.ButtonHTMLAttributes<HTMLButtonElement> & { label: string }) {
  return (
    <button
      {...rest}
      className={`mv-icon-button ${rest.className ?? ""}`}
      aria-label={label}
    >
      {children}
    </button>
  );
}
export function Heading({
  title,
  subtitle,
  back,
  action,
}: {
  title: string;
  subtitle?: string;
  back?: () => void;
  action?: ReactNode;
}) {
  return (
    <header className="mv-heading">
      {back && (
        <IconButton label="Indietro" onClick={back}>
          <ArrowLeft />
        </IconButton>
      )}
      <div>
        <h1>{title}</h1>
        {subtitle && <p>{subtitle}</p>}
      </div>
      {action}
    </header>
  );
}
export function Section({
  title,
  action,
  children,
}: {
  title: string;
  action?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section className="mv-section">
      <div className="mv-section-head">
        <h2>{title}</h2>
        {action}
      </div>
      {children}
    </section>
  );
}
export function Row({
  icon,
  title,
  detail,
  end,
  onClick,
  tone = "blue",
}: {
  icon?: ReactNode;
  title: string;
  detail?: string;
  end?: ReactNode;
  onClick?: () => void;
  tone?: string;
}) {
  const content = (
    <>
      {icon && <span className={`mv-glyph ${tone}`}>{icon}</span>}
      <span className="mv-row-text">
        <strong>{title}</strong>
        {detail && <small>{detail}</small>}
      </span>
      {end && <span className="mv-row-end">{end}</span>}
      {onClick && <ChevronRight className="mv-chevron" />}
    </>
  );
  return onClick ? (
    <button type="button" className="mv-row" onClick={onClick}>
      {content}
    </button>
  ) : (
    <div className="mv-row">{content}</div>
  );
}
export function Tag({
  children,
  tone = "blue",
}: {
  children: ReactNode;
  tone?: string;
}) {
  return <span className={`mv-tag ${tone}`}>{children}</span>;
}
export function Progress({
  value,
  label,
}: {
  value: number | null;
  label: string;
}) {
  return (
    <div className="mv-progress-wrap">
      <div className="mv-progress-label">
        <span>{label}</span>
        <b>{value == null ? "Da definire" : `${value}%`}</b>
      </div>
      <div
        className="mv-progress"
        role="progressbar"
        aria-label={label}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={value ?? undefined}
      >
        <i style={{ width: `${value ?? 0}%` }} />
      </div>
    </div>
  );
}
export function Empty({
  title,
  detail,
  action,
}: {
  title: string;
  detail?: string;
  action?: ReactNode;
}) {
  return (
    <div className="mv-empty">
      <Check size={24} />
      <strong>{title}</strong>
      {detail && <p>{detail}</p>}
      {action}
    </div>
  );
}
export function Notice({
  children,
  error = false,
}: {
  children: ReactNode;
  error?: boolean;
}) {
  return (
    <div
      className={`mv-notice ${error ? "error" : ""}`}
      role={error ? "alert" : undefined}
    >
      <AlertCircle size={18} />
      <div>{children}</div>
    </div>
  );
}
export function Sheet({
  open,
  title,
  subtitle,
  onClose,
  children,
}: {
  open: boolean;
  title: string;
  subtitle?: string;
  onClose: () => void;
  children: ReactNode;
}) {
  return (
    <Dialog.Root open={open} onOpenChange={(v) => !v && onClose()}>
      <Dialog.Portal>
        <Dialog.Overlay className="mv-overlay" />
        <Dialog.Content
          className="mv1 mv-sheet"
          aria-describedby={subtitle ? "mv-sheet-description" : undefined}
        >
          <div className="mv-sheet-handle" />
          <div className="mv-sheet-title">
            <div>
              <Dialog.Title>{title}</Dialog.Title>
              {subtitle && (
                <Dialog.Description id="mv-sheet-description">
                  {subtitle}
                </Dialog.Description>
              )}
            </div>
            <Dialog.Close className="mv-icon-button" aria-label="Chiudi">
              <X />
            </Dialog.Close>
          </div>
          {children}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
export function Field({
  label,
  hint,
  children,
}: {
  label: string;
  hint?: string;
  children: ReactNode;
}) {
  const id = useId();
  return (
    <div className="mv-field">
      <label htmlFor={id}>{label}</label>
      {isValidElement(children)
        ? cloneElement(children as ReactElement<Record<string, unknown>>, {
            id,
            "aria-describedby": hint ? id + "-hint" : undefined,
          })
        : children}
      {hint && <small id={id + "-hint"}>{hint}</small>}
    </div>
  );
}
export const Spinner = () => (
  <div className="mv-loading" role="status">
    <Loader2 className="mv-spin" />
    Caricamento…
  </div>
);
export const External = () => <ArrowUpRight size={16} />;
