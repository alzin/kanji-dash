import type { GoogleIdentity, ProgressSnapshot, SaveData, User } from "../domain/models.js";
import type { PushTarget, ReminderMessage, ReminderRegistration, ReminderSubscription } from "../domain/reminders.js";
import type { TravellerReport, TravellerRow } from "../domain/travellers.js";
import type { EmailRecipient } from "../domain/email.js";
import type { UsageEvent } from "../domain/usage.js";

export interface UserRepository {
  upsertGoogle(identity: GoogleIdentity): Promise<User>;
}

export type SessionRecord = { user: User; csrfToken: string; expiresAt: Date };

export interface SessionRepository {
  create(session: { tokenHash: string; userId: string; csrfToken: string; expiresAt: Date }): Promise<void>;
  find(tokenHash: string): Promise<SessionRecord | null>;
  delete(tokenHash: string): Promise<void>;
}

export interface ProgressRepository {
  get(userId: string): Promise<ProgressSnapshot>;
  save(userId: string, save: SaveData, expectedVersion: number): Promise<ProgressSnapshot | null>;
}

export interface TravellerRepository {
  report(userId: string, report: TravellerReport): Promise<void>;
  recent(since: Date, limit: number): Promise<TravellerRow[]>;
}

export interface EmailPreferenceRepository {
  optedOut(userId: string): Promise<boolean | null>;
  setOptedOut(userId: string, optedOut: boolean): Promise<void>;
  optOutByToken(token: string): Promise<boolean>;
  recipients(): Promise<EmailRecipient[]>;
}

export interface ReminderRepository {
  save(registration: ReminderRegistration): Promise<void>;
  remove(endpoint: string): Promise<void>;
  candidates(): Promise<ReminderSubscription[]>;
  claim(endpoint: string, day: string): Promise<boolean>;
  release(endpoint: string, day: string, previous: string | null): Promise<void>;
  markRejected(endpoint: string, day: string): Promise<void>;
  markDelivered(endpoint: string): Promise<void>;
}

export type PushResult = "sent" | "gone" | "rejected" | "failed";

export interface PushSender {
  send(target: PushTarget, message: ReminderMessage): Promise<PushResult>;
}

export interface UsageRepository {
  increment(day: string, event: UsageEvent): Promise<void>;
}
