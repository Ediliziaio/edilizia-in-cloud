/**
 * Il logo dell'azienda, leggibile dove sta (25/12/2026).
 *
 * - Un logo chiaro su pagina chiara, o scuro su fondo scuro, prende una targhetta dietro.
 * - `conSimbolo`: nella barra stretta un logo largo lascia il posto al simbolo (l'icona dell'azienda, se c'è,
 *   altrimenti le iniziali nel suo colore). Lo scambio lo fa il CSS (styles/menu-a-scomparsa.css).
 */
import { useEffect, useState } from "react";
import { cn } from "@/lib/utils";
import { formaGiaMisurata, inizialiAzienda, LARGO_DA, misuraLogo, type FormaLogo } from "@/lib/marchio/formaLogo";

export function useFormaLogo(url: string | null | undefined): FormaLogo | null {
  const [misurata, setMisurata] = useState<{ url: string; forma: FormaLogo | null } | null>(null);
  useEffect(() => {
    if (!url || formaGiaMisurata(url)) return;
    let vivo = true;
    void misuraLogo(url).then((forma) => { if (vivo) setMisurata({ url, forma }); });
    return () => { vivo = false; };
  }, [url]);
  return formaGiaMisurata(url) ?? (misurata?.url === url ? misurata.forma : null);
}

interface Props {
  url: string;
  nome: string;
  /** Il fondo su cui sta: «pagina» segue il tema chiaro o scuro, «scuro» è sempre scuro. */
  fondo?: "pagina" | "scuro";
  conSimbolo?: boolean;
  /** L'icona dell'azienda (favicon), usata come simbolo. */
  icona?: string | null;
  className?: string;
}

export function LogoAzienda({ url, nome, fondo = "pagina", conSimbolo, icona, className }: Props) {
  const forma = useFormaLogo(url);
  const chiaro = forma?.tono === "chiaro";
  const targhetta = fondo === "scuro"
    ? (chiaro ? "" : "rounded-md bg-white px-2 py-1")
    : chiaro ? "rounded-md bg-eic-navy px-1.5 py-1 dark:bg-transparent dark:px-0 dark:py-0" : "dark:rounded-md dark:bg-white dark:px-1.5 dark:py-1";
  const largo = !!conSimbolo && !!forma && forma.rapporto > LARGO_DA;
  const immagine = <img src={url} alt={nome} decoding="async" className={cn("object-contain", targhetta, conSimbolo && "menu-logo-azienda", className)} />;
  if (!largo) return immagine;
  return (
    <span className="logo-con-simbolo relative flex min-w-0 items-center">
      {immagine}
      <span className="logo-simbolo absolute left-0 top-1/2 grid h-8 w-8 -translate-y-1/2 place-items-center overflow-hidden rounded-lg" aria-hidden="true">
        {icona
          ? <img src={icona} alt="" className="h-full w-full object-contain dark:bg-white" />
          : <span className="grid h-full w-full place-items-center bg-primary text-xs font-bold text-primary-foreground">{inizialiAzienda(nome)}</span>}
      </span>
    </span>
  );
}
