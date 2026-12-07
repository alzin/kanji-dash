import type { EmailRecipient } from "../domain/email.js";

export type CampaignResult = { sent: number; skipped: number; failed: { email: string; reason: string }[]; remaining: number; stoppedEarly: boolean };

export type CampaignSteps = {
  recipients: EmailRecipient[];
  alreadySent: ReadonlySet<string>;
  deliver: (recipient: EmailRecipient) => Promise<void>;
  record: (recipient: EmailRecipient) => Promise<void>;
  max: number;
  intervalMs: number;
  sleep?: (ms: number) => Promise<void>;
  maxConsecutiveFailures?: number;
};

export async function sendCampaign(steps: CampaignSteps): Promise<CampaignResult> {
  const { recipients, alreadySent, deliver, record, max, intervalMs } = steps;
  const sleep = steps.sleep ?? ((ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)));
  const limit = steps.maxConsecutiveFailures ?? 5;
  const pending = recipients.filter((r) => !alreadySent.has(r.id));
  const result: CampaignResult = { sent: 0, skipped: recipients.length - pending.length, failed: [], remaining: pending.length, stoppedEarly: false };
  let attempts = 0, failuresInRow = 0;
  for (const recipient of pending) {
    if (result.sent >= max) break;
    if (attempts++ > 0 && intervalMs > 0) await sleep(intervalMs);
    try {
      await deliver(recipient);
    } catch (error) {
      result.failed.push({ email: recipient.email, reason: error instanceof Error ? error.message : String(error) });
      if (++failuresInRow >= limit) { result.stoppedEarly = true; break; }
      continue;
    }
    failuresInRow = 0;
    await record(recipient);
    result.sent += 1;
    result.remaining -= 1;
  }
  return result;
}
