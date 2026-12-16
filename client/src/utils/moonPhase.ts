// Moon phase for a calendar day, worked out on the device from the date alone:
// no network request, no location. Uses the main terms of the Moon's and Sun's
// motion (Meeus, "Astronomical Algorithms"), good to well under an hour for
// the moment of a phase, which is far finer than a one-day icon needs.

export type TMoonPhaseName =
  | "New moon"
  | "Waxing crescent"
  | "First quarter"
  | "Waxing gibbous"
  | "Full moon"
  | "Waning gibbous"
  | "Last quarter"
  | "Waning crescent";

export type TMoonPhase = {
  name: TMoonPhaseName;
  // Lit share of the disc at local noon, 0 (new) to 1 (full).
  illumination: number;
  // true while the lit part is growing (new → full).
  waxing: boolean;
};

const RAD = Math.PI / 180;
const DAY_MS = 86_400_000;
const J2000_MS = Date.UTC(2000, 0, 1, 12);
const normalize = (degrees: number): number => ((degrees % 360) + 360) % 360;

// Angle from the Sun to the Moon along the ecliptic, in degrees:
// 0 = new, 90 = first quarter, 180 = full, 270 = last quarter.
export const moonElongation = (date: Date): number => {
  const centuries = (date.getTime() - J2000_MS) / DAY_MS / 36525;
  const d = (297.8501921 + 445267.1114034 * centuries) * RAD; // mean elongation
  const sun = (357.5291092 + 35999.0502909 * centuries) * RAD; // Sun's mean anomaly
  const moon = (134.9633964 + 477198.8675055 * centuries) * RAD; // Moon's mean anomaly
  const latitude = (93.272095 + 483202.0175233 * centuries) * RAD; // Moon's argument of latitude

  return normalize(
    d / RAD +
      6.289 * Math.sin(moon) -
      2.101 * Math.sin(sun) +
      1.274 * Math.sin(2 * d - moon) +
      0.658 * Math.sin(2 * d) +
      0.214 * Math.sin(2 * moon) -
      0.114 * Math.sin(2 * latitude) -
      0.02 * Math.sin(2 * sun)
  );
};

const PRINCIPAL: { angle: number; name: TMoonPhaseName }[] = [
  { angle: 0, name: "New moon" },
  { angle: 90, name: "First quarter" },
  { angle: 180, name: "Full moon" },
  { angle: 270, name: "Last quarter" },
];

const BETWEEN: TMoonPhaseName[] = ["Waxing crescent", "Waxing gibbous", "Waning gibbous", "Waning crescent"];

// `day` is any moment of the local calendar day wanted. The four main phases
// are named on the day their exact moment falls in local time, as printed
// calendars do; every other day gets the phase in between.
export const moonPhaseForDay = (day: Date): TMoonPhase => {
  const start = new Date(day.getFullYear(), day.getMonth(), day.getDate());
  const end = new Date(day.getFullYear(), day.getMonth(), day.getDate() + 1);
  const noon = new Date(day.getFullYear(), day.getMonth(), day.getDate(), 12);

  const atStart = moonElongation(start);
  // The Moon gains about 12° on the Sun per day; unwrap the 360 → 0 step.
  const gained = normalize(moonElongation(end) - atStart);
  const atNoon = moonElongation(noon);

  const principal = PRINCIPAL.find(({ angle }) => normalize(angle - atStart) < gained);
  return {
    name: principal?.name ?? BETWEEN[Math.floor(atNoon / 90)],
    illumination: (1 - Math.cos(atNoon * RAD)) / 2,
    waxing: atNoon < 180,
  };
};

// SVG path of the lit part of a moon disc centred on (centre, centre), as seen
// from the northern hemisphere: lit on the right while waxing. Empty when the
// lit sliver is too thin to draw.
export const moonLitPath = (illumination: number, waxing: boolean, centre: number, radius: number): string => {
  const lit = Math.min(1, Math.max(0, illumination));
  if (lit < 0.02) return "";
  const top = `${centre},${centre - radius}`;
  const bottom = `${centre},${centre + radius}`;
  if (lit > 0.98) return `M${top}A${radius},${radius} 0 1 1 ${bottom}A${radius},${radius} 0 1 1 ${top}Z`;

  // The edge of the shadow is half an ellipse whose width shrinks to nothing
  // at the quarters.
  const edge = (Math.abs(1 - 2 * lit) * radius).toFixed(3);
  const limbSweep = waxing ? 1 : 0;
  // Crescent: the shadow edge bows towards the lit limb. Gibbous: away from it.
  const edgeSweep = lit < 0.5 ? 1 - limbSweep : limbSweep;
  return `M${top}A${radius},${radius} 0 0 ${limbSweep} ${bottom}A${edge},${radius} 0 0 ${edgeSweep} ${top}Z`;
};
