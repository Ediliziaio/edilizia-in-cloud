import { expect,it,vi } from "vitest";
vi.mock("@/lib/pdfjsBrowser",()=>({caricaPdfJsBrowser:vi.fn()}));
import { ordineDaPagineTabellariOda } from "@/lib/orders/leggiPdfTabellareOda";
const head='Descrizione\tQuantità\tPrezzo unitario\tIVA';
it('legge tabella PDF nativa stretta multipagina senza AI',()=>{const r=ordineDaPagineTabellariOda([`Forniture edili\n${head}\nMattoni\t10\t1,25\t22\nTotale\t15,25`,`${head}\nTrasporto\t1\t10\t0`]);expect(r?.righe).toHaveLength(2);expect(r?.righe[0]).toMatchObject({quantita:10,prezzo_unitario:1.25,iva:22});});
it('rifiuta colonne o pagine ambigue e una scansione vuota',()=>{expect(ordineDaPagineTabellariOda([`${head}\nTubi\t2\t10`])).toBeNull();expect(ordineDaPagineTabellariOda([`${head}\nTubi\t2\t10\t22`,'pagina scansione senza tabella'])).toBeNull();expect(ordineDaPagineTabellariOda([''])).toBeNull();});
it('non inventa prezzi o IVA mancanti',()=>{expect(ordineDaPagineTabellariOda([`${head}\nTubi\t2\tda confermare\t22`])).toBeNull();expect(ordineDaPagineTabellariOda([`${head}\nTubi\t2\t10\t`])).toBeNull();});
