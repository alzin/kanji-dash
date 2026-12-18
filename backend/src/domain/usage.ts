export const USAGE_EVENTS = [
  "first-learn",
  "first-stack",
  "first-stack-passed",
  "first-rescue",
  "first-seal",
] as const;

export type UsageEvent = typeof USAGE_EVENTS[number];
