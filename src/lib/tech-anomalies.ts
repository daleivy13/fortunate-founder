// Tech anomaly detection: flags technicians whose chemistry readings or stop
// durations drift from what the data says is normal.

import { db } from "@/backend/db";
import { chemistryReadings, employees, routeStops, routes } from "@/backend/db/schema";
import { and, eq, gte, inArray, isNotNull } from "drizzle-orm";

export interface AnomalyResult {
  detected: boolean;
  severity: "low" | "medium" | "high";
  description: string;
}

const DAY_MS = 24 * 60 * 60 * 1000;

/** Window of the tech's own activity that gets checked. */
const REVIEW_WINDOW_DAYS = 30;
/** Window used to build each pool's baseline. */
const BASELINE_WINDOW_DAYS = 180;
/** A pool needs this many other readings before we trust its baseline. */
const MIN_BASELINE_READINGS = 5;
/** Below this many tested values / stops, there is too little data to judge. */
const MIN_SAMPLES = 5;

/**
 * Parameters compared against pool baselines. `minStd` stops a very stable pool
 * (σ ≈ 0) from flagging readings that are only trivially different.
 */
const CHEM_PARAMS = [
  { key: "freeChlorine", label: "free chlorine", minStd: 0.5 },
  { key: "ph", label: "pH", minStd: 0.1 },
  { key: "totalAlkalinity", label: "total alkalinity", minStd: 10 },
  { key: "cyanuricAcid", label: "cyanuric acid", minStd: 10 },
] as const;

type ChemKey = (typeof CHEM_PARAMS)[number]["key"];

const SHORT_STOP_MIN = 15;
const LONG_STOP_MIN = 90;

const ok = (description: string): AnomalyResult => ({ detected: false, severity: "low", description });

async function getTechUserId(employeeId: number): Promise<string | null> {
  const [row] = await db
    .select({ userId: employees.userId })
    .from(employees)
    .where(eq(employees.id, employeeId))
    .limit(1);
  return row?.userId ?? null;
}

function meanStd(values: number[]): { mean: number; std: number } {
  const mean = values.reduce((s, v) => s + v, 0) / values.length;
  const variance = values.reduce((s, v) => s + (v - mean) ** 2, 0) / values.length;
  return { mean, std: Math.sqrt(variance) };
}

/**
 * Compares each reading the tech took in the last 30 days against that pool's
 * baseline (all other readings on the pool in the last 180 days, from any tech).
 * A value more than 2σ from the pool mean is an outlier. About 5% of values
 * land there by chance, so we only flag when the tech's outlier rate is well
 * above that.
 */
export async function detectChemistryAnomalies(employeeId: number): Promise<AnomalyResult> {
  const techId = await getTechUserId(employeeId);
  if (!techId) return ok("Employee has no linked user account, so no readings can be attributed");

  const now = Date.now();
  const reviewSince = new Date(now - REVIEW_WINDOW_DAYS * DAY_MS);
  const baselineSince = new Date(now - BASELINE_WINDOW_DAYS * DAY_MS);

  const techReadings = await db
    .select()
    .from(chemistryReadings)
    .where(and(eq(chemistryReadings.techId, techId), gte(chemistryReadings.recordedAt, reviewSince)));

  if (techReadings.length === 0) return ok(`No chemistry readings in the last ${REVIEW_WINDOW_DAYS} days`);

  const poolIds = Array.from(new Set(techReadings.map((r) => r.poolId)));
  const poolReadings = await db
    .select()
    .from(chemistryReadings)
    .where(and(inArray(chemistryReadings.poolId, poolIds), gte(chemistryReadings.recordedAt, baselineSince)));

  const byPool = new Map<number, typeof poolReadings>();
  for (const r of poolReadings) {
    const list = byPool.get(r.poolId) ?? [];
    list.push(r);
    byPool.set(r.poolId, list);
  }

  let tested = 0;
  let outliers = 0;
  const outliersByParam = new Map<string, number>();

  for (const reading of techReadings) {
    const others = (byPool.get(reading.poolId) ?? []).filter((r) => r.id !== reading.id);
    for (const param of CHEM_PARAMS) {
      const value = reading[param.key as ChemKey];
      if (value == null) continue;
      const baseline = others.map((r) => r[param.key as ChemKey]).filter((v): v is number => v != null);
      if (baseline.length < MIN_BASELINE_READINGS) continue;

      const { mean, std } = meanStd(baseline);
      tested++;
      if (Math.abs(value - mean) > 2 * Math.max(std, param.minStd)) {
        outliers++;
        outliersByParam.set(param.label, (outliersByParam.get(param.label) ?? 0) + 1);
      }
    }
  }

  if (tested < MIN_SAMPLES) {
    return ok(`Not enough pool history to judge yet (${tested} comparable values)`);
  }

  const rate = outliers / tested;
  const pct = Math.round(rate * 100);
  const summary = `${outliers} of ${tested} values (${pct}%) fell outside ±2σ of the pool's baseline`;

  if (rate < 0.15) return ok(`Chemistry readings within normal variance: ${summary}`);

  const worst = Array.from(outliersByParam.entries())
    .sort((a, b) => b[1] - a[1])
    .map(([label, n]) => `${label} ×${n}`)
    .join(", ");

  return {
    detected: true,
    severity: rate >= 0.4 ? "high" : rate >= 0.25 ? "medium" : "low",
    description: `${summary} over ${techReadings.length} readings in the last ${REVIEW_WINDOW_DAYS} days (${worst})`,
  };
}

