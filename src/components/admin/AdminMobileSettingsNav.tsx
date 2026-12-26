/**
 * Navigazione delle Impostazioni superadmin da telefono, dove la barra laterale non c'è: una riga sola sotto la testata,
 * che scorre di lato con la voce aperta in arancio chiaro, come le schede dell'area azienda. Sta fuori dal contenuto che
 * scorre, quindi non copre niente. All'apertura la voce della pagina si porta in vista: sono undici, spesso è fuori schermo.
 */
import { useEffect, useRef } from "react";
import { useLocation, Link } from "react-router-dom";
import { ADMIN_SETTINGS_NAV, vociImpostazioni } from "@/config/adminSettingsNav";
import { useSuperAdminPermissions } from "@/hooks/useSuperAdminPermissions";
import { cn } from "@/lib/utils";

export function AdminMobileSettingsNav() {
  const { pathname } = useLocation();
  const { permissions } = useSuperAdminPermissions();
  const riga = useRef<HTMLDivElement>(null);

  const voci = vociImpostazioni(ADMIN_SETTINGS_NAV.flatMap((g) => g.items),
    ({ permission }) => !permission || permissions[permission as keyof typeof permissions] === true);
  const quante = voci.length;

  useEffect(() => {
    const barra = riga.current;
    const aperta = barra?.querySelector<HTMLElement>('[aria-current="page"]');
    if (barra && aperta) barra.scrollLeft = aperta.offsetLeft - (barra.clientWidth - aperta.offsetWidth) / 2;
  }, [pathname, quante]);

  return (
    <nav aria-label="Impostazioni" className="flex shrink-0 items-center border-b bg-background px-1.5 py-1">
      <div ref={riga} className="relative flex min-w-0 gap-0.5 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
        {voci.map(({ id, url, label, voce, pagine }) => {
          const aperta = pagine.some((p) => p.url === pathname);
          return (
            <Link
              key={id}
              to={url}
              aria-current={aperta ? "page" : undefined}
              className={cn(
                "inline-flex h-8 shrink-0 items-center whitespace-nowrap rounded-lg px-2.5 text-xs transition-colors",
                aperta
                  ? "bg-orange-50 font-semibold text-[color:var(--blu)] ring-1 ring-inset ring-orange-200 dark:bg-orange-500/15 dark:text-white dark:ring-orange-500/40"
                  : "font-medium text-muted-foreground active:text-foreground",
              )}
            >
              {voce ?? label}
            </Link>
          );
        })}
      </div>
    </nav>
  );
}
