import { AppError } from "../domain/errors.js";
import { isEmailToken } from "../domain/email.js";
import type { EmailPreferenceRepository } from "./ports.js";

export function parseEmailPreference(value: unknown): boolean {
  if (!value || typeof value !== "object" || Array.isArray(value)) invalid();
  const body = value as Record<string, unknown>;
  if (Object.keys(body).some((k) => k !== "subscribed") || typeof body["subscribed"] !== "boolean") invalid();
  return body["subscribed"];
}

function invalid(): never {
  throw new AppError("INVALID_REQUEST", "Provide subscribed as true or false.", 400);
}

export class EmailPreferenceService {
  constructor(private readonly repository: EmailPreferenceRepository) {}

  async get(userId: string): Promise<{ subscribed: boolean }> {
    const optedOut = await this.repository.optedOut(userId);
    if (optedOut === null) throw new AppError("UNAUTHENTICATED", "Sign in with Google to change email settings.", 401);
    return { subscribed: !optedOut };
  }

  async set(userId: string, value: unknown): Promise<{ subscribed: boolean }> {
    const subscribed = parseEmailPreference(value);
    await this.repository.setOptedOut(userId, !subscribed);
    return { subscribed };
  }

  /** True when the link matched an account, which is now opted out. */
  async unsubscribe(token: unknown): Promise<boolean> {
    return isEmailToken(token) && this.repository.optOutByToken(token.toLowerCase());
  }
}
