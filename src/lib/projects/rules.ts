import type { PortfolioData } from "@/lib/types";

/**
 * Tasks, milestones and RAID records of an archived project are read-only.
 * Check the record's current project on every write, not only the submitted one.
 */
export function archivedProjectError(
  data: Pick<PortfolioData, "projects">,
  projectId: string,
  subject: "tasks" | "milestones" | "RAID log",
): string | null {
  const project = data.projects.find((p) => p.id === projectId);
  return project?.archivedAt ? `“${project.name}” is archived. Restore it before changing its ${subject}.` : null;
}
