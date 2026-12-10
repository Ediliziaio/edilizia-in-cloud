# Catalogo 3D originale: verifica del 30 novembre 2026

Sono effettivamente disponibili nel catalogo nativo **cinque famiglie**: quattro nuove e una Poly Haven già presente, corretta senza duplicarla. Le mesh attraversano lo stesso loader del visore e lo stesso esportatore GLB del gestionale; le immagini di QA non sostituiscono i modelli.

| ID | Origine | Ingombro catalogo L×P×H, cm | Triangoli | Parti native | PBR |
|---|---|---:|---:|---:|---|
| poltrona-scocca | Poly Haven, Modern Arm Chair 01, Vibrant Nordic | 82×98,7×102,3 | 8.916 | 2 | 6 mappe originali ottimizzate |
| muuto-fiber-chair | Muuto, Fiber Side Chair Tube Base, Iskos-Berlin | 51×53×77 | 8.504 | 2 | Colore originale, canali ausiliari neutri |
| muuto-midst-table | Muuto, Midst Ø120, TAF Studio | 120×120×73,5 | 24.584 | 2 | Colore originale, canali ausiliari neutri |
| kaldewei-oyo-duo | Kaldewei, Meisterstück OYO DUO 1050, Stefan Diez | 163×77×58 | 16.779 | 1 | Smalto bianco calibrato; CAD senza UV |
| bette-air | Bette, BetteAir 7350 | 90×90×6,24 | 4.204 | 3 | Smalto/cromo/supporti calibrati; CAD senza UV |

Gli ingombri Muuto seguono le misure nominali dichiarate; le differenze rispetto al CAD sono registrate nei manifest. OYO DUO usa l’altezza esterna 580 mm; 439 mm è una profondità interna, non l’altezza della vasca. Le quote originali della poltrona Poly Haven sono state misurate dalla mesh, senza attribuirle la certificazione di un prodotto commerciale.

## Diritti e fonti

- Poly Haven: dedica CC0 verificata nella [licenza ufficiale](https://polyhaven.com/license). Il buffer geometrico è identico al download ufficiale. Miniatura generata dalla mesh locale, senza riutilizzare i render del sito.
- Muuto, Bette e Kaldewei: opere dei rispettivi produttori, **non CC0**. L’utente ha dichiarato il 30/11/2026 di possedere autorizzazione alla distribuzione nel gestionale. Nessun documento privato è stato inventato. Provenienze, condizioni e hash accompagnano ciascun GLB; la dichiarazione non è trasformata in una licenza pubblica libera.
- I file GLB esportati e i commenti OBJ/MTL mantengono fonte, autore e licenza. L’abaco del fascicolo PDF collega la scheda ufficiale del modello anche quando la fonte è `schedaModello`.

Le fonti CAD effettivamente scaricate sono indicate nei file `<id>.provenienza.json`, insieme a SHA256 sorgente/finale, unità, materiali e limiti. Le texture neutre Muuto non sono mappe misurate dal produttore; sono adattamenti dichiarati. Nessuna chiamata AI o provider a pagamento è stata usata per questa importazione.

## Posa e consistenza del modello

BetteAir è **solo piatto e scarico**, senza box, cristalli o rubinetteria. Il loader mantiene il top a filo pavimento e il fondo dello scarico a −6,24 cm; un’altezza personalizzata modifica coerentemente l’incasso. Il pavimento del relativo locale viene ritagliato sull’impronta del piatto, anche ruotato. Un piatto rialzato a quota 25 cm non fora il pavimento a quota 0. Il sistema non richiede una parete per una colonna inesistente.

Le sagome 2D derivano dalla proiezione/sezione dei GLB originali e conservano gli stessi ingombri del 3D. Il cambio di variante applica le dimensioni di catalogo a tutte le categorie; i numeri inseriti esplicitamente dall’utente prevalgono. Rotazione, colore o riselezione della stessa variante non cancellano misure personalizzate. Le nuove dimensioni di catalogo restano marcate stimate; non diventano misure rilevate.

## Verifiche eseguite

- Blender 4.5.3 LTS: frontale, posteriore, laterale/pianta, contatto e unità, normali finite, UV e immagini disponibili. I CAD Bette sono polifacce originali chiuse; i normali vengono ricalcolati sulle superfici del DXF. Le miniature provengono dalle geometrie originali.
- Browser reale locale: loader `scenaConModelliDettagliati` ed esportatore `esportaGlb`, cinque download nativi. Conteggi mesh/triangoli/mappe verificati, zero avvisi e zero errori JavaScript. Texture embedded complete nel GLB esportato.
- Test automatici: geometria e licenza GLB/OBJ/MTL, ingombri e sagome, incasso nominale/personalizzato, foro pavimento a 0°/35° e conservazione area esterna, cambio variante e persistenza al salvataggio, link reali nelle annotazioni PDF. Il test PDF sostituisce soltanto i fotogrammi WebGL; non è presentato come prova fotorealistica.
- Ultima suite specifica prima del congelamento: 111 test passati su 6 file, più 107 test precedenti su 7 file pertinenti. Il coordinatore esegue la verifica complessiva e la prova end-to-end sull’Interno 6.

## Elementi non importati

I tre Poliform e i tre Agape richiedono l’area riservata; l’utente ha chiesto esplicitamente di completarli in seguito. Le prove attuali di download dei due Duravit restituiscono Access Denied; Ideal Standard restituisce 403 con verifica di sicurezza anche sul file CAD pubblico. Non sono stati aggirati accessi, verifiche o CAPTCHA. Queste nove famiglie non sono esposte come mesh importate: le loro schede pubbliche restano riferimenti per una successiva consegna dei file autorizzati.
