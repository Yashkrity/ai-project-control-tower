import type { PortfolioData, RaidItem, RaidType } from "@/lib/types";

export const RAID_PREFIX: Record<RaidType, string> = { risk: "R", assumption: "A", issue: "I", dependency: "D" };

type RefSource = Pick<PortfolioData, "updates" | "raidSequence"> & { raidItems: Pick<RaidItem, "ref">[] };

/**
 * Highest number ever issued for a type. The stored sequence is authoritative;
 * live records and activity history also count, which covers numbers deleted
 * before the sequence was stored.
 */
export function highestRaidNumber(type: RaidType, data: RefSource): number {
  const pattern = new RegExp(`^${RAID_PREFIX[type]}-(\\d+)(?: |$)`);
  const issued = [...data.raidItems.map((r) => r.ref), ...data.updates.filter((u) => u.raidItemId).map((u) => u.summary)];
  return issued.reduce((max, text) => Math.max(max, Number(pattern.exec(text)?.[1] ?? 0)), data.raidSequence?.[type] ?? 0);
}

/** Next human-readable reference for a type, e.g. R-007. Never reuses a number, even after a delete. */
export function nextRaidRef(type: RaidType, data: RefSource): string {
  return `${RAID_PREFIX[type]}-${String(highestRaidNumber(type, data) + 1).padStart(3, "0")}`;
}
