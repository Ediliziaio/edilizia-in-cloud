/**
 * useProdottiListino — i prodotti del listino prodotti (`article_families`) per il
 * selettore voci dei preventivatori edili.
 *
 * Si propone ciò che l'azienda ha acceso nel preventivo (`mostra_preventivo`), a pezzo
 * o al metro quadro. Prima i prodotti dell'area del preventivatore (i sanitari nel
 * preventivo del bagno); chi scrive un nome trova anche quelli delle altre aree
 * (un radiatore nel preventivo del bagno), meno serramenti e fotovoltaico, che hanno
 * i loro preventivatori. Cerca per nome e per codice.
 *
 * Le regole su prezzo, foto e descrizione stanno in `lib/moduli/prodottiListino`.
 */
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useEffectiveCompanyId } from "@/hooks/useEffectiveCompanyId";
import { areaDiVerticale } from "@/lib/listino/areeStandard";
import { termineDiRicerca } from "@/lib/ricercaPostgrest";
import {
  COLONNE_FAMIGLIA_PICKER,
  VERTICALI_ESCLUSI,
  eProdottoPrezzabile,
  famigliaInProdotto,
  type ProdottoListino,
  type RigaFamigliaPicker,
  type VerticaleModulo,
} from "@/lib/moduli/prodottiListino";

// `article_families` ha colonne che i tipi generati non conoscono tutte: stesso pattern degli altri hook del listino.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const sb = () => supabase as any;

/** `attivo` falso (selettore chiuso, o un'altra sorgente di ricerca): niente richieste. */
export function useProdottiListino(term: string, verticale: VerticaleModulo, attivo = true, limite = 40) {
  const companyId = useEffectiveCompanyId();
  return useQuery<ProdottoListino[]>({
    queryKey: ["prodotti-listino-computo", companyId, verticale, term, limite],
    enabled: !!companyId && attivo,
    staleTime: 60_000,
    queryFn: async ({signal}) => {
      const t = termineDiRicerca(term);
      const propri: RigaFamigliaPicker[] = [];
      const altri: RigaFamigliaPicker[] = [];
      const visti = new Set<string>();
      const pagina = 200;
      // Filtra dopo aver risolto sia la tipologia diretta sia quella della linea.
      // Il limite sui risultati non deve troncare le associazioni successive.
      for(let from=0; propri.length < limite; from+=pagina){
        let q = sb().from("article_families")
          .select(COLONNE_FAMIGLIA_PICKER + ",macrocategoria_id,tipo:listino_macrocategorie!article_families_macrocategoria_id_fkey(attivo,verticali_abilitati),linea:listino_categorie!article_families_categoria_id_fkey(tipo:listino_macrocategorie!listino_categorie_macrocategoria_id_fkey(attivo,verticali_abilitati))")
          .eq("company_id", companyId!)
          .eq("attivo", true)
          .eq("mostra_preventivo", true)
          .is("deleted_at", null)
          .in("modalita_prezzo_base", ["pz", "mq"]);
        if(t) q=q.or(`nome.ilike.%${t}%,codice.ilike.%${t}%`);
        const {data,error}=await q.order("nome").order("id").range(from,from+pagina-1).abortSignal(signal);
        if(error) throw new Error(error.message);
        type Tipo={attivo:boolean;verticali_abilitati:string[]|null};
        for(const r of (data??[]) as (RigaFamigliaPicker & {macrocategoria_id?:string;tipo?:Tipo;linea?:{tipo?:Tipo}})[]){
          if(visti.has(r.id)) throw new Error("Listino modificato durante la ricerca. Riprova.");
          visti.add(r.id);
          const tipo=r.macrocategoria_id?r.tipo:r.linea?.tipo;
          if(tipo?.attivo===false || !eProdottoPrezzabile(r))continue;
          const abilitate=tipo?.verticali_abilitati??[];
          if(abilitate.length){
            if(abilitate.some(v=>areaDiVerticale(v)===areaDiVerticale(verticale))) propri.push({...r,vertical:verticale});
          }else if(areaDiVerticale(r.vertical)===areaDiVerticale(verticale)) propri.push(r);
          else if(t.length>=2 && altri.length<15 && !VERTICALI_ESCLUSI.includes(areaDiVerticale(r.vertical)??"")) altri.push(r);
          if(propri.length>=limite)break;
        }
        if(!data || data.length<pagina)break;
      }
      return [...propri,...altri].map(famigliaInProdotto);
    },
  });
}
