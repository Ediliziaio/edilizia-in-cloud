import { useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";

async function suggerimenti(azienda: string, tipo: string) {
  if (tipo === "Cantiere" || tipo === "Cliente") {
    const { data } = await supabase
      .from("orders")
      .select("client_name,description,work_address")
      .eq("company_id", azienda)
      .order("created_at", { ascending: false })
      .limit(100);
    return data?.map((r) =>
      tipo === "Cliente"
        ? r.client_name
        : [r.description, r.work_address].filter(Boolean).join(" · "),
    );
  }
  if (tipo === "Dipendente") {
    const { data } = await supabase
      .from("employees")
      .select("first_name,last_name")
      .eq("company_id", azienda)
      .order("last_name")
      .limit(100);
    return data?.map((r) =>
      [r.first_name, r.last_name].filter(Boolean).join(" "),
    );
  }
  if (tipo === "Fattura") {
    const { data } = await supabase
      .from("documenti_fiscali")
      .select("numero,anno,tipo")
      .eq("company_id", azienda)
      .order("anno", { ascending: false })
      .limit(100);
    return data
      ?.filter((r) => r.numero)
      .map((r) => r.tipo + " " + r.numero + "/" + r.anno);
  }
  return [];
}
export function Riferimenti({
  azienda,
  tipo,
}: {
  azienda: string;
  tipo: string;
}) {
  const [voci, set] = useState<string[]>([]);
  useEffect(() => {
    let attivo = true;
    if (azienda)
      void suggerimenti(azienda, tipo)
        .then((v) => {
          if (attivo) set([...new Set((v || []).filter(Boolean))]);
        })
        .catch(() => {
          if (attivo) set([]);
        });
    return () => {
      attivo = false;
    };
  }, [azienda, tipo]);
  return (
    <datalist id={"eic-rif-" + tipo}>
      {voci.map((x) => (
        <option key={x} value={x} />
      ))}
    </datalist>
  );
}
