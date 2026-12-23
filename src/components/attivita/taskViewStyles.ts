import "./task-select.css";

// Una scelta a tendina: la forma e la freccia sono le stesse in tutte le pagine delle Attività.
export const tendina = "task-select focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-60";

// Stessi spazi e indicatore attivo nelle viste personali e di Gestione Team.
export const taskViewButton =
  "tap-compact inline-flex shrink-0 items-center gap-2 border-b-2 border-transparent px-3 py-2.5 text-sm font-medium text-muted-foreground hover:bg-muted aria-pressed:border-primary aria-pressed:text-primary";

// Campi e tendine nelle barre in alto: alti quanto i pulsanti accanto, da telefono un po' di più e sempre a 14px.
export const campoBarra = "h-9 min-w-0 rounded-md border bg-background text-sm sm:h-8 md:text-xs";

// Scelta fra due o tre voci dentro una cornice (periodo del Report, «Mie / Tutto il team»): con la cornice è alta quanto i campi.
export const segmento =
  "tap-compact h-[30px] !min-h-0 shrink-0 rounded-md border border-transparent px-2.5 text-[13px] sm:h-[26px] md:text-xs font-medium text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring aria-pressed:border-orange-200 aria-pressed:bg-orange-50 aria-pressed:text-orange-700 dark:aria-pressed:border-orange-500/40 dark:aria-pressed:bg-orange-500/15 dark:aria-pressed:text-orange-300";

// Un filtro che non è quello di base.
export const filtroScelto =
  "border-orange-200 bg-orange-50 text-orange-700 dark:border-orange-500/40 dark:bg-orange-500/15 dark:text-orange-300";

// Filtri a pillola con il conteggio.
export const pillola =
  "tap-compact inline-flex h-7 !min-h-0 shrink-0 items-center gap-1 whitespace-nowrap rounded-full border border-transparent bg-muted/60 px-2.5 text-xs font-medium text-muted-foreground hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring aria-pressed:border-orange-200 aria-pressed:bg-orange-50 aria-pressed:text-orange-700 dark:aria-pressed:border-orange-500/40 dark:aria-pressed:bg-orange-500/15 dark:aria-pressed:text-orange-300";

// Blocchi del pannello accanto alla scheda: uno sotto l'altro, separati da una linea e non da riquadri.
export const blocco = "space-y-2 border-b py-4 first:pt-0 last:border-b-0 last:pb-0";
export const titoloBlocco = "text-sm font-semibold";
export const campoLibero =
  "block h-9 w-full rounded-lg border bg-background px-2.5 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-60";
