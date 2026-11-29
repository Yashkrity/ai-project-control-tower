import type { PortfolioData } from "@/lib/types";

/** Why a task or milestone cannot change project: RAID links must stay within one project. */
export function raidLinkMoveError(
  data: Pick<PortfolioData, "raidItems">,
  field: "taskId" | "milestoneId",
  id: string,
): string | null {
  const refs = data.raidItems.filter((r) => r[field] === id).map((r) => r.ref);
  if (refs.length === 0) return null;
  const noun = field === "taskId" ? "task" : "milestone";
  return `RAID records link to this ${noun}: ${refs.join(", ")}. Remove those links before moving it to another project.`;
}
