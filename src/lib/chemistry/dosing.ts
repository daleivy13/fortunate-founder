// Chemical dosing math shared by the pro chemistry page and the homeowner
// water check. US imperial: gallons in, fl oz / oz / lbs out.

export type DoseKind = "chlorine" | "acid" | "soda_ash" | "bicarb";
export type DoseUrgency = "critical" | "high" | "normal";

export interface ChemInputs {
  freeChlorine:    number; // ppm
  ph:              number;
  totalAlkalinity: number; // ppm
  volumeGallons:   number;
}

export interface DoseRecommendation {
  kind:    DoseKind;
  amount:  number;                  // rounded to 0.1
  unit:    "fl oz" | "oz" | "lbs";
  reading: number;                  // the reading that triggered this dose
  urgency: DoseUrgency;
}

/** Target ranges the recommendations aim for. */
export const DOSING_TARGETS = {
  freeChlorine:    { min: 2,   max: 4   },
  ph:              { min: 7.2, max: 7.6 },
  totalAlkalinity: { min: 80,  max: 120 },
} as const;

const round1 = (n: number) => Math.round(n * 10) / 10;

/**
 * Turns raw form values into numbers. Blank or invalid fields fall back to
 * safe defaults: chlorine 0, pH 7.4, alkalinity 100, 15,000 gallons.
 */
export function parseChemInputs(vals: Record<string, string | undefined>): ChemInputs {
  return {
    freeChlorine:    parseFloat(vals.freeChlorine ?? "")    || 0,
    ph:              parseFloat(vals.ph ?? "")              || 7.4,
    totalAlkalinity: parseFloat(vals.totalAlkalinity ?? "") || 100,
    volumeGallons:   parseFloat(vals.volumeGallons ?? "")   || 15000,
  };
}

/** Returns the doses needed to bring the pool into range. Empty means balanced. */
export function calcDoses({ freeChlorine: cl, ph, totalAlkalinity: ta, volumeGallons: vol }: ChemInputs): DoseRecommendation[] {
  const f = vol / 10000;
  const out: DoseRecommendation[] = [];

  if (cl < 1.0) {
    out.push({ kind: "chlorine", amount: round1((2.0 - cl) * 8 * f), unit: "fl oz", reading: cl, urgency: cl < 0.5 ? "critical" : "high" });
  }
  if (ph > 7.6) {
    out.push({ kind: "acid", amount: round1((ph - 7.4) * 20 * f), unit: "fl oz", reading: ph, urgency: ph > 8.0 ? "high" : "normal" });
  } else if (ph < 7.2) {
    out.push({ kind: "soda_ash", amount: round1((7.4 - ph) * 15 * f), unit: "oz", reading: ph, urgency: "normal" });
  }
  if (ta < 80) {
    out.push({ kind: "bicarb", amount: round1((90 - ta) * vol * 0.0000017), unit: "lbs", reading: ta, urgency: "normal" });
  }
  return out;
}
