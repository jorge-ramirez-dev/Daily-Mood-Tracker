export const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"] as const;

// Colours are CSS custom properties, defined per theme in App.css, so a mood
// keeps a readable colour on both the light and the dark surface. `ink` is the
// text colour to put on top of the solid fill.
export const MOODS = [
  { key: "Great", color: "var(--mood-great)", ink: "var(--mood-great-ink)" },
  { key: "Good", color: "var(--mood-good)", ink: "var(--mood-good-ink)" },
  { key: "Okay", color: "var(--mood-okay)", ink: "var(--mood-okay-ink)" },
  { key: "Bad", color: "var(--mood-bad)", ink: "var(--mood-bad-ink)" },
  { key: "Awful", color: "var(--mood-awful)", ink: "var(--mood-awful-ink)" },
] as const;
export type TMonthLabel = (typeof MONTHS)[number];

export type TMoodKey = (typeof MOODS)[number]["key"];
export type TMoodConfig = (typeof MOODS)[number];
