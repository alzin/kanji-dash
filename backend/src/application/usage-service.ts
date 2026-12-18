import { AppError } from "../domain/errors.js";
import { USAGE_EVENTS, type UsageEvent } from "../domain/usage.js";
import type { UsageRepository } from "./ports.js";

export function parseUsageEvent(value: unknown): UsageEvent {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new AppError("INVALID_USAGE", "Provide one usage event.", 400);
  const body = value as Record<string, unknown>;
  const event = USAGE_EVENTS.find((name) => name === body["event"]);
  if (Object.keys(body).length !== 1 || !event) throw new AppError("INVALID_USAGE", "Unknown usage event.", 400);
  return event;
}

export class UsageService {
  constructor(
    private readonly repository: UsageRepository,
    private readonly now: () => Date = () => new Date(),
  ) {}

  async count(value: unknown): Promise<void> {
    const event = parseUsageEvent(value);
    await this.repository.increment(this.now().toISOString().slice(0, 10), event);
  }
}
