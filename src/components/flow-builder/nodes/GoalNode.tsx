import { memo } from "react";
import type { NodeProps } from "@xyflow/react";
import { SchedaPasso } from "./SchedaPasso";

export const GoalNode = memo(function GoalNode({ data, selected }: NodeProps) {
  return <SchedaPasso data={data} selected={selected} tipo="goal" colore={{ iconBg: "bg-emerald-100 dark:bg-emerald-900/40", text: "text-emerald-700 dark:text-emerald-400" }} />;
});
