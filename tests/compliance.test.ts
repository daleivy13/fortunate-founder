import { test } from "node:test";
import assert from "node:assert/strict";
import { classifyReading, classifyAllReadings } from "@/lib/compliance/classifier";
import { getPenaltyForDay, getNextReward } from "@/lib/compliance/penalties";

test("free chlorine bands", () => {
  assert.equal(classifyReading("freeChlorine", 4), "optimal");
  assert.equal(classifyReading("freeChlorine", 2), "acceptable");
  assert.equal(classifyReading("freeChlorine", 6), "acceptable");
  assert.equal(classifyReading("freeChlorine", 1.5), "warning_low");
  assert.equal(classifyReading("freeChlorine", 7), "warning_high");
  assert.equal(classifyReading("freeChlorine", 0.5), "out_of_compliance");
  assert.equal(classifyReading("freeChlorine", 9), "out_of_compliance");
});

test("pH bands", () => {
  assert.equal(classifyReading("ph", 7.5), "optimal");
  assert.equal(classifyReading("ph", 7.2), "acceptable");
  assert.equal(classifyReading("ph", 7.0), "warning_low");
  assert.equal(classifyReading("ph", 8.0), "warning_high");
  assert.equal(classifyReading("ph", 6.5), "out_of_compliance");
  assert.equal(classifyReading("ph", 8.5), "out_of_compliance");
});

test("alkalinity bands", () => {
  assert.equal(classifyReading("alkalinity", 100), "optimal");
  assert.equal(classifyReading("alkalinity", 150), "acceptable");
  assert.equal(classifyReading("alkalinity", 50), "warning_low");
  assert.equal(classifyReading("alkalinity", 200), "warning_high");
  assert.equal(classifyReading("alkalinity", 30), "out_of_compliance");
});

test("the worst reading decides the pool's status, with direction", () => {
  const { worstStatus, details } = classifyAllReadings({ freeChlorine: 4, ph: 8.5, alkalinity: 100 });
  assert.equal(worstStatus, "out_of_compliance");
  assert.deepEqual(details.find(d => d.parameter === "ph"), { status: "out_of_compliance", parameter: "ph", value: 8.5, direction: "high" });
});

test("missing readings are skipped, not treated as zero", () => {
  const { worstStatus, details } = classifyAllReadings({ ph: 7.5 });
  assert.equal(worstStatus, "optimal");
  assert.equal(details.length, 1);
});

test("penalties escalate with consecutive warning days", () => {
  assert.equal(getPenaltyForDay(1).level, "notification");
  assert.equal(getPenaltyForDay(4).level, "tier_reduced");
  assert.equal(getPenaltyForDay(8).level, "deductible_doubled");
  assert.equal(getPenaltyForDay(11).level, "exclusions_active");
  assert.equal(getPenaltyForDay(14).level, "suspended");
});

test("next reward counts down, and runs out after a year", () => {
  assert.deepEqual(getNextReward(10), { days: 14, reward: "$25 chemicals credit", daysLeft: 4 });
  assert.equal(getNextReward(14)?.days, 30);
  assert.equal(getNextReward(365), null);
});
