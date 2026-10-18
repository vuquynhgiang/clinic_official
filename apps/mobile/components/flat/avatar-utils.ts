export type AvatarPalette = { bg: string; text: string };

const PALETTES: AvatarPalette[] = [
  { bg: "#EFF6FF", text: "#2563EB" },
  { bg: "#F0FDF4", text: "#16A34A" },
  { bg: "#FAF5FF", text: "#7C3AED" },
  { bg: "#FFF7ED", text: "#EA580C" },
  { bg: "#FEF3C7", text: "#D97706" },
  { bg: "#FFF1F2", text: "#E11D48" },
  { bg: "#F0FDFA", text: "#0D9488" },
];

/** Màu avatar ổn định theo tên (cổng từ homecare). */
export function getAvatarColors(name?: string): AvatarPalette {
  if (!name) return PALETTES[0];
  let hash = 0;
  for (let i = 0; i < name.length; i++) hash = name.charCodeAt(i) + ((hash << 5) - hash);
  return PALETTES[Math.abs(hash) % PALETTES.length];
}

export function getInitials(name?: string): string {
  const trimmed = name?.trim();
  if (!trimmed) return "";
  const parts = trimmed.split(/\s+/);
  if (parts.length === 1) return parts[0].charAt(0).toUpperCase();
  return `${parts[0].charAt(0)}${parts[parts.length - 1].charAt(0)}`.toUpperCase();
}
