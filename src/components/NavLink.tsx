import { NavLink as RouterNavLink, NavLinkProps } from "react-router-dom";
import { forwardRef, useEffect, useRef } from "react";
import { cn } from "@/lib/utils";
import { preloadRoute } from "@/lib/routePreload";

interface NavLinkCompatProps extends Omit<NavLinkProps, "className"> {
  className?: string;
  activeClassName?: string;
  pendingClassName?: string;
}

// Estrae un pathname dalla prop `to` (stringa o oggetto To) per il prefetch.
function hrefOf(to: NavLinkProps["to"]): string | null {
  if (typeof to === "string") return to;
  return to?.pathname ?? null;
}

const NavLink = forwardRef<HTMLAnchorElement, NavLinkCompatProps>(
  ({ className, activeClassName, pendingClassName, to, onMouseEnter, onMouseLeave, onFocus, onPointerDown, ...props }, ref) => {
    // Prefetch best-effort del chunk della rotta al hover/focus (vedi routePreload).
    const href = hrefOf(to);
    const timer = useRef<number | undefined>(undefined);
    const cancel = () => clearTimeout(timer.current);
    useEffect(() => cancel, [href]);
    const warm = () => {
      cancel();
      preloadRoute(href);
    };
    return (
      <RouterNavLink
        ref={ref}
        to={to}
        className={({ isActive, isPending }) =>
          cn(className, isActive && activeClassName, isPending && pendingClassName)
        }
        onMouseEnter={(e) => {
          // Attraversare il menu non deve scaricare ogni pagina sfiorata.
          cancel();
          timer.current = window.setTimeout(warm, 120);
          onMouseEnter?.(e);
        }}
        onMouseLeave={(e) => { cancel(); onMouseLeave?.(e); }}
        onPointerDown={(e) => { if (e.button === 0) warm(); onPointerDown?.(e); }}
        onFocus={(e) => { warm(); onFocus?.(e); }}
        {...props}
      />
    );
  },
);

NavLink.displayName = "NavLink";

export { NavLink };
