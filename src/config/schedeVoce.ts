/** Quali schede mostrare in alto nella pagina aperta: le pagine della sua voce del menu superadmin (`SchedeVoce`). */
import { madreDi, paginaDi, TUTTE_LE_VOCI, vociDelMenu } from "@/config/adminNav";
import { ADMIN_SETTINGS_NAV, vociImpostazioni } from "@/config/adminSettingsNav";
import type { useSuperAdminPermissions } from "@/hooks/useSuperAdminPermissions";

type Permessi = ReturnType<typeof useSuperAdminPermissions>["permissions"];
interface Schede { voce: string; aperta: string; pagine: { url: string; nome: string }[] }

export function schedeDellaVoce(pathname: string, search: string, permessi: Permessi): Schede | null {
  const via = pathname.replace(/\/+$/, "");
  const pagina = paginaDi(via, search);
  if (pagina) {
    const madre = madreDi(pagina);
    if (via !== pagina.url.split("?")[0] || pagina.schedeSue) return null;
    const voce = vociDelMenu(TUTTE_LE_VOCI, permessi).find((v) => v.title === madre.title);
    if (!voce || voce.pagine.length < 2) return null;
    return { voce: madre.title, aperta: pagina.url, pagine: voce.pagine.map((p) => ({ url: p.url, nome: p.scheda ?? p.title })) };
  }
  const voce = vociImpostazioni(ADMIN_SETTINGS_NAV.flatMap((g) => g.items), ({ permission }) => !permission || permessi[permission] === true)
    .find((v) => v.pagine.some((p) => p.url === via));
  if (!voce || voce.pagine.length < 2) return null;
  return { voce: voce.voce ?? voce.label, aperta: via, pagine: voce.pagine.map((p) => ({ url: p.url, nome: p.scheda ?? p.label })) };
}
