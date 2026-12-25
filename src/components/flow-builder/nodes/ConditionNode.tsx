import { memo } from "react";
import { Handle, Position, type NodeProps } from "@xyflow/react";
import { PUNTO, SchedaPasso } from "./SchedaPasso";

export const ConditionNode = memo(function ConditionNode({ data, selected }: NodeProps) {
  return <SchedaPasso data={data} selected={selected} tipo="condition"
    colore={{ iconBg: "bg-orange-100 dark:bg-orange-900/40", text: "text-orange-700 dark:text-orange-400" }}
    uscite={<>
      <Handle type="source" position={Position.Bottom} id="yes" className={PUNTO} style={{ left: "30%" }} />
      <Handle type="source" position={Position.Bottom} id="no" className={PUNTO} style={{ left: "70%" }} />
    </>} />;
});
