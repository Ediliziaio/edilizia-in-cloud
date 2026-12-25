/**
 * Le misure del menu laterale, uguali nell'area azienda e nell'area superadmin (24/12/2026). I colori e il segno
 * della voce aperta (fondo pesca, icona e barretta arancioni) stanno in `styles/cornice-azienda.css`.
 */
import type { CSSProperties } from "react";

/** Voci del menu laterale: righe da 32px, testo 13px, icone 16px (24/12/2026, dal mockup del titolare: prima
 *  28px e 11,5px, più fitte ma faticose da leggere). Passata al SidebarMenuButton, che la fonde con
 *  tailwind-merge sopra h-8/text-sm/size-4 di base: sul NavLink figlio non basterebbe,
 *  perché lo Slot concatena le classi e h-8 resterebbe. */
export const VOCE_MENU_COMPATTA = "h-8 text-[13px] [&>svg]:size-4";
export const VOCE_MENU = "menu-voce flex items-center gap-3 rounded-lg px-3 py-1.5 text-[13px]";
export const VOCE_MENU_ATTIVA = "menu-voce-attiva";
/** Conteggio accanto a una voce: pieno, tondo, uguale per tutte. */
export const VOCE_MENU_CONTEGGIO = "menu-conteggio h-5 min-w-5 justify-center rounded-full px-1.5 text-[11px] font-bold tabular-nums";
/** 240px: quanto serve ai nomi lunghi col testo a 13px (la misura di serie, 216px, è per il testo piccolo).
 *  64px da stretto: le icone, a 24px dal bordo, stanno in mezzo e non si spostano quando il menu si allarga. */
export const LARGHEZZA_MENU = { "--sidebar-width": "15rem", "--sidebar-width-icon": "4rem" } as CSSProperties;
