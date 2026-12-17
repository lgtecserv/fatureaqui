import assert from "node:assert/strict";
import test from "node:test";
import { computePlanAccess } from "./plans.ts";

test("preserves 30-day free trial for legacy companies when global trial_days is 7", () => {
  const now = new Date("2026-12-17T12:00:00Z");
  const legacyCompany = {
    id: "comp-old",
    user_id: "user-old",
    created_at: "2026-12-01T12:00:00Z", // 16 days ago
    trial_days_override: 30,
  };
  const newCompany = {
    id: "comp-new",
    user_id: "user-new",
    created_at: "2026-12-01T12:00:00Z", // 16 days ago
    trial_days_override: 7,
  };
  const settings = { trial_days: 7, pro_price: 599, business_price: 1500 };

  const legacyAccess = computePlanAccess(legacyCompany, null, settings, now);
  assert.equal(legacyAccess.trialDays, 30);
  assert.equal(legacyAccess.isTrialActive, true);
  assert.equal(legacyAccess.isExpired, false);
  assert.equal(legacyAccess.daysLeft, 14);

  const newAccess = computePlanAccess(newCompany, null, settings, now);
  assert.equal(newAccess.trialDays, 7);
  assert.equal(newAccess.isTrialActive, false);
  assert.equal(newAccess.isExpired, true);
});
