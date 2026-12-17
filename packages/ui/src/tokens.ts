export const BRAND_COLORS = {
  surfaceBase: '#120C09',
  surfaceElevated: '#18100C',
  surfaceCard: '#1E140F',
  inkPrimary: '#F5ECE2',
  inkMuted: '#C4B2A2',
  inkOnAccent: '#1A100A',
  inkParchment: '#1E130D',
  inkParchmentMuted: '#594336',
  caramelAccent: '#D9A66C',
  caramelHover: '#E8C79F',
  caramelRoasted: '#7C4A1D',
  parchmentGround: '#EFE5D8',
  parchmentCard: '#F8F2EA',
  adminStage: '#ECE5DD',
  adminEspresso: '#2E1F17',
  feltAvailable: '#5EB585',
} as const;

export const BRAND_FONTS = {
  display: '"Cormorant Garamond", Georgia, serif',
  sans: '"Plus Jakarta Sans", system-ui, -apple-system, sans-serif',
  mono: 'ui-monospace, SFMono-Regular, Menlo, monospace',
} as const;

export const MOTION_EASE = {
  editorial: [0.22, 1, 0.36, 1] as const,
  silky: [0.16, 1, 0.3, 1] as const,
  rise: [0.2, 0.8, 0.2, 1] as const,
} as const;

export const SPRING_SNAPPY = {
  type: 'spring' as const,
  stiffness: 420,
  damping: 32,
};
