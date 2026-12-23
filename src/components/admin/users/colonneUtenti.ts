import { useColonneScelte } from "@/components/admin/useColonneScelte";
import type { VistaUtenti } from "@/lib/admin/userDirectory";

export type ColonnaUtente = "email" | "telefono" | "azienda" | "ruolo" | "accesso" | "creato";

/** `larghezza` in px; chi non ce l'ha si divide lo spazio che resta insieme al nome. */
export const COLONNE_UTENTI: { key: ColonnaUtente; label: string; larghezza?: number }[] = [
  { key: "email", label: "Email" },
  { key: "telefono", label: "Telefono", larghezza: 136 },
  { key: "azienda", label: "Azienda" },
  { key: "ruolo", label: "Ruolo", larghezza: 144 },
  { key: "accesso", label: "Ultimo accesso", larghezza: 112 },
  { key: "creato", label: "Account creato il", larghezza: 104 },
];

const REGOLE = {
  chiave: "users_visible_cols",
  ordine: COLONNE_UTENTI.map((c) => c.key),
  // Quando lo spazio cala spariscono ruolo, azienda ed email, mai nome e stato.
  soglie: [["accesso", 0], ["ruolo", 1024], ["email", 1280], ["azienda", 1400], ["telefono", 1680], ["creato", 1800]] as [ColonnaUtente, number][],
};
export const useColonneUtenti = () => useColonneScelte<ColonnaUtente>(REGOLE);

export function larghezzaStato(vista: VistaUtenti): number {
  return vista === "da_controllare" ? 200 : vista === "mai_entrati" ? 160 : 176;
}

/** Sotto questa misura la tabella scorre di lato, invece di schiacciare i nomi. */
export function minimaUtenti(visibili: ColonnaUtente[], vista: VistaUtenti, conSelezione: boolean): number {
  const selezione = conSelezione ? 36 : 0, azioni = vista === "mai_entrati" ? 120 : 76, flessibile = 135;
  return COLONNE_UTENTI.filter((c) => visibili.includes(c.key))
    .reduce((somma, c) => somma + (c.larghezza ?? flessibile), selezione + flessibile + larghezzaStato(vista) + azioni);
}
