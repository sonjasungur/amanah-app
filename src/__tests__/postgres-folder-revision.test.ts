import { describe, expect, it } from "vitest";
import { defaultAmanahData } from "@/lib/domain/defaults";
import type { AmanahOrdnerData } from "@/lib/domain/types";
import { FolderConflictError } from "@/lib/server/folder-revision";
import type { FolderCondition } from "@/lib/server/repository/types";
import { NO_FOLDER_REVISION } from "@/lib/storage/types";

/** Throwaway Postgres only (DATABASE_URL + AMANAH_SERVER_STORAGE=postgres); synthetic data. */
const runIntegration = Boolean(process.env.DATABASE_URL && process.env.AMANAH_SERVER_STORAGE === "postgres");
const withName = (name: string): AmanahOrdnerData => ({ ...defaultAmanahData, emergencyCard: { ...defaultAmanahData.emergencyCard, name } });
const on = (base: string, writeId: string = crypto.randomUUID(), own: string[] = []): FolderCondition => ({ base, own, writeId, next: crypto.randomUUID() });

async function setup() {
  const { PostgresRepository } = await import("@/lib/server/repository/postgres-repository");
  const { prisma } = await import("@/lib/server/prisma");
  const repo = new PostgresRepository();
  const user = await repo.registerUser(`pgrev-${crypto.randomUUID()}@test.invalid`, "testpass1", "PG Rev");
  if ("error" in user) throw new Error(user.error);
  const name = async () => (await repo.getAmanahData(user.id))?.emergencyCard.name;
  return { repo, prisma, user, name };
}

describe.runIf(runIntegration)("Postgres: account folder revision (owner order D1)", () => {
  it("checks the base inside the write: of parallel writes from one base exactly one wins", async () => {
    const { repo, user, name } = await setup();
    const first = on(NO_FOLDER_REVISION);
    await repo.saveAmanahData(user.id, withName("Ausgang"), first);
    for (let round = 0; round < 5; round++) {
      const { head } = await repo.getAmanahFolder(user.id);
      const writes = Array.from({ length: 6 }, (_, i) => ({ label: `Runde ${round} Tab ${i}`, condition: on(head.revision) }));
      const results = await Promise.allSettled(
        writes.map((w, i) => (i % 2 ? repo.patchAmanahData(user.id, { emergencyCard: withName(w.label).emergencyCard }, w.condition) : repo.saveAmanahData(user.id, withName(w.label), w.condition))),
      );
      const won = results.flatMap((r, i) => (r.status === "fulfilled" ? [i] : []));
      expect(won).toHaveLength(1);
      for (const r of results) if (r.status === "rejected") expect(r.reason).toBeInstanceOf(FolderConflictError);
      expect(await name()).toBe(writes[won[0]].label);
      expect((await repo.getAmanahFolder(user.id)).head).toEqual({ revision: writes[won[0]].condition.next, writeId: writes[won[0]].condition.writeId });
    }
    await repo.deleteUser(user.id);
  });

  it("two parallel first writes create one folder", async () => {
    const { repo, user } = await setup();
    const results = await Promise.allSettled([repo.saveAmanahData(user.id, withName("A"), on(NO_FOLDER_REVISION)), repo.saveAmanahData(user.id, withName("B"), on(NO_FOLDER_REVISION))]);
    expect(results.map((r) => r.status).sort()).toEqual(["fulfilled", "rejected"]);
    await repo.deleteUser(user.id);
  });

  it("a write that names no new revision (older image) still changes it", async () => {
    const { repo, prisma, user } = await setup();
    await repo.saveAmanahData(user.id, withName("Neu"), on(NO_FOLDER_REVISION));
    const { head } = await repo.getAmanahFolder(user.id);
    // What the previous image does: it knows nothing of the two columns.
    await prisma.$executeRaw`UPDATE amanah_data SET data = data WHERE user_id = ${user.id}`;
    const after = (await repo.getAmanahFolder(user.id)).head;
    expect(after.revision).not.toBe(head.revision);
    expect(after.writeId).toBeNull();
    await expect(repo.saveAmanahData(user.id, withName("Alter Tab"), on(head.revision))).rejects.toBeInstanceOf(FolderConflictError);
    await repo.deleteUser(user.id);
  });

  it("a row from before the migration reads as '0'; deletion elsewhere leaves nothing to write onto", async () => {
    const { repo, prisma, user, name } = await setup();
    await repo.saveAmanahData(user.id, withName("Bestand"));
    // What the column default gives every existing row.
    await prisma.$executeRaw`UPDATE amanah_data SET revision = DEFAULT, write_id = NULL WHERE user_id = ${user.id}`;
    expect((await repo.getAmanahFolder(user.id)).head).toEqual({ revision: "0", writeId: null });
    await expect(repo.saveAmanahData(user.id, withName("Ohne Angabe"), on(NO_FOLDER_REVISION))).rejects.toBeInstanceOf(FolderConflictError);
    await repo.saveAmanahData(user.id, withName("Fortgeschrieben"), on("0"));
    expect(await name()).toBe("Fortgeschrieben");
    const { head } = await repo.getAmanahFolder(user.id);
    await repo.deleteAmanahData(user.id);
    await expect(repo.saveAmanahData(user.id, withName("Wiederkehr"), on(head.revision))).rejects.toBeInstanceOf(FolderConflictError);
    expect(await repo.getAmanahData(user.id)).toBeNull();
    await repo.deleteUser(user.id);
  });
});
