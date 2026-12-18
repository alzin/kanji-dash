import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { PGlite } from "@electric-sql/pglite";
import type { Pool } from "pg";
import { ProgressService } from "../src/application/progress-service.js";
import { parseSaveData } from "../src/application/progress-validation.js";
import { CHAPTER_IDS, CURRICULUM_VERSION, KANJI_CHARACTERS } from "../src/domain/curriculum.js";
import { AppError } from "../src/domain/errors.js";
import type { SaveData } from "../src/domain/models.js";
import { readMigrations, runMigrations } from "../src/infrastructure/db/migrate.js";
import { deleteExpiredSessions } from "../src/infrastructure/db/maintenance.js";
import { createDatabasePool } from "../src/infrastructure/db/pool.js";
import { PgEmailPreferenceRepository, PgProgressRepository, PgReminderRepository, PgSessionRepository, PgTravellerRepository, PgUsageRepository, PgUserRepository } from "../src/infrastructure/db/repositories.js";

const emptySave = (): SaveData => ({
  curriculumVersion: 2, unlockedChapters: [], progress: {},
  streak: { count: 0, last: "" }, coins: 0, runsCompleted: 0,
  gatesCleared: 0, clearedChapters: [], selectedLevel: "N5",
});

test("progress validation accepts current saves, copies input, and rejects corrupt payloads", () => {
  const save = emptySave();
  save.progress["一"] = { mastery: 1, ivl: 0.02, ease: 2.58, due: Date.now(), correct: 1, wrong: 0 };
  save.streak = { count: 1, last: "2026-09-10" };
  save.unlockedChapters = [14, 13];
  const parsed = parseSaveData(save);
  assert.deepEqual(parsed.unlockedChapters, [13, 14]);
  assert.notEqual(parsed.progress, save.progress);
  assert.notEqual(parsed.progress["一"], save.progress["一"]);
  const malformed: unknown[] = [
    null, [], {}, { ...save, userId: randomUUID() },
    { ...save, curriculumVersion: 1 }, { ...save, selectedLevel: "N1" },
    { ...save, coins: -1 }, { ...save, runsCompleted: 1.1 },
    { ...save, coins: Number.MAX_SAFE_INTEGER + 1 },
    { ...save, unlockedChapters: [999] }, { ...save, clearedChapters: [1, 1], gatesCleared: 2 },
    { ...save, clearedChapters: [1], gatesCleared: 0 },
    { ...save, streak: { count: 1, last: "" } },
    { ...save, streak: { count: 1, last: "2026-02-30" } },
    { ...save, progress: { unknown: save.progress["一"] } },
    { ...save, progress: { "一": { ...save.progress["一"], mastery: 4 } } },
    { ...save, progress: { "一": { ...save.progress["一"], ivl: Infinity } } },
    { ...save, progress: { "一": { ...save.progress["一"], ease: 1.2 } } },
    { ...save, progress: { "一": { ...save.progress["一"], due: 1.5 } } },
    { ...save, progress: { "一": { ...save.progress["一"], wrong: NaN } } },
    JSON.parse('{"curriculumVersion":2,"unlockedChapters":[],"progress":{"__proto__":{}},"streak":{"count":0,"last":""},"coins":0,"runsCompleted":0,"gatesCleared":0,"clearedChapters":[],"selectedLevel":"N5"}'),
  ];
  for (const value of malformed) {
    assert.throws(() => parseSaveData(value), (error: unknown) => error instanceof AppError && error.status === 400 && error.code === "INVALID_PROGRESS");
  }
});

