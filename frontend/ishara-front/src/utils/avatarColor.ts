export interface AvatarColor {
  /** Vivid color used for the avatar-fallback circle. */
  base: string;
  /** Deep, muted variant used as the camera-off tile background. */
  bg: string;
}

/**
 * Curated palette of {@link AvatarColor} pairs. Each pair has a vivid `base`
 * (for the initial circle) and a deep `bg` (for the tile background) so the
 * centered avatar/name stay legible.
 */
const AVATAR_COLORS: AvatarColor[] = [
  { base: "#6366f1", bg: "#312e81" }, // indigo
  { base: "#0ea5e9", bg: "#075985" }, // sky
  { base: "#14b8a6", bg: "#115e59" }, // teal
  { base: "#10b981", bg: "#065f46" }, // emerald
  { base: "#f59e0b", bg: "#92400e" }, // amber
  { base: "#f43f5e", bg: "#9f1239" }, // rose
  { base: "#ec4899", bg: "#9d174d" }, // pink
  { base: "#8b5cf6", bg: "#5b21b6" }, // violet
  { base: "#f97316", bg: "#9a3412" }, // orange
  { base: "#06b6d4", bg: "#155e75" }, // cyan
  { base: "#84cc16", bg: "#3f6212" }, // lime
  { base: "#d946ef", bg: "#86198f" }, // fuchsia
];

/** Deterministic 32-bit string hash (djb2-ish). */
function hashString(seed: string): number {
  let hash = 0;
  for (let i = 0; i < seed.length; i += 1) {
    hash = (hash << 5) - hash + seed.charCodeAt(i);
    hash |= 0; // force 32-bit
  }
  return Math.abs(hash);
}

/**
 * Returns a stable {@link AvatarColor} for a seed (e.g. a participant identity).
 * The same seed always maps to the same color, so a participant looks identical
 * across re-renders and on every viewer's screen.
 */
export function getAvatarColor(seed: string): AvatarColor {
  if (!seed) return AVATAR_COLORS[0];
  return AVATAR_COLORS[hashString(seed) % AVATAR_COLORS.length];
}
