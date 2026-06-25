import { useCallback, useEffect, useState } from 'react';

/**
 * Tracks the verification-code resend cooldown for a given email.
 *
 * The countdown is anchored to a deadline persisted in localStorage (set from the
 * server-provided `resendInSeconds`), so it survives page reloads and stays aligned with the
 * backend's Redis TTL. The remaining time is always recomputed from the stored timestamp,
 * which avoids drift when the tab is backgrounded (where setInterval is throttled).
 */
const keyFor = (email: string, namespace: string = 'otp') => `${namespace}ResendAt:${email}`;

function remainingFromStorage(email: string, namespace?: string): number {
  if (!email) return 0;
  const raw = localStorage.getItem(keyFor(email, namespace));
  if (!raw) return 0;
  const until = Number(raw);
  if (!Number.isFinite(until)) return 0;
  return Math.max(0, Math.ceil((until - Date.now()) / 1000));
}

export function useResendCooldown(email: string, namespace: string = 'otp') {
  const [cooldown, setCooldown] = useState(() => remainingFromStorage(email, namespace));

  // Recompute if the email becomes available after the first render.
  useEffect(() => {
    setCooldown(remainingFromStorage(email, namespace));
  }, [email, namespace]);

  // Tick while a cooldown is active, recomputing from the stored deadline each second.
  useEffect(() => {
    if (cooldown <= 0) return;
    const recompute = () => setCooldown(remainingFromStorage(email, namespace));
    const id = window.setInterval(recompute, 1000);
    document.addEventListener('visibilitychange', recompute);
    return () => {
      window.clearInterval(id);
      document.removeEventListener('visibilitychange', recompute);
    };
  }, [cooldown, email, namespace]);

  const startCooldown = useCallback((seconds: number) => {
    if (!email || seconds <= 0) return;
    localStorage.setItem(keyFor(email, namespace), String(Date.now() + seconds * 1000));
    setCooldown(seconds);
  }, [email, namespace]);

  const clearCooldown = useCallback(() => {
    if (email) localStorage.removeItem(keyFor(email, namespace));
    setCooldown(0);
  }, [email, namespace]);

  return { cooldown, startCooldown, clearCooldown };
}
