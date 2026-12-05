import { afterEach, expect, it, vi } from "vitest";
import { AutosalvaNota } from "@/lib/fatturazione/autosalvaNota";
afterEach(() => vi.useRealTimers());
it("non ricarica le fatture quando non c'è alcuna nota da salvare", async () => {
  const terminata = vi.fn();
  const e = new AutosalvaNota(null, vi.fn().mockResolvedValue(true), undefined, undefined, terminata);
  await e.flush();
  expect(terminata).not.toHaveBeenCalled();
  e.modifica("Nota nuova"); await e.flush();
  expect(terminata).toHaveBeenCalledTimes(1);
  await e.flush();
  expect(terminata).toHaveBeenCalledTimes(1);
});
it("salva anche una modifica immediata mentre termina il flush iniziale vuoto", async () => {
  const scrivi = vi.fn().mockResolvedValue(true);
  const terminata = vi.fn();
  const e = new AutosalvaNota(null, scrivi, () => {}, null, terminata);
  const iniziale = e.flush();
  e.modifica("Digitato all'apertura");
  const inUscita = e.flush();
  await Promise.all([iniziale, inUscita]);
  expect(scrivi).toHaveBeenCalledExactlyOnceWith({ base: null, testo: "Digitato all'apertura" });
  expect(e.getSnapshot().stato).toBe("salvato");
  expect(terminata).toHaveBeenCalledTimes(1);
});
it("il flush iniziale vuoto e il cleanup senza modifiche non invalidano le letture", async () => {
  const scrivi = vi.fn(); const terminata = vi.fn();
  const e = new AutosalvaNota("Nota già salvata", scrivi, () => {}, null, terminata);
  await e.flush(); await e.flush();
  expect(scrivi).not.toHaveBeenCalled(); expect(terminata).not.toHaveBeenCalled();
  expect(e.getSnapshot()).toMatchObject({testo:"Nota già salvata",stato:"salvato"});
});
it("un conflitto senza alcuna scrittura accettata non invalida", async () => {
  const terminata = vi.fn(); const scrivi = vi.fn().mockResolvedValue(false);
  const e = new AutosalvaNota("prima", scrivi, () => {}, null, terminata);
  e.modifica("locale"); await e.flush();
  expect(e.getSnapshot().stato).toBe("conflitto"); expect(terminata).not.toHaveBeenCalled();
  e.osserva("remota"); e.risolvi(false); await e.flush();
  expect(e.getSnapshot().testo).toBe("remota"); expect(terminata).not.toHaveBeenCalled();
});
it.each(["errore", "conflitto"])("pubblica la prima scrittura accettata anche se la successiva termina con %s", async esito => {
  let completa!: (v:boolean)=>void;
  const terminata = vi.fn();
  const scrivi = vi.fn().mockImplementationOnce(() => new Promise<boolean>(r => { completa=r; }));
  if (esito === "errore") scrivi.mockRejectedValueOnce(new Error("offline"));
  else scrivi.mockResolvedValueOnce(false);
  const e = new AutosalvaNota(null, scrivi, () => {}, null, terminata);
  e.modifica("prima"); const pending=e.flush(); e.modifica("seconda"); completa(true); await pending;
  expect(scrivi.mock.calls).toEqual([[{base:null,testo:"prima"}],[{base:"prima",testo:"seconda"}]]);
  expect(e.getSnapshot()).toMatchObject({testo:"seconda",salvato:"prima",stato:esito});
  expect(terminata).toHaveBeenCalledTimes(1);
});
it("300 modifiche durante l'invio sono serializzate e pubblicano soltanto dopo le scritture vere", async () => {
  let completa!: (v:boolean)=>void;
  const terminata=vi.fn();
  const scrivi=vi.fn().mockImplementationOnce(()=>new Promise<boolean>(r=>{completa=r;})).mockResolvedValue(true);
  const e=new AutosalvaNota(null,scrivi,()=>{},null,terminata);
  e.modifica("nota1"); const pending=e.flush();
  for(let n=2;n<=300;n++)e.modifica(`nota${n}`);
  expect(scrivi).toHaveBeenCalledTimes(1); expect(terminata).not.toHaveBeenCalled();
  completa(true); await pending;
  expect(scrivi.mock.calls).toEqual([[{base:null,testo:"nota1"}],[{base:"nota1",testo:"nota300"}]]);
  expect(e.getSnapshot()).toMatchObject({testo:"nota300",salvato:"nota300",stato:"salvato"});
  expect(terminata).toHaveBeenCalledTimes(1);
  await e.flush(); expect(terminata).toHaveBeenCalledTimes(1);
});
it("salva automaticamente l'ultima digitazione, conservando il testo esatto", async () => {
  vi.useFakeTimers(); const scrivi = vi.fn().mockResolvedValue(true); const e = new AutosalvaNota(null, scrivi);
  e.modifica("bozza"); await vi.advanceTimersByTimeAsync(200); e.modifica("Nota finale \n");
  await vi.advanceTimersByTimeAsync(500);
  expect(scrivi).toHaveBeenCalledExactlyOnceWith({ base: null, testo: "Nota finale \n" });
  expect(e.getSnapshot().stato).toBe("salvato");
});
it("salva la cancellazione completa", async () => {
  const scrivi = vi.fn().mockResolvedValue(true);const e = new AutosalvaNota("prima",scrivi);
  e.modifica("");await e.flush();expect(scrivi).toHaveBeenCalledWith({base:"prima",testo:""});expect(e.getSnapshot().salvato).toBeNull();
});
it("serializza le richieste senza perdere quello che si scrive nel frattempo", async () => {
  let termina!: (v:boolean)=>void;const scrivi=vi.fn().mockImplementationOnce(()=>new Promise(r=>{termina=r;})).mockResolvedValue(true);
  const e=new AutosalvaNota(null,scrivi);e.modifica("prima");const pending=e.flush();e.modifica("ultima");termina(true);await pending;
  expect(scrivi.mock.calls).toEqual([[{base:null,testo:"prima"}],[{base:"prima",testo:"ultima"}]]);
  expect(e.getSnapshot()).toMatchObject({testo:"ultima",salvato:"ultima",stato:"salvato"});
});
it("un errore mantiene la bozza e permette di riprovare", async () => {
  const conserva=vi.fn();const terminata=vi.fn();const scrivi=vi.fn().mockRejectedValueOnce(new Error("offline")).mockResolvedValue(true);
  const e=new AutosalvaNota("prima",scrivi,conserva,null,terminata);e.modifica("dopo");await e.flush();
  expect(e.getSnapshot()).toMatchObject({testo:"dopo",stato:"errore"});expect(conserva).toHaveBeenLastCalledWith({base:"prima",testo:"dopo"});
  expect(terminata).not.toHaveBeenCalled();
  await e.flush();expect(e.getSnapshot().stato).toBe("salvato");expect(conserva).toHaveBeenLastCalledWith(null);expect(terminata).toHaveBeenCalledTimes(1);
});
it("una nota modificata altrove non viene sovrascritta automaticamente", async () => {
  const scrivi=vi.fn().mockResolvedValue(false);const e=new AutosalvaNota("inizio",scrivi);
  e.modifica("locale");await e.flush();e.osserva("remota");expect(e.getSnapshot()).toMatchObject({testo:"locale",salvato:"remota",stato:"conflitto"});
  await e.flush();expect(scrivi).toHaveBeenCalledTimes(1);e.risolvi(false);await e.flush();expect(e.getSnapshot().testo).toBe("remota");
});
it("la scelta esplicita della bozza riparte dalla versione remota", async () => {
  const scrivi=vi.fn().mockResolvedValue(true);const e=new AutosalvaNota("inizio",scrivi);
  e.modifica("locale");e.osserva("remota");e.risolvi(true);await e.flush();expect(scrivi).toHaveBeenCalledWith({base:"remota",testo:"locale"});
});
it("il passaggio ad un altro documento può completare il salvataggio senza un componente montato", async () => {
  const scrivi=vi.fn().mockResolvedValue(true);const e=new AutosalvaNota(null,scrivi);const unsubscribe=e.subscribe(()=>{});
  e.modifica("documento A");unsubscribe();await e.flush();expect(e.getSnapshot().stato).toBe("salvato");
});
it("riprende una bozza non salvata dopo la navigazione e rileva i conflitti", async () => {
  const e=new AutosalvaNota("remota",vi.fn(),()=>{}, {base:"inizio",testo:"locale"});
  expect(e.getSnapshot()).toMatchObject({testo:"locale",salvato:"remota",stato:"conflitto"});
});
