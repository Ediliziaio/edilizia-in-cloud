import { GoogleCalendarLogo } from "./brand-logos";
import type { ProviderCalendario } from "@/hooks/useCalendariEsterni";

export function CalendarBrand(
  { provider, className = "size-6" }: {
    provider: ProviderCalendario;
    className?: string;
  },
) {
  return (
    <span
      aria-hidden="true"
      data-calendar-brand={provider}
      className={`inline-flex shrink-0 items-center justify-center ${className}`}
    >
      {provider === "google"
        ? <GoogleCalendarLogo className="size-full scale-[1.35]" />
        : provider === "outlook"
        ? (
          <svg viewBox="0 0 32 32" className="size-full">
            <rect x="8" y="2" width="21" height="27" rx="3" fill="#0364b8" />
            <path fill="#28a8ea" d="M9 8h19v12H9z" />
            <path fill="#8bd8ff" d="M16 8h6v6h-6zM22 14h6v6h-6z" />
            <path d="M7 14l12 8 12-8v13q0 2-2 2H9q-2 0-2-2z" fill="#0078d4" />
            <path d="M7 14l23 15H9q-2 0-2-2z" fill="#1490df" />
            <rect x="1" y="8" width="16" height="17" rx="2" fill="#084b99" />
            <ellipse
              cx="9"
              cy="16.5"
              rx="4"
              ry="5"
              stroke="white"
              strokeWidth="2.1"
              fill="none"
            />
          </svg>
        )
        : (
          <svg viewBox="0 0 32 32" className="size-full">
            <rect
              x="1"
              y="1"
              width="30"
              height="30"
              rx="7"
              fill="white"
              stroke="#d4d4d8"
            />
            <path fill="#f3413c" d="M1 10V8a7 7 0 017-7h16a7 7 0 017 7v2z" />
            <text
              x="16"
              y="26"
              textAnchor="middle"
              fill="#18181b"
              fontFamily="Arial,sans-serif"
              fontSize="18"
            >
              17
            </text>
          </svg>
        )}
    </span>
  );
}
