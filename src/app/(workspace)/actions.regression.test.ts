/**
 * Regression tests through the real server actions: FormData -> validation ->
 * rules -> FileRepository. Service-level tests passed complete objects, which
 * hid the bugs caused by fields a form does not submit.
 */
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { FileRepository } from "@/lib/data/file-repository";
import { milestoneToFormValues } from "@/lib/validation/milestone";
import { raidToFormValues } from "@/lib/validation/raid";
import { taskToFormValues } from "@/lib/validation/task";
import { createMilestoneAction, deleteMilestoneAction, linkTasksAction, unlinkTaskAction, updateMilestoneAction } from "./milestones/actions";
import { createRaidAction, deleteRaidAction, updateRaidAction } from "./raid/actions";
import { createTaskAction, deleteTaskAction, updateTaskAction } from "./tasks/actions";

const TODAY = "2026-06-15";
const holder = vi.hoisted(() => ({ repo: undefined as unknown }));
vi.mock("@/lib/data", () => ({ getRepository: async () => holder.repo, getAppTimeZone: () => "UTC" }));
vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));
vi.mock("next/navigation", () => ({
  redirect: (url: string) => {
    throw new Error(`REDIRECT:${url}`);
  },
}));

let dir: string;
let file: string;
let repo: FileRepository;

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(`${TODAY}T10:00:00.000Z`));
  dir = await mkdtemp(path.join(tmpdir(), "ct-actions-"));
  file = path.join(dir, "portfolio.json");
  holder.repo = repo = new FileRepository(file, TODAY);
  await repo.getPortfolio();
});
afterEach(async () => {
  vi.useRealTimers();
  await rm(dir, { recursive: true, force: true });
});

type Fields = Record<string, string | string[] | boolean | undefined>;

function form(fields: Fields) {
  const fd = new FormData();
  for (const [key, value] of Object.entries(fields)) {
    if (Array.isArray(value)) value.forEach((v) => fd.append(key, v));
    else if (typeof value === "string") fd.set(key, value);
  }
  return fd;
}

/** A redirect means the action succeeded; anything else is its returned state. */
async function submit(action: () => Promise<unknown>) {
  try {
    return { saved: false, state: await action() };
  } catch (error) {
    if (error instanceof Error && error.message.startsWith("REDIRECT:")) return { saved: true, state: undefined };
    throw error;
  }
}

const raidFields = async (id: string): Promise<Fields> => ({ ...raidToFormValues((await repo.getRaidItem(id))!) });
const taskFields = async (id: string): Promise<Fields> => ({ ...taskToFormValues((await repo.getTask(id))!) });
const milestoneFields = async (id: string): Promise<Fields> => ({ ...milestoneToFormValues((await repo.getMilestone(id))!) });
const saveRaid = (id: string, fields: Fields) => submit(() => updateRaidAction(id, {}, form(fields)));

/** The issue form renders escalation fields only while the status is Escalated. */
async function issueFields(status: string, over: Fields = {}): Promise<Fields> {
  const fields: Fields = { ...(await raidFields("raid-i1")), status, ...over };
  if (status !== "escalated") {
    delete fields.escalationReason;
    delete fields.escalatedDate;
  }
  return fields;
}

describe("escalation details survive forms that do not show them", () => {
  const original = { escalationReason: "Vendor missed two committed fix dates.", escalatedDate: "2026-06-12" };

  it.each(["resolved", "investigating"])("keeps reason and date when moving to %s", async (status) => {
    expect((await saveRaid("raid-i1", await issueFields(status))).saved).toBe(true);
    expect(await repo.getRaidItem("raid-i1")).toMatchObject({ status, ...original });
  });

  it("keeps them through resolve, close, reopen and a later edit", async () => {
    for (const status of ["resolved", "closed", "open", "open"]) {
      expect((await saveRaid("raid-i1", await issueFields(status))).saved).toBe(true);
      expect(await repo.getRaidItem("raid-i1")).toMatchObject({ status, ...original });
    }
  });

  it("ignores values submitted for the hidden fields", async () => {
    await saveRaid("raid-i1", { ...(await raidFields("raid-i1")), status: "resolved", escalationReason: "", escalatedDate: "" });
    expect(await repo.getRaidItem("raid-i1")).toMatchObject(original);
  });

  it("starts a new escalation with a blank reason and today's date", async () => {
    await saveRaid("raid-i1", await issueFields("investigating"));
    const fields = await issueFields("escalated");
    expect(fields).toMatchObject({ escalationReason: "", escalatedDate: "" });
    await saveRaid("raid-i1", { ...fields, escalationReason: "Second miss" });
    expect(await repo.getRaidItem("raid-i1")).toMatchObject({ escalationReason: "Second miss", escalatedDate: TODAY });
  });
});

