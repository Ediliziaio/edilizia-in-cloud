import { memo } from "react";
import { Handle, Position, type NodeProps } from "@xyflow/react";
import { ramiSplit } from "@/components/flow-builder/grafoPassi";
import { PUNTO, SchedaPasso } from "./SchedaPasso";

export const SplitNode = memo(function SplitNode({ data, selected }: NodeProps) {
  const rami = ramiSplit(data);
  return <SchedaPasso data={data} selected={selected} tipo="split"
    colore={{ iconBg: "bg-teal-100 dark:bg-teal-900/40", text: "text-teal-700 dark:text-teal-400" }}
    uscite={<>{rami.map((r, i) => (
      <Handle key={r[0]} type="source" position={Position.Bottom} id={`split_${i}`} className={PUNTO} style={{ left: `${((i + 1) / (rami.length + 1)) * 100}%` }} />
    ))}</>} />;
});
