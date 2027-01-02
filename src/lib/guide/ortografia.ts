// Vocabolario della formazione. Le abbreviazioni, le cifre, i codici e le
// negazioni non entrano nella correzione a due errori.
const dominio = `
muratore cellulare subappaltatore idraulico prenotazioni meccanico percentuale commercialista
scontrino automatico requisiti appuntamenti guadagno restituisco cambiato controllare
deposito agganciare abbonamento abbonarmi attivazione caposquadra squadra squadre rivenditori rivenditore
quantita primanota guadagnarci bacheca avvisami assegnato telefonata documenti
magazzino garanzia importando affianco lavorazione lavorazioni arrotondamenti computo
spostato responsabile contratto contratti pattuito scaricati arrivata materiali
miniescavatore escavatore furgone licenziato smartphone telefono rapportino rapportini
fatturato piantato fatturazione fornitore fornitori movimenti prossimi prevedevo numero
rilievo automatismo automatismi automatici proponendo preventivo preventivi fattura fatture
cliente clienti scadenza scadenze prodotto articolo articoli assistenza cantiere cantieri
incasso incassi pagamento pagamenti abbinamento bonifico commessa commesse matricola
matricole dipendente dipendenti acquisto acquisti preventivazione trasporto ricevuta
sostituzione disponibilita impostazioni permessi scadenzario fornitura bolle consegna
spedizione ordine ordini rimborso rimborsi formazione calendario sicurezza tecnico
`.trim().split(/\s+/);

function varianti(t: string) {
  const chiavi = new Set([t]);
  for (let i=0; i<t.length; i++) chiavi.add(t.slice(0,i) + t.slice(i+1));
  return chiavi;
}
const indice = new Map<string, Set<string>>();
for (const parola of dominio) {
  for (const prima of varianti(parola)) for (const chiave of varianti(prima)) {
    if (!indice.has(chiave)) indice.set(chiave,new Set());
    indice.get(chiave)!.add(parola);
  }
}

// Distanza di Damerau con una trasposizione per coppia adiacente.
function distanza(a: string, b: string) {
  let sopra = Array.from({length:b.length+1},(_,i)=>i);
  let prima = sopra;
  for (let i=1;i<=a.length;i++) {
    const riga = [i];
    for (let j=1;j<=b.length;j++) {
      riga[j] = Math.min(sopra[j]+1,riga[j-1]+1,sopra[j-1]+Number(a[i-1]!==b[j-1]));
      if (i>1 && j>1 && a[i-1]===b[j-2] && a[i-2]===b[j-1]) riga[j]=Math.min(riga[j],prima[j-2]+1);
    }
    prima=sopra;
    sopra=riga;
  }
  return sopra[b.length];
}

export function suggerisciTermine(p: string) {
  if (!/^[a-z]{5,24}$/.test(p) || dominio.includes(p)) return p;
  const candidati = new Set<string>();
  for (const v of varianti(p)) for (const parola of indice.get(v) ?? []) candidati.add(parola);
  let migliore = 3, scelta = p;
  for (const parola of candidati) {
    const d = distanza(p,parola);
    if (d>2 || (d===2 && (parola.length<7 || (parola.length<9 && parola.length-p.length!==2) || parola[0]!==p[0] || parola.at(-1)!==p.at(-1)))) continue;
    if (d<migliore) { migliore=d; scelta=parola; }
    else if (d===migliore) scelta=p;
  }
  return scelta;
}
