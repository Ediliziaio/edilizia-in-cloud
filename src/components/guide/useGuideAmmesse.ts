import { useContext, useEffect, useMemo, useState } from "react";
import { ContestoPagina } from "@/components/guide/Guide";
import { usePermissions } from "@/hooks/usePermissions";
import { useVociImpostazioni } from "@/hooks/useVociImpostazioni";
import { caricaArchivio, filtroPermessi, type Archivio } from "@/lib/guide/archivio";
import { macroAreas } from "@/lib/sidebarConfig";

const MENU = macroAreas.flatMap(a => a.items.map(i => i.url));

/** L'archivio e le guide che questa persona può vedere. */
export function useGuideAmmesse() {
  const ctx = useContext(ContestoPagina);
  const { isAdmin } = usePermissions();
  const { voci } = useVociImpostazioni();
  const [archivio, imposta] = useState<Archivio | null>();

  useEffect(() => {
    let vivo = true;
    caricaArchivio().then(a => vivo && imposta(a), () => vivo && imposta(null));
    return () => { vivo = false; };
  }, []);

  const vociMenu = ctx?.vociMenu;
  const guide = useMemo(() => {
    const ammessa = filtroPermessi({ menu: MENU, ammesse: vociMenu ?? [], impostazioni: voci.map(v => v.url), isAdmin });
    return (archivio?.guide ?? []).filter(g => ammessa(g.percorso));
  }, [archivio, vociMenu, voci, isAdmin]);

  return { ctx, archivio, guide };
}