describe("records of archived projects are read-only", () => {
  const ERP = "prj-erp";
  const LIVE = "prj-zt";

  const writes: [string, () => Promise<() => Promise<unknown>>][] = [
    ["create task", async () => {
      const f = form({ ...(await taskFields("t-erp-06")), dependsOn: [] });
      return () => createTaskAction({}, f);
    }],
    ["edit task", async () => {
      const f = form({ ...(await taskFields("t-erp-06")), title: "Changed" });
      return () => updateTaskAction("t-erp-06", {}, f);
    }],
    ["move task out", async () => {
      const f = form({ ...(await taskFields("t-erp-09")), projectId: LIVE, milestoneId: "", dependsOn: [] });
      return () => updateTaskAction("t-erp-09", {}, f);
    }],
    ["delete task", async () => () => deleteTaskAction("t-erp-09")],
    ["create milestone", async () => {
      const f = form(await milestoneFields("ms-erp-4"));
      return () => createMilestoneAction({}, f);
    }],
    ["edit milestone", async () => {
      const f = form({ ...(await milestoneFields("ms-erp-4")), name: "Changed" });
      return () => updateMilestoneAction("ms-erp-4", {}, f);
    }],
    ["move milestone out", async () => {
      await repo.createMilestone((data) => ({ ...data.milestones.find((m) => m.id === "ms-erp-4")!, name: "No tasks" }));
      const m = (await repo.getPortfolio()).milestones.find((x) => x.name === "No tasks")!;
      await repo.setProjectArchived(ERP, true);
      const f = form({ ...(await milestoneFields(m.id)), projectId: LIVE });
      return () => updateMilestoneAction(m.id, {}, f);
    }],
    ["delete milestone with tasks", async () => () => deleteMilestoneAction("ms-erp-4", {}, form({ taskHandling: "unlink" }))],
    ["delete milestone without tasks", async () => {
      const m = await repo.createMilestone((data) => ({ ...data.milestones.find((x) => x.id === "ms-erp-4")!, name: "No tasks" }));
      return () => deleteMilestoneAction(m.id, {}, form({}));
    }],
    ["link task", async () => () => linkTasksAction("ms-erp-4", {}, form({ taskIds: ["t-erp-06"] }))],
    ["unlink task", async () => () => unlinkTaskAction("t-erp-09")],
    ["create RAID record", async () => {
      const f = form(await raidFields("raid-r1"));
      return () => createRaidAction({}, f);
    }],
    ["edit RAID record", async () => {
      const f = form({ ...(await raidFields("raid-r1")), title: "Changed" });
      return () => updateRaidAction("raid-r1", {}, f);
    }],
    ["move RAID record out", async () => {
      const f = form({ ...(await raidFields("raid-r1")), projectId: LIVE, milestoneId: "", taskId: "" });
      return () => updateRaidAction("raid-r1", {}, f);
    }],
    ["delete RAID record", async () => () => deleteRaidAction("raid-r1")],
  ];

  it.each(writes)("refuses to %s", async (_name, prepare) => {
    const action = await prepare();
    await repo.setProjectArchived(ERP, true);
    const before = await readFile(file, "utf8");
    const result = await submit(action);
    expect(result.saved).toBe(false);
    expect(await readFile(file, "utf8")).toBe(before);
  });

  it("explains the refusal", async () => {
    await repo.setProjectArchived(ERP, true);
    for (const action of [
      () => deleteTaskAction("t-erp-09"),
      () => deleteMilestoneAction("ms-erp-4", {}, form({ taskHandling: "unlink" })),
      () => deleteRaidAction("raid-r1"),
    ]) {
      expect((await submit(action)).state).toMatchObject({ message: expect.stringMatching(/archived/) });
    }
  });

  it("allows writes again after a restore", async () => {
    await repo.setProjectArchived(ERP, true);
    await repo.setProjectArchived(ERP, false);
    expect((await submit(() => deleteRaidAction("raid-r1"))).saved).toBe(true);
  });
});

