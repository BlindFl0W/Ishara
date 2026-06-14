/**
 * Tracks meeting codes the user navigated into *within the current document* (a client-side
 * route change from the green room). Used to distinguish a fresh in-app join — which carries
 * a valid LiveKit token in `location.state` — from a page reload or a direct/deep-link load.
 *
 * The set lives in module memory, so it survives client-side navigations but is wiped by a
 * full page reload. On reload, BrowserRouter still restores the (now stale) token from
 * history.state, so the token alone can't tell the two apart; this marker can.
 *
 * Reads are non-destructive so React StrictMode's double-mount (dev) stays consistent.
 */
const freshNavigations = new Set<string>();

export function markFreshMeetingNavigation(meetingCode: string): void {
  freshNavigations.add(meetingCode);
}

export function consumeFreshMeetingNavigation(meetingCode: string): boolean {
  return freshNavigations.has(meetingCode);
}
