export const DYES = [
  { name: "Indigo", hex: "#2b3f78" },
  { name: "Madder", hex: "#a8392f" },
  { name: "Weld", hex: "#e2b93b" },
  { name: "Bottle", hex: "#1f5a48" },
  { name: "Walnut", hex: "#6b4630" },
  { name: "Black", hex: "#1c1c20" },
] as const;
export type Dye = (typeof DYES)[number];