describe("moving records cannot break RAID links", () => {
  const moveTask = async () => {
    const f = form({ ...(await taskFields("t-ai-03")), projectId: "prj-zt", milestoneId: "", dependsOn: [] });
    return submit(() => updateTaskAction("t-ai-03", {}, f));
  };
  const moveMilestone = async () => {
    const f = form({ ...(await milestoneFields("ms-zt-3")), projectId: "prj-crm" });
    return submit(() => updateMilestoneAction("ms-zt-3", {}, f));
  };

  it("refuses to move a linked task and names the record", async () => {
    expect(await moveTask()).toMatchObject({ saved: false, state: { fieldErrors: { projectId: [expect.stringContaining("D-002")] } } });
    expect((await repo.getTask("t-ai-03"))!.projectId).toBe("prj-aisd");
  });

  it("allows the task move once the link is removed", async () => {
    await saveRaid("raid-d2", { ...(await raidFields("raid-d2")), taskId: "" });
    expect((await moveTask()).saved).toBe(true);
  });

  it("refuses to move a linked milestone, then allows it once unlinked", async () => {
    const tasks = (await repo.getPortfolio()).tasks.filter((t) => t.milestoneId === "ms-zt-3");
    for (const t of tasks) await unlinkTaskAction(t.id);
    expect(await moveMilestone()).toMatchObject({ saved: false, state: { fieldErrors: { projectId: [expect.stringContaining("D-003")] } } });
    await saveRaid("raid-d3", { ...(await raidFields("raid-d3")), milestoneId: "" });
    expect((await moveMilestone()).saved).toBe(true);
  });
});

describe("RAID references are never reused", () => {
  async function create(from = "raid-r5") {
    const f = form(await raidFields(from));
    const before = new Set((await repo.getPortfolio()).raidItems.map((r) => r.id));
    await submit(() => createRaidAction({}, f));
    return (await repo.getPortfolio()).raidItems.find((r) => !before.has(r.id))!;
  }

  it.each([
    ["raid-r5", "R-007", "R-008"],
    ["raid-a1", "A-004", "A-005"],
    ["raid-i3", "I-005", "I-006"],
    ["raid-d1", "D-005", "D-006"],
  ])("skips a deleted number (%s)", async (from, first, second) => {
    const created = await create(from);
    expect(created.ref).toBe(first);
    await submit(() => deleteRaidAction(created.id));
    expect((await create(from)).ref).toBe(second);
  });

  it("skips a deleted seed record that had no creation entry, even if the delete was never logged", async () => {
    await repo.deleteRaidItem("raid-r6", () => undefined);
    expect((await create()).ref).toBe("R-007");
  });

  it("skips numbers deleted before the counter existed, using the history", async () => {
    await repo.addProjectUpdate({
      projectId: "prj-erp", author: "Workspace user", kind: "raid", raidItemId: "gone", summary: "R-009 Risk “Old”: Deleted.",
    });
    expect((await create()).ref).toBe("R-010");
  });

  it("survives a restart and concurrent creates", async () => {
    await submit(async () => deleteRaidAction((await create()).id));
    holder.repo = repo = new FileRepository(file, TODAY);
    const f = await raidFields("raid-r5");
    await Promise.all([1, 2, 3].map(() => submit(() => createRaidAction({}, form(f)))));
    const refs = (await repo.getPortfolio()).raidItems.map((r) => r.ref);
    expect(refs).toEqual(expect.arrayContaining(["R-008", "R-009", "R-010"]));
    expect(refs).not.toContain("R-007");
  });
});
