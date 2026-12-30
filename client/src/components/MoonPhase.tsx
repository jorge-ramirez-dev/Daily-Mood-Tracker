import { useMemo } from "react";
import { moonLitPath, moonPhaseForDay } from "../utils/moonPhase";

type TProps = { date: Date };

const SIZE = 16;
const CENTRE = SIZE / 2;
const RADIUS = 6.5;

// A small moon for the selected day, drawn from the computed phase. It takes
// its colour from the surrounding text.
export const MoonPhase = ({ date }: TProps) => {
  const phase = useMemo(() => moonPhaseForDay(date), [date]);
  const label = `${phase.name}, ${Math.round(phase.illumination * 100)}% lit`;
  const lit = moonLitPath(phase.illumination, phase.waxing, CENTRE, RADIUS);

  // The full moon stands out in white; every other day takes the text colour.
  const isFull = phase.name === "Full moon";

  return (
    <p className="selector__moon">
      <svg
        className={`selector__moon-icon${isFull ? " selector__moon-icon--full" : ""}`}
        width={SIZE}
        height={SIZE}
        viewBox={`0 0 ${SIZE} ${SIZE}`}
        role="img"
        aria-label={label}
      >
        <title>{label}</title>
        {isFull ? (
          <circle className="selector__moon-full" cx={CENTRE} cy={CENTRE} r={RADIUS} />
        ) : (
          <>
            <circle cx={CENTRE} cy={CENTRE} r={RADIUS} fill="none" stroke="currentColor" strokeOpacity="0.45" strokeWidth="1" />
            {lit && <path d={lit} fill="currentColor" />}
          </>
        )}
      </svg>
    </p>
  );
};
