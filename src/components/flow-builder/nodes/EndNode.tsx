import { memo } from "react";
import { Handle, Position } from "@xyflow/react";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { PUNTO } from "./SchedaPasso";

export const EndNode = memo(function EndNode() {
  const t = useT();
  return (
    <div>
      <Handle type="target" position={Position.Top} className={PUNTO} />
      <span className="flex h-8 w-[100px] items-center justify-center rounded-full border bg-muted text-xs font-medium text-muted-foreground">{t("Fine")}</span>
    </div>
  );
});
