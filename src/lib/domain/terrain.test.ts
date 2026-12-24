/* Tests des remontées terrain. Lancer : node --test src/lib/domain/terrain.test.ts */
import { test } from "node:test";
import assert from "node:assert/strict";
import { matches, remaining, sortDesk, when, type FieldReport } from "./terrain.ts";

const now = Date.parse("2026-12-23T09:00:00Z"); // 10 h à Paris
const rep = (p: Partial<FieldReport>) => ({ urgent: false, status: "new", created_at: "2026-12-23T08:00:00Z", ...p }) as FieldReport;

test("heures affichées à l'heure de Paris", () => {
  assert.equal(when("2026-12-23T07:05:00Z", now), "8 h 05");
  assert.equal(when("2026-12-22T23:30:00Z", now), "0 h 30");
  assert.equal(when("2026-12-22T09:00:00Z", now), "hier 10 h 00");
  assert.match(when("2026-12-21T09:00:00Z", now), /lun\. 21 déc/);
});
test("délai : seulement pour un urgent pas encore pris en charge", () => {
  assert.equal(remaining(rep({ urgent: true, created_at: "2026-12-23T08:15:00Z" }), 60, now), 15);
  assert.equal(remaining(rep({ urgent: true, status: "seen", created_at: "2026-12-23T07:50:00Z" }), 60, now), -10);
  assert.equal(remaining(rep({ urgent: true, status: "doing" }), 60, now), null);
  assert.equal(remaining(rep({}), 60, now), null);
});
test("ordre au dépôt", () => {
  const l = [rep({ status: "doing" }), rep({ created_at: "2026-12-23T08:30:00Z" }), rep({ created_at: "2026-12-23T07:30:00Z" }), rep({ urgent: true, created_at: "2026-12-23T08:50:00Z" })];
  assert.deepEqual([...l].sort(sortDesk), [l[3], l[2], l[1], l[0]]);
});
test("recherche sans accents, mots dans le désordre", () => {
  assert.ok(matches("Hôtel du Canal, Élise", "elise hotel"));
  assert.ok(!matches("Hôtel du Canal", "halles"));
});
