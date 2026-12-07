import { useEffect, useSyncExternalStore } from "react";
import { request, sendAsUser, useAccount } from "./account";

/** Announcement emails (news, new levels). Daily reminders are a separate, push-only setting. */
type EmailState = { subscribed: boolean | null; busy: boolean; failed: boolean; user: string | null };

let state: EmailState = { subscribed: null, busy: false, failed: false, user: null };
const listeners = new Set<() => void>();

function update(patch: Partial<EmailState>) {
  state = { ...state, ...patch };
  listeners.forEach((listener) => listener());
}

/** The signed-in learner's setting, loaded once their session is usable; null until then. */
export function useEmailPreference(): EmailState {
  const account = useAccount();
  const user = account.user?.id ?? null;
  const ready = !!user && account.phase !== "checking" && account.phase !== "loading";
  useEffect(() => {
    if (!ready) { if (!user) update({ subscribed: null, user: null, failed: false }); return; }
    if (state.user === user && state.subscribed !== null) return;
    update({ user, subscribed: null, failed: false });
    request<{ subscribed: boolean }>("/account/emails")
      .then((body) => { if (state.user === user) update({ subscribed: body.subscribed }); })
      .catch(() => { if (state.user === user) update({ failed: true }); });
  }, [ready, user]);
  return useSyncExternalStore((listener) => { listeners.add(listener); return () => listeners.delete(listener); }, () => state, () => state);
}

export async function setEmailSubscribed(subscribed: boolean) {
  const previous = state.subscribed;
  update({ subscribed, busy: true, failed: false });
  try {
    if (!(await sendAsUser("/account/emails", "PUT", { subscribed }))) update({ subscribed: previous });
  } catch { update({ subscribed: previous, failed: true }); }
  update({ busy: false });
}
