export type StatoNota = "salvato" | "attesa" | "salvataggio" | "errore" | "conflitto";
export interface BozzaNota { base: string | null; testo: string }
export interface StatoAutosalvaNota { testo: string; salvato: string | null; stato: StatoNota }

/** Serializza le scritture e conserva le modifiche fatte mentre una richiesta è in corso. */
export class AutosalvaNota {
  private listeners = new Set<() => void>();
  private timer: ReturnType<typeof setTimeout> | undefined;
  private richiesta: Promise<void> | undefined;
  private osservato: string | null;
  private base: string | null;
  private snapshot: StatoAutosalvaNota;

  constructor(valore: string | null, private scrivi: (bozza: BozzaNota) => Promise<boolean>,
    private conserva: (bozza: BozzaNota | null) => void = () => {}, bozza?: BozzaNota | null,
    private terminata: () => void = () => {}) {
    this.osservato = valore;
    this.base = bozza ? bozza.base : valore;
    this.snapshot = { testo: bozza?.testo ?? valore ?? "", salvato: valore,
      stato: bozza ? (bozza.base === valore ? "attesa" : "conflitto") : "salvato" };
  }
  getSnapshot = () => this.snapshot;
  inUso = () => this.listeners.size > 0;
  subscribe = (fn: () => void) => { this.listeners.add(fn); return () => { this.listeners.delete(fn); }; };
  private aggiorna(patch: Partial<StatoAutosalvaNota>) {
    this.snapshot = { ...this.snapshot, ...patch };
    this.conserva(this.snapshot.testo === (this.base ?? "") ? null : { base: this.base, testo: this.snapshot.testo });
    this.listeners.forEach(fn => fn());
  }
  osserva(valore: string | null) {
    if (valore === this.osservato) return;
    this.osservato = valore;
    if (valore === this.base) return;
    if ((valore ?? "") === this.snapshot.testo && !this.richiesta) {
      this.base = valore;
      this.aggiorna({ salvato: valore, stato: "salvato" });
      return;
    }
    if (this.snapshot.testo !== (this.base ?? "") || this.richiesta) {
      this.aggiorna({ salvato: valore, stato: "conflitto" });
    } else {
      this.base = valore;
      this.aggiorna({ testo: valore ?? "", salvato: valore, stato: "salvato" });
    }
  }
  modifica(testo: string) {
    clearTimeout(this.timer);
    this.aggiorna({ testo, stato: this.snapshot.stato === "conflitto" ? "conflitto" : "attesa" });
    if (this.snapshot.stato !== "conflitto") this.timer = setTimeout(() => { void this.flush(); }, 500);
  }
  risolvi(tieniBozza: boolean) {
    this.base = this.snapshot.salvato;
    this.aggiorna({ testo: tieniBozza ? this.snapshot.testo : this.base ?? "", stato: "attesa" });
    void this.flush();
  }
  flush = (): Promise<void> => {
    clearTimeout(this.timer);
    if (this.richiesta) return this.richiesta;
    if (this.snapshot.stato === "conflitto") return Promise.resolve();
    this.richiesta = this.esegui().finally(() => {
      this.richiesta = undefined;
      // Una modifica può arrivare mentre si chiude un flush iniziale vuoto.
      // Anche chi sta aspettando la coda deve attendere questa scrittura.
      if (this.snapshot.stato === "attesa") return this.flush();
    });
    return this.richiesta;
  };
  private async esegui() {
    let scritturaRiuscita = false;
    try {
      while (this.snapshot.testo !== (this.base ?? "") && this.snapshot.stato !== "conflitto") {
        const testo = this.snapshot.testo;
        this.aggiorna({ stato: "salvataggio" });
        if (!await this.scrivi({ base: this.base, testo })) {
          this.aggiorna({ stato: "conflitto" });
          return;
        }
        scritturaRiuscita = true;
        this.base = testo === "" ? null : testo;
        this.aggiorna({ salvato: this.base });
      }
      if (this.snapshot.stato !== "conflitto") this.aggiorna({ stato: "salvato" });
    } catch {
      this.aggiorna({ stato: "errore" });
    } finally {
      // Un flush vuoto (montaggio/cleanup) non ha cambiato il server. Evitare
      // il refetch impedisce anche di sovrascrivere una mutazione concomitante
      // con una lettura partita prima di quella mutazione.
      // Se una prima scrittura è riuscita, va pubblicata anche se la successiva
      // fallisce o incontra un conflitto: la bozza rimane comunque conservata.
      if (scritturaRiuscita) this.terminata();
    }
  }
}
