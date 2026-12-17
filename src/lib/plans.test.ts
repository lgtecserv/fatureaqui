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

test("Enterprise plan (5.000 MT) unlocks Stock & Warehouses, inherits Business/Pro, and blocks downgrade", () => {
  const now = new Date("2026-12-17T12:00:00Z");
  const company = { id: "c1", user_id: "u1", created_at: "2026-01-01T00:00:00Z" };
  const settings = { trial_days: 7, pro_price: 599, business_price: 1500, enterprise_price: 5000 };

  const businessSub = {
    plan_type: "business",
    status: "ativo",
    valid_until: "2027-01-17T12:00:00Z",
    has_ever_activated_business: true,
  };
  const bizAccess = computePlanAccess(company, businessSub, settings, now);
  assert.equal(bizAccess.hasBusinessAccess, true);
  assert.equal(bizAccess.hasEnterpriseAccess, false);
  assert.equal(bizAccess.enterprisePrice, 5000);
  assert.equal(bizAccess.canUpgradeToEnterprise, true);

  const enterpriseSub = {
    plan_type: "enterprise",
    status: "ativo",
    valid_until: "2027-01-17T12:00:00Z",
    has_ever_activated_enterprise: true,
  };
  const entAccess = computePlanAccess(company, enterpriseSub, settings, now);
  assert.equal(entAccess.effectivePlan, "enterprise");
  assert.equal(entAccess.hasEnterpriseAccess, true);
  assert.equal(entAccess.hasBusinessAccess, true);
  assert.equal(entAccess.isProOrHigher, true);
  assert.equal(entAccess.canSelectProPlan, false);
  assert.equal(entAccess.canSelectBusinessPlan, false);
  assert.equal(entAccess.hasBusinessModule("stock_warehouses"), true);
});
