import assert from "node:assert/strict";
import test from "node:test";
import { validateAppsScriptWebAppUrl } from "./hr-sheets-url.ts";

test("rejects Apps Script editor /home/projects URLs with actionable message", () => {
  const res = validateAppsScriptWebAppUrl(
    "https://script.google.com/home/projects/16oVjwr9RG516hnBnOqmbnl4-abc/edit",
  );
  assert.equal(res.valid, false);
  assert.match(res.reason || "", /\/home\/projects/i);
  assert.match(res.reason || "", /\/exec/);
});

test("rejects spreadsheet URLs pasted into the Apps Script Web App field", () => {
  const res = validateAppsScriptWebAppUrl(
    "https://docs.google.com/spreadsheets/d/1-VcwInwKPrZ2vhrwY6/edit",
  );
  assert.equal(res.valid, false);
  assert.match(res.reason || "", /folha Google Sheets/i);
});

test("accepts valid deployed Google Apps Script /exec Web App URLs", () => {
  const res = validateAppsScriptWebAppUrl(
    "https://script.google.com/macros/s/AKfycbx1234567890_abcdef/exec",
  );
  assert.equal(res.valid, true);
});