/**
 * Looks at timed route stops (arrived → completed) on the tech's routes in the
 * last 30 days. Flags a tech whose typical stop is under 15 min (possible
 * skipped work) or over 90 min (possible problem on site or idle time).
 */
export async function detectServiceTimeAnomalies(employeeId: number): Promise<AnomalyResult> {
  const techId = await getTechUserId(employeeId);
  if (!techId) return ok("Employee has no linked user account, so no stops can be attributed");

  const since = new Date(Date.now() - REVIEW_WINDOW_DAYS * DAY_MS);

  const stops = await db
    .select({ arrivedAt: routeStops.arrivedAt, completedAt: routeStops.completedAt })
    .from(routeStops)
    .innerJoin(routes, eq(routeStops.routeId, routes.id))
    .where(
      and(
        eq(routes.techId, techId),
        isNotNull(routeStops.arrivedAt),
        isNotNull(routeStops.completedAt),
        gte(routeStops.completedAt, since),
      ),
    );

  const minutes = stops
    .map((s) => (s.completedAt!.getTime() - s.arrivedAt!.getTime()) / 60000)
    .filter((m) => m >= 0 && m < 12 * 60); // drop clock errors and stops left open overnight

  if (minutes.length < MIN_SAMPLES) {
    return ok(`Not enough timed stops to judge yet (${minutes.length} in the last ${REVIEW_WINDOW_DAYS} days)`);
  }

  const sorted = [...minutes].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  const median = sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
  const shortShare = minutes.filter((m) => m < SHORT_STOP_MIN).length / minutes.length;
  const longShare = minutes.filter((m) => m > LONG_STOP_MIN).length / minutes.length;
  const base = `median stop ${Math.round(median)} min across ${minutes.length} stops`;

  // "Consistently" short/long: the median is past the threshold, or at least half the stops are.
  if (median < SHORT_STOP_MIN || shortShare >= 0.5) {
    return {
      detected: true,
      severity: median < 8 || shortShare >= 0.75 ? "high" : median < 12 ? "medium" : "low",
      description: `Stops are consistently short, possible skipped work: ${base}, ${Math.round(shortShare * 100)}% under ${SHORT_STOP_MIN} min`,
    };
  }

  if (median > LONG_STOP_MIN || longShare >= 0.5) {
    return {
      detected: true,
      severity: median > 150 ? "high" : median > 120 ? "medium" : "low",
      description: `Stops are consistently long, possible on-site issues: ${base}, ${Math.round(longShare * 100)}% over ${LONG_STOP_MIN} min`,
    };
  }

  return ok(`Service durations within expected range: ${base}`);
}

export async function runAllAnomalyChecks(employeeId: number): Promise<{
  chemistry: AnomalyResult;
  serviceTime: AnomalyResult;
  flagged: boolean;
}> {
  const [chemistry, serviceTime] = await Promise.all([
    detectChemistryAnomalies(employeeId),
    detectServiceTimeAnomalies(employeeId),
  ]);
  return {
    chemistry,
    serviceTime,
    flagged: chemistry.detected || serviceTime.detected,
  };
}