test("backend curriculum manifest matches the actual frontend curriculum", async () => {
  const source = await readFile(new URL("../../src/data/regions.ts", import.meta.url), "utf8");
  const version = Number(source.match(/CURRICULUM_VERSION\s*=\s*(\d+)/)?.[1]);
  const regions = [...source.matchAll(/\[(\d+),\s*"[^"]*",\s*"[^"]*",\s*"([^"]+)"\]/g)];
  assert.equal(CURRICULUM_VERSION, version, "Run npm run db:generate-curriculum in backend after changing regions.ts.");
  assert.deepEqual(CHAPTER_IDS, regions.map((match) => Number(match[1])).sort((a, b) => a - b));
  assert.equal(KANJI_CHARACTERS, regions.map((match) => match[2]).join(""));
});

function pglitePool(db: PGlite): Pool {
  const query = async (sql: string, parameters?: unknown[]) => {
    const result = parameters ? await db.query(sql, parameters) : (await db.exec(sql)).at(-1)!;
    return { ...result, rowCount: result.affectedRows ?? result.rows.length };
  };
  return { query, connect: async () => ({ query, release() {} }) } as unknown as Pool;
}

test("migration checksums accept Windows/Unix line endings and reject substantive edits", async () => {
  const db = new PGlite();
  const pool = pglitePool(db);
  const unix = { name: "001_line_endings.sql", sql: "CREATE TABLE line_endings (\n  id integer PRIMARY KEY\n);\n" };
  const windows = { ...unix, sql: unix.sql.replaceAll("\n", "\r\n") };
  try {
    assert.deepEqual(await runMigrations(pool, [windows]), [windows.name]);
    assert.deepEqual(await runMigrations(pool, [unix]), [], "A Linux deployment recognizes the migration first applied on Windows.");
    assert.deepEqual(await runMigrations(pool, [windows]), []);
    const stored = await pool.query("SELECT checksum FROM schema_migrations WHERE name = $1", [unix.name]);
    assert.equal(stored.rows[0].checksum, createHash("sha256").update(unix.sql).digest("hex"));
    await assert.rejects(runMigrations(pool, [{ ...unix, sql: unix.sql.replace("id integer", "id text") }]), /has changed/);
    assert.deepEqual(await runMigrations(pool, [unix]), [], "A rejected edit leaves the recorded migration intact.");
  } finally {
    await db.close();
  }
});

async function exerciseDatabase(pool: Pool) {
  const migrations = await readMigrations(new URL("../migrations/", import.meta.url));
  assert.deepEqual(await runMigrations(pool, migrations), ["001_initial.sql", "002_push_subscriptions.sql", "003_reminder_freezes_and_rejections.sql", "004_traveller_positions.sql", "005_email_preferences.sql", "006_usage_counts.sql"]);
  assert.deepEqual(await runMigrations(pool, migrations), []);
  await assert.rejects(runMigrations(pool, [{ ...migrations[0]!, sql: `${migrations[0]!.sql}\n-- changed` }]), /has changed/);
  await assert.rejects(runMigrations(pool, [{ name: "002_failure.sql", sql: "CREATE TABLE should_rollback (id integer); SELECT missing_column;" }]));
  const rollback = await pool.query("SELECT to_regclass('should_rollback') AS table_name");
  assert.equal(rollback.rows[0].table_name, null, "Failed migrations roll back all their DDL.");

  const users = new PgUserRepository(pool);
  const sessions = new PgSessionRepository(pool);
  const repository = new PgProgressRepository(pool);
  const progress = new ProgressService(repository);
  const identity = { subject: "google-subject-1", email: "learner@example.com", name: "Learner", picture: null };
  const user = await users.upsertGoogle(identity);
  const renamed = await users.upsertGoogle({ ...identity, email: "renamed@example.com", name: "Renamed" });
  assert.equal(renamed.id, user.id);
  assert.equal(renamed.email, "renamed@example.com");
  const other = await users.upsertGoogle({ ...identity, subject: "google-subject-2", email: renamed.email });
  assert.notEqual(user.id, other.id, "An equal email does not link distinct Google subjects.");

  const tokenHash = createHash("sha256").update("unguessable-session-token-for-test").digest("hex");
  const csrfToken = "c".repeat(43);
  await sessions.create({ tokenHash, userId: user.id, csrfToken, expiresAt: new Date(Date.now() + 60_000) });
  const session = await sessions.find(tokenHash);
  assert.equal(session?.user.id, user.id);
  assert.equal(session?.csrfToken, csrfToken);
  assert.ok(session?.expiresAt instanceof Date);
  assert.equal(await sessions.find("missing-session-token"), null);
  await sessions.create({ tokenHash: "a".repeat(64), userId: user.id, csrfToken, expiresAt: new Date(Date.now() - 60_000) });
  assert.equal(await sessions.find("a".repeat(64)), null, "Expired sessions cannot authenticate.");
  assert.equal(await deleteExpiredSessions(pool), 1);
  assert.ok(await sessions.find(tokenHash), "Expired-session cleanup preserves active sessions.");
  await assert.rejects(sessions.create({ tokenHash: "raw-cookie-token", userId: user.id, csrfToken, expiresAt: new Date() }));
  await sessions.delete(tokenHash);
  assert.equal(await sessions.find(tokenHash), null);

  assert.deepEqual(await progress.get(user.id), { save: null, version: 0 });
  await assert.rejects(progress.save(user.id, emptySave(), -1), (error: unknown) => error instanceof AppError && error.code === "INVALID_VERSION");
  await assert.rejects(progress.save(user.id, {}, 0), (error: unknown) => error instanceof AppError && error.code === "INVALID_PROGRESS");
  const firstWrites = await Promise.allSettled([
    progress.save(user.id, { ...emptySave(), coins: 10 }, 0),
    progress.save(user.id, { ...emptySave(), coins: 20 }, 0),
  ]);
  assert.equal(firstWrites.filter((result) => result.status === "fulfilled").length, 1, "Only one concurrent initial save succeeds.");
  const firstConflict = firstWrites.find((result) => result.status === "rejected");
  assert.ok(firstConflict?.status === "rejected" && firstConflict.reason instanceof AppError && firstConflict.reason.status === 409);
  const current = await progress.get(user.id);
  assert.equal(current.version, 1);
  assert.deepEqual(await progress.get(other.id), { save: null, version: 0 }, "Accounts cannot see each other's progress.");
  const nextWrites = await Promise.allSettled([
    progress.save(user.id, { ...emptySave(), coins: 30 }, 1),
    progress.save(user.id, { ...emptySave(), coins: 40 }, 1),
  ]);
  assert.equal(nextWrites.filter((result) => result.status === "fulfilled").length, 1, "Only one writer can advance a given version.");
  const updated = await progress.get(user.id);
  assert.equal(updated.version, 2);
  assert.ok(updated.save?.coins === 30 || updated.save?.coins === 40);
  await assert.rejects(progress.save(user.id, emptySave(), 1), (error: unknown) => error instanceof AppError && error.code === "PROGRESS_CONFLICT");
  assert.deepEqual(await progress.get(user.id), updated, "Stale saves cannot overwrite newer progress.");
  const n3Save: SaveData = { ...emptySave(), selectedLevel: "N3", coins: updated.save!.coins,
    clearedChapters: [...CHAPTER_IDS], gatesCleared: CHAPTER_IDS.length, unlockedChapters: [56, 125],
    progress: { "夫": { mastery: 2, ivl: 3, ease: 2.5, due: 1234, correct: 5, wrong: 1 } } };
  await progress.save(user.id, n3Save, updated.version);
  assert.deepEqual((await progress.get(user.id)).save, n3Save, "N3 selection, seals and card schedules survive a database round trip.");
  const runnerSave: SaveData = { ...n3Save, runner: {
    best: { N5: { standard: 2000, relaxed: 3000 }, N4: { standard: 0, relaxed: 0 }, N3: { standard: 0, relaxed: 0 }, N2: { standard: 0, relaxed: 0 } },
    rescued: ["komorebi", "take", "kohaku"], equippedLantern: "jade", tutorialSeen: true,
  } };
  const runnerSnapshot = await progress.save(user.id, runnerSave, (await progress.get(user.id)).version);
  const olderClient = await progress.save(user.id, { ...n3Save, coins: 77 }, runnerSnapshot.version);
  assert.deepEqual(olderClient.save?.runner, runnerSave.runner, "An older client omitting runner cannot erase its records or collection.");
  assert.equal(olderClient.save?.coins, 77, "Compatibility preservation retains whole-save updates for existing fields.");
  await assert.rejects(progress.save(user.id, n3Save, runnerSnapshot.version), (error: unknown) => error instanceof AppError && error.code === "PROGRESS_CONFLICT");
  assert.deepEqual(await progress.get(user.id), olderClient, "Old clients still obey the same optimistic version check.");
  const replacement = { ...runnerSave, runner: { ...runnerSave.runner!, rescued: [] as [], equippedLantern: "amber" as const } };
  const replaced = await progress.save(user.id, replacement, olderClient.version);
  assert.deepEqual(replaced.save?.runner, replacement.runner, "An explicit current runner snapshot retains whole-save conflict semantics.");
  const stepsSave: SaveData = { ...replacement, checkpointSteps: { learned: [1, 13], stacked: [1], rescued: [] } };
  const stepsSnapshot = await progress.save(user.id, stepsSave, replaced.version);
  const { checkpointSteps: _steps, runner: _runner, ...oldest } = stepsSave;
  const olderSteps = await progress.save(user.id, { ...oldest, coins: 88 }, stepsSnapshot.version);
  assert.deepEqual(olderSteps.save?.checkpointSteps, stepsSave.checkpointSteps, "An older client omitting checkpoint steps cannot erase a learner's place in a region.");
  assert.deepEqual(olderSteps.save?.runner, stepsSave.runner, "Both newer fields survive one older write.");
  assert.equal(olderSteps.save?.coins, 88);
  const emptied = await progress.save(user.id, { ...stepsSave, checkpointSteps: { learned: [], stacked: [], rescued: [] } }, olderSteps.version);
  assert.deepEqual(emptied.save?.checkpointSteps, { learned: [], stacked: [], rescued: [] }, "An explicit steps snapshot replaces the stored one.");
  await assert.rejects(repository.save(randomUUID(), emptySave(), 0), "Foreign keys reject progress for missing accounts.");

  await exerciseTravellers(pool, user.id, other.id);
  await exerciseEmailPreferences(pool, user.id, other.id);

  await pool.query("DELETE FROM users WHERE id = $1", [user.id]);
  assert.deepEqual(await progress.get(user.id), { save: null, version: 0 });
  assert.deepEqual((await new PgTravellerRepository(pool).recent(new Date(0), 10)).map((t) => t.userId), [other.id], "Account deletion removes the traveller from the shared map.");
  const deletedSessions = await pool.query("SELECT count(*)::integer AS count FROM sessions WHERE user_id = $1", [user.id]);
  assert.equal(deletedSessions.rows[0].count, 0, "Account deletion cascades to all sessions and progress.");

  await exerciseReminders(pool, new PgReminderRepository(pool));

  const usage = new PgUsageRepository(pool);
  await usage.increment("2026-12-18", "first-seal");
  await usage.increment("2026-12-18", "first-seal");
  await usage.increment("2026-12-19", "first-seal");
  const totals = await pool.query("SELECT day::text AS day, event, count FROM usage_counts ORDER BY day");
  assert.deepEqual(totals.rows, [{ day: "2026-12-18", event: "first-seal", count: 2 }, { day: "2026-12-19", event: "first-seal", count: 1 }], "Usage counts keep one running total per day and event, and nothing else.");
}

test("PostgreSQL migrations, identities, sessions, and optimistic progress writes (PGlite)", async () => {
  const db = new PGlite();
  try {
    await exerciseDatabase(pglitePool(db));
  } finally {
    await db.close();
  }
});

test("real PostgreSQL/Neon driver integration in an isolated schema", { skip: !process.env.TEST_DATABASE_URL }, async () => {
  const connectionString = process.env.TEST_DATABASE_URL!;
  const connectionUrl = new URL(connectionString);
  assert.ok(!(connectionUrl.hostname.endsWith(".neon.tech") && connectionUrl.hostname.includes("-pooler.")), "TEST_DATABASE_URL must use Neon's direct connection; isolated-schema tests require the search_path startup option.");
  const schema = `kanji_test_${randomUUID().replaceAll("-", "")}`;
  const admin = createDatabasePool(connectionString);
  const scopedUrl = new URL(connectionString);
  scopedUrl.searchParams.set("options", `-c search_path=${schema}`);
  const pool = createDatabasePool(scopedUrl.toString());
  try {
    await admin.query(`CREATE SCHEMA ${schema}`);
    await exerciseDatabase(pool);
  } finally {
    await pool.end();
    await admin.query(`DROP SCHEMA IF EXISTS ${schema} CASCADE`);
    await admin.end();
  }
});

async function exerciseEmailPreferences(pool: Pool, userId: string, otherId: string) {
  const emails = new PgEmailPreferenceRepository(pool);
  assert.equal(await emails.optedOut(userId), false, "Existing and new accounts start subscribed.");
  assert.equal(await emails.optedOut(randomUUID()), null);
  const everyone = await emails.recipients();
  assert.deepEqual(everyone.map((r) => r.id).sort(), [userId, otherId].sort());
  const mine = everyone.find((r) => r.id === userId)!;
  assert.match(mine.token, /^[0-9a-f-]{36}$/);
  assert.notEqual(mine.token, everyone.find((r) => r.id === otherId)!.token, "Each account gets its own unsubscribe token.");

  assert.equal(await emails.optOutByToken(randomUUID()), false, "An unknown token changes nothing.");
  assert.equal(await emails.optOutByToken(mine.token), true);
  assert.equal(await emails.optedOut(userId), true);
  assert.deepEqual((await emails.recipients()).map((r) => r.id), [otherId], "Opted-out accounts are left out of every send.");
  const first = (await pool.query("SELECT email_opt_out_at FROM users WHERE id = $1", [userId])).rows[0].email_opt_out_at;
  assert.ok(first);
  assert.equal(await emails.optOutByToken(mine.token), true, "Pressing unsubscribe twice is harmless.");
  await emails.setOptedOut(userId, true);
  assert.equal((await pool.query("SELECT email_opt_out_at FROM users WHERE id = $1", [userId])).rows[0].email_opt_out_at.getTime(), first.getTime(), "The first opt-out date is kept.");

  await emails.setOptedOut(userId, false);
  assert.equal(await emails.optedOut(userId), false, "Learners can turn emails back on.");
  assert.equal((await pool.query("SELECT email_opt_out_at FROM users WHERE id = $1", [userId])).rows[0].email_opt_out_at, null);
  await assert.rejects(pool.query("UPDATE users SET email_opt_out = true WHERE id = $1", [userId]), "An opt-out always records when it happened.");
}

async function exerciseReminders(pool: Pool, reminders: PgReminderRepository) {
  const endpoint = "https://fcm.googleapis.com/fcm/send/database-test";
  const keys = { p256dh: "B".repeat(87), auth: "A".repeat(22) };
  const base = { endpoint, keys, timeZone: "Asia/Tokyo", hour: 19, freezes: 0 };
  const day = (offset: number) => new Date(Date.now() + offset * 86_400_000).toISOString().slice(0, 10);
  await reminders.save({ ...base, lastPlayedOn: day(-1), streak: 4, freezes: 2 });
  await reminders.save({ ...base, hour: 8, lastPlayedOn: day(-2), streak: 3, freezes: 3 });
  let [stored] = await reminders.candidates();
  assert.deepEqual(stored, { ...base, hour: 8, lastPlayedOn: day(-1), streak: 4, freezes: 2, lastSentOn: null, rejectedSince: null },
    "A stale tab updates settings but never rewinds the play day, its streak or its freezes.");
  await reminders.save({ ...base, lastPlayedOn: null, streak: 0 });
  [stored] = await reminders.candidates();
  assert.equal(stored?.lastPlayedOn, day(-1));

  assert.equal(await reminders.claim(endpoint, day(0)), true);
  assert.equal(await reminders.claim(endpoint, day(0)), false, "One reminder per local day, even if dispatch runs twice.");
  await reminders.release(endpoint, day(0), null);
  assert.equal((await reminders.candidates())[0]?.lastSentOn, null, "A failed delivery is released for the next hour.");
  await reminders.markRejected(endpoint, day(-1));
  await reminders.markRejected(endpoint, day(0));
  assert.equal((await reminders.candidates())[0]?.rejectedSince, day(-1), "A run of refusals keeps its first day.");
  await reminders.markDelivered(endpoint);
  assert.equal((await reminders.candidates())[0]?.rejectedSince, null, "A delivery ends the run.");
  await reminders.save({ ...base, lastPlayedOn: day(0), streak: 5 });
  assert.equal(await reminders.claim(endpoint, day(0)), false, "Playing today cancels today's reminder.");

  await reminders.save({ ...base, endpoint: `${endpoint}-lapsed`, lastPlayedOn: "2020-01-01", streak: 0 });
  assert.deepEqual((await reminders.candidates()).map(s => s.endpoint), [endpoint], "Long-lapsed players are no longer candidates.");
  const silent = `${endpoint}-never-played`;
  await reminders.save({ ...base, endpoint: silent, lastPlayedOn: null, streak: 0 });
  assert.ok((await reminders.candidates()).some(s => s.endpoint === silent), "A new subscription without a play day is reminded.");
  await pool.query("UPDATE push_subscriptions SET created_at = CURRENT_TIMESTAMP - interval '40 days' WHERE endpoint = $1", [silent]);
  await reminders.save({ ...base, endpoint: silent, hour: 8, lastPlayedOn: null, streak: 0 });
  assert.ok(!(await reminders.candidates()).some(s => s.endpoint === silent), "Without a play day, age counts from subscribing, and a settings change does not reset it.");
  await reminders.remove(silent);
  await reminders.remove(endpoint);
  await reminders.remove(`${endpoint}-lapsed`);
  assert.deepEqual(await reminders.candidates(), []);
}

async function exerciseTravellers(pool: Pool, userId: string, otherId: string) {
  const travellers = new PgTravellerRepository(pool);
  await travellers.report(userId, { stop: 13, seals: 12 });
  await travellers.report(otherId, { stop: 2, seals: 1, anonymous: true });
  await travellers.report(userId, { stop: 14, seals: 13 });
  await pool.query("UPDATE traveller_positions SET seen_at = CURRENT_TIMESTAMP - interval '30 seconds' WHERE user_id = $1", [otherId]);
  const recent = await travellers.recent(new Date(Date.now() - 60_000), 10);
  assert.deepEqual(recent.map(({ userId, name, stop, seals, anonymous }) => ({ userId, name, stop, seals, anonymous })), [
    { userId, name: "Renamed", stop: 14, seals: 13, anonymous: false },
    { userId: otherId, name: "Learner", stop: 2, seals: 1, anonymous: true },
  ], "A report moves the traveller; the most recently seen come first, joined to their current name.");
  assert.ok(recent[0]!.seenAt instanceof Date);
  await travellers.report(otherId, { stop: 3, seals: 2 });
  assert.equal((await travellers.recent(new Date(0), 10)).find((t) => t.userId === otherId)?.anonymous, true, "A report without a choice keeps the anonymity chosen before.");
  await pool.query("UPDATE traveller_positions SET seen_at = CURRENT_TIMESTAMP - interval '20 days' WHERE user_id = $1", [otherId]);
  assert.deepEqual((await travellers.recent(new Date(Date.now() - 14 * 86_400_000), 10)).map((t) => t.userId), [userId], "Long-quiet travellers leave the map.");
  assert.equal((await travellers.recent(new Date(0), 1)).length, 1);
  await assert.rejects(travellers.report(randomUUID(), { stop: 1, seals: 0 }), "Foreign keys reject positions for missing accounts.");
}
