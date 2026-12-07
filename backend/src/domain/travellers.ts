export const ONLINE_MS = 2 * 60_000;
export const RECENT_DAYS = 14;
export const MAX_TRAVELLERS = 150;

export type TravellerReport = { stop: number; seals: number; anonymous?: boolean };

export type TravellerRow = { userId: string; name: string; stop: number; seals: number; anonymous: boolean; seenAt: Date };

export type PublicTraveller = { id: string; name: string | null; stop: number; seals: number; online: boolean };

export function mapName(name: string): string | null {
  const first = name.trim().split(/\s+/)[0] ?? "";
  if (!first || first.includes("@")) return null;
  return [...first].slice(0, 12).join("");
}
