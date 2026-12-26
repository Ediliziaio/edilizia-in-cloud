import { useT, intlCampo } from "@/lib/campo/lingua/LinguaCampo";

export function BudgetOfferta({limite, importo, incompleto}:{
  limite:number|null; importo:number; incompleto:boolean;
}) {
  const t=useT();
  if (!limite || limite<=0) return null;
  const delta=Math.round(limite*100)-Math.round(importo*100);
  const euro=(Math.abs(delta)/100).toLocaleString(intlCampo(),{style:"currency",currency:"EUR"});
  return <div className="min-w-0 flex-1 space-y-1 text-xs" role="status">
    <div className={delta<0?"font-medium text-destructive":incompleto?"text-muted-foreground":"font-medium text-emerald-700"}>
      {delta<0 ? t("Oltre il budget di") : incompleto ? t("Residuo provvisorio") : t("Budget residuo")} {euro}
      {incompleto && " · "+t("Stima parziale")}
    </div>
    <div className="h-1.5 overflow-hidden rounded-full bg-muted">
      <div className={delta<0?"h-full bg-destructive":incompleto?"h-full bg-orange-500":"h-full bg-emerald-600"}
        style={{width:Math.min(100,100*importo/limite)+"%"}}/>
    </div>
  </div>;
}
