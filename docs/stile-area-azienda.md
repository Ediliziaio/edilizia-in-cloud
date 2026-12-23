# Stile dell'area azienda (dal 22/12/2026)

Riferimento visivo: Centralino e Agenti AI. La base sta in `src/styles/area-azienda.css` (classe `eic-azienda`
sul body, messa da CompanyLayout) e vale da sola per colori, schede, pulsanti e riquadri.

**Colori.** Solo blu e arancione del marchio, che cambiano con la personalizzazione dell'azienda.
Mai colori fissi (#…) per blu e arancione: si usano le classi Tailwind (`blue-*`, `sky-*`, `orange-*`,
già legate al marchio), `text-[color:var(--blu)]`, `text-primary`, nei grafici `hsl(var(--chart-1))`.
Verde = riuscito/attivo, rosso = errore/scaduto, giallo = avviso. Uno zero o un numero normale non è
verde né rosso. Un colore scelto dall'utente o di categoria usa la famiglia fissa `tinta-*`.

**Pulsanti.** Un solo pulsante arancione pieno per blocco: l'azione principale (`<Button>` o `variant="brand"`).
Gli altri `outline`/`ghost`. Azioni ripetute su ogni riga: `outline`. Filtro o vista scelta: `variant="scelta"`
(arancione chiaro), o per i <button> semplici `border-orange-200 bg-orange-50 text-orange-700`; mai nero o blu pieno.

**Schede di pagina.** `<TabsList>` senza classi di aspetto proprie: niente `bg-*`, `border-b`, `rounded-*`,
`data-[state=active]:*`. Le barre fatte a mano (link o bottoni) hanno lo stesso aspetto: contenitore bianco
bordato `rounded-xl p-1`, voce attiva arancione chiaro con testo blu.

**Numeri.** `ContenutoNumero` (`components/ui/riquadro-numero.tsx`) dentro un contenitore `eic-numero`
(`data-colore="arancio"` solo per ciò che chiede attenzione). Niente bordi colorati a sinistra, sfumature, ombre.
Riepiloghi: contenitore `eic-riepilogo` (chiaro) al posto dei blocchi blu scuro con scritte bianche; dentro,
testi `text-foreground` / `text-muted-foreground`, cifre `text-[color:var(--blu)]`, riquadri interni
`border bg-slate-50/70 dark:bg-white/5`.

**Pannelli.** Bianchi, bordo sottile, `rounded-xl`, niente ombre e niente riquadri dentro riquadri inutili.
**Telefono.** Denso, pochi pulsanti, niente esporta/importa. Si controlla anche a 390px e nel tema scuro.
**Tema scuro.** `src/styles/area-azienda-scuro.css` dà da solo il tono scuro alle classi scritte per il chiaro
(`bg-white`, `bg-slate-50`, `text-amber-900`, `hover:bg-orange-50`…): `dark:` serve solo per eccezioni e colori `#…`.
Ciò che deve restare un foglio bianco (anteprime di documenti, email, PDF) prende la classe `foglio-bianco`.
Mai `light-dark()`: l'app usa la classe `.dark`, quella funzione non la vede.
