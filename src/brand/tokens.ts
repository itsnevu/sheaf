/**
 * Raqio brand for the scene. The single source is src/styles/tokens.css: the scene reads the same
 * custom properties at mount, so retinting the site retints the world.
 */
export interface BrandColors {
  bg: string;
  surface: string;
  primary: string;
}

export function brandColors(): BrandColors {
  const cs = getComputedStyle(document.documentElement);
  const v = (name: string, fallback: string) => cs.getPropertyValue(name).trim() || fallback;
  return { bg: v("--electric", "#0040ff"), surface: v("--navy", "#00126b"), primary: v("--ice", "#f2f4ff") };
}

/** what the scene draws or labels, in the page's own words */
export const COPY = {
  wordmark: "RAQIO",
  /** contract names, as listed in the page's DEPLOYED. ON MAINNET. table */
  labels: ["RaqioVault", "RaqioAirdrop", "RaqioScore", "Chain 99901", "Elysium L2"],
} as const;
