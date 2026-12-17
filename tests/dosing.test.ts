import { test } from "node:test";
import assert from "node:assert/strict";
import { calcDoses, parseChemInputs } from "@/lib/chemistry/dosing";

const balanced = { freeChlorine: 3, ph: 7.4, totalAlkalinity: 100, volumeGallons: 15000 };

test("a balanced pool needs no chemicals", () => {
  assert.deepEqual(calcDoses(balanced), []);
});

test("low chlorine gets liquid chlorine, scaled to pool size", () => {
  const [dose] = calcDoses({ ...balanced, freeChlorine: 0.8 });
  assert.equal(dose.kind, "chlorine");
  assert.equal(dose.unit, "fl oz");
  assert.equal(dose.amount, 14.4); // (2.0 - 0.8) * 8 * 1.5
  assert.equal(dose.urgency, "high");

  const [big] = calcDoses({ ...balanced, freeChlorine: 0.8, volumeGallons: 30000 });
  assert.equal(big.amount, 28.8, "twice the water needs twice the chlorine");
});

test("chlorine under 0.5 ppm is critical", () => {
  assert.equal(calcDoses({ ...balanced, freeChlorine: 0.2 })[0].urgency, "critical");
});

test("chlorine at 1.0 ppm or above is left alone", () => {
  assert.deepEqual(calcDoses({ ...balanced, freeChlorine: 1.0 }), []);
});

test("high pH gets muriatic acid, very high pH is high urgency", () => {
  const [dose] = calcDoses({ ...balanced, ph: 7.8 });
  assert.equal(dose.kind, "acid");
  assert.equal(dose.amount, 12); // (7.8 - 7.4) * 20 * 1.5
  assert.equal(dose.urgency, "normal");
  assert.equal(calcDoses({ ...balanced, ph: 8.4 })[0].urgency, "high");
});

test("low pH gets soda ash by weight", () => {
  const [dose] = calcDoses({ ...balanced, ph: 7.0 });
  assert.equal(dose.kind, "soda_ash");
  assert.equal(dose.unit, "oz");
  assert.equal(dose.amount, 9); // (7.4 - 7.0) * 15 * 1.5
});

test("pH inside 7.2–7.6 needs nothing", () => {
  for (const ph of [7.2, 7.4, 7.6]) assert.deepEqual(calcDoses({ ...balanced, ph }), [], `pH ${ph}`);
});

test("low alkalinity gets baking soda in pounds", () => {
  const [dose] = calcDoses({ ...balanced, totalAlkalinity: 60 });
  assert.equal(dose.kind, "bicarb");
  assert.equal(dose.unit, "lbs");
  assert.equal(dose.amount, 0.8); // (90 - 60) * 15000 * 0.0000017 = 0.765
});

test("several problems at once give one dose each, in a stable order", () => {
  const kinds = calcDoses({ freeChlorine: 0.3, ph: 8.2, totalAlkalinity: 50, volumeGallons: 20000 }).map(d => d.kind);
  assert.deepEqual(kinds, ["chlorine", "acid", "bicarb"]);
});

test("blank or junk form values fall back to safe defaults", () => {
  assert.deepEqual(parseChemInputs({}), { freeChlorine: 0, ph: 7.4, totalAlkalinity: 100, volumeGallons: 15000 });
  assert.deepEqual(parseChemInputs({ freeChlorine: "abc", ph: "", totalAlkalinity: "90", volumeGallons: "20000" }),
    { freeChlorine: 0, ph: 7.4, totalAlkalinity: 90, volumeGallons: 20000 });
});
