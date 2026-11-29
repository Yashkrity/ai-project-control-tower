import type {
  Milestone,
  MilestoneDraft,
  PortfolioData,
  Project,
  ProjectInput,
  ProjectUpdate,
  RaidDraft,
  RaidItem,
  Task,
  TaskDraft,
} from "@/lib/types";

export type NewProjectUpdate = Omit<ProjectUpdate, "id" | "createdAt">;

/**
 * Builds the record to store from the current data. Runs inside the
 * repository's write lock (or transaction), so integrity checks and the write
 * are atomic. Throw to abort the write.
 */
export type TaskBuilder = (data: PortfolioData, existing: Task | null) => TaskDraft;
export type TaskDeleteGuard = (data: PortfolioData, existing: Task) => void;

export type MilestoneBuilder = (data: PortfolioData, existing: Milestone | null) => MilestoneDraft;

/**
 * Decides what happens to tasks linked to a milestone being deleted. Runs in
 * the write lock; throw to refuse. Returns the milestone to move them to, or
 * null to unlink them (they stay in the project without a milestone).
 */
export type MilestoneDeletePlan = (data: PortfolioData, existing: Milestone) => { reassignTo: string | null };

/** Validates a bulk link/unlink in the write lock; throw to refuse. */
export type TaskLinkGuard = (data: PortfolioData, tasks: Task[]) => void;

/** Builds a RAID record to store; runs in the write lock. Throw to abort. */
export type RaidBuilder = (data: PortfolioData, existing: RaidItem | null) => RaidDraft;
/** Runs in the write lock; throw to refuse the delete. */
export type RaidDeleteGuard = (data: PortfolioData, existing: RaidItem) => void;

/**
 * The only way pages, services and actions touch data. Implementations:
 *  - FileRepository: JSON file on local disk, seeded from the demo portfolio
 *  - Supabase repository: planned
 *
 * Mutations return `null` when the target record does not exist.
 */
export interface PortfolioRepository {
  readonly source: "local" | "supabase";

  getPortfolio(): Promise<PortfolioData>;
  getProject(id: string): Promise<Project | null>;

  createProject(input: ProjectInput): Promise<Project>;
  updateProject(id: string, input: ProjectInput): Promise<Project | null>;
  setProjectArchived(id: string, archived: boolean): Promise<Project | null>;

  addProjectUpdate(update: NewProjectUpdate): Promise<ProjectUpdate>;

  getTask(id: string): Promise<Task | null>;
  createTask(build: TaskBuilder): Promise<Task>;
  updateTask(id: string, build: TaskBuilder): Promise<Task | null>;
  /** Returns the deleted task, or null if it did not exist. */
  deleteTask(id: string, guard: TaskDeleteGuard): Promise<Task | null>;

  getMilestone(id: string): Promise<Milestone | null>;
  createMilestone(build: MilestoneBuilder): Promise<Milestone>;
  updateMilestone(id: string, build: MilestoneBuilder): Promise<Milestone | null>;
  /** Deletes the milestone and moves or unlinks its tasks in one write. */
  deleteMilestone(id: string, plan: MilestoneDeletePlan): Promise<{ milestone: Milestone; movedTasks: Task[] } | null>;
  /** Sets milestoneId on several tasks in one write. Returns the updated tasks. */
  setTasksMilestone(taskIds: string[], milestoneId: string | null, guard: TaskLinkGuard): Promise<Task[]>;

  getRaidItem(id: string): Promise<RaidItem | null>;
  /** Assigns the ID and the next per-type reference (R-001, A-001, ...). */
  createRaidItem(build: RaidBuilder): Promise<RaidItem>;
  updateRaidItem(id: string, build: RaidBuilder): Promise<RaidItem | null>;
  deleteRaidItem(id: string, guard: RaidDeleteGuard): Promise<RaidItem | null>;
}

/*
 * Referential integrity: deleting a task or milestone clears RAID references
 * to it in the same write (SQL equivalent: ON DELETE SET NULL).
 */
