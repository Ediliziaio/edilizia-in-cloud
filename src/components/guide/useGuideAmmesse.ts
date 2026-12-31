import { useContext, useEffect, useMemo, useState } from "react";
import { ContestoPagina } from "@/components/guide/Guide";
import { usePermissions } from "@/hooks/usePermissions";
import { useVociImpostazioni } from "@/hooks/useVociImpostazioni";
import { caricaArchivio, filtroPermessi, type Archivio } from "@/lib/guide/archivio";
import { macroAreas } from "@/lib/sidebarConfig";

const MENU = macroAreas.flatMap(a => a.items.map(i => i.url));

const NESSUNA: string[] = [];

/** Le guide ammesse. L'elenco cambia solo se cambiano gli indirizzi: permessi e voci arrivano come oggetti nuovi a ogni
 * disegno, e un elenco nuovo rifà l'indice di duemila guide, che ferma la pagina per circa un secondo. */
export function useElencoGuide(archivio: Archivio | null | undefined, vociMenu: string[] = NESSUNA) {
  const { isAdmin } = usePermissions();
  const { voci } = useVociImpostazioni();
  const menu = JSON.stringify(vociMenu);
  const impostazioni = JSON.stringify(voci.map(v => v.url));
  return useMemo(() => {
    const ammessa = filtroPermessi({ menu: MENU, ammesse: JSON.parse(menu) as string[], impostazioni: JSON.parse(impostazioni) as string[], isAdmin });
    return (archivio?.guide ?? []).filter(g => ammessa(g.percorso));
  }, [archivio, menu, impostazioni, isAdmin]);
}

/** L'archivio e le guide che questa persona può vedere. */
export function useGuideAmmesse() {
  const ctx = useContext(ContestoPagina);
  const [archivio, imposta] = useState<Archivio | null>();

  useEffect(() => {
    let vivo = true;
    caricaArchivio().then(a => vivo && imposta(a), () => vivo && imposta(null));
    return () => { vivo = false; };
  }, []);

  const guide = useElencoGuide(archivio, ctx?.vociMenu);

  return { ctx, archivio, guide };
}
