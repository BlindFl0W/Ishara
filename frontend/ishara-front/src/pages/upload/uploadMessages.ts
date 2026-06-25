/**
 * User-facing message helpers for the upload flow.
 */

/** Maps raw worker/backend error text to a calm, user-facing message. */
export function friendlyError(message: string | null | undefined): string {
  const fallback = 'Something went wrong while translating. Please try again.';
  if (!message) return fallback;
  const m = message.toLowerCase();
  if (m.includes('timed out') || m.includes('time limit')) {
    return 'The translation took too long and was stopped. Try a shorter clip and try again.';
  }
  if (m.includes('not found in storage') || m.includes('did not complete')) {
    return "Your upload didn't finish. Please re-select the video and try again.";
  }
  return fallback;
}
