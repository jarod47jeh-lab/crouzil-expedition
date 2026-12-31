/* Tests des remontées terrain. Lancer : node --test src/lib/domain/terrain.test.ts */
import { test } from "node:test";
import assert from "node:assert/strict";
import { daysLeft, deliverySoon, duration, eve, matches, nextDays, parisDay, remaining, sortDesk, when, type FieldReport } from "./terrain.ts";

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
  assert.deepEqual([...l].sort(sortDesk(now)), [l[3], l[2], l[1], l[0]]);
});
test("durées en toutes lettres", () => {
  assert.deepEqual([45, 60, 90, 245].map(duration), ["45 min", "1 h", "1 h 30", "4 h 05"]);
});
test("livraison : jours restants à l'heure de Paris, dimanche et férié non proposés, proche en tête", () => {
  assert.equal(parisDay(Date.parse("2026-12-23T23:30:00Z")), "2026-12-24");
  assert.deepEqual(nextDays(now), ["2026-12-24", "2026-12-26", "2026-12-28", "2026-12-29", "2026-12-30"]);
  assert.equal(daysLeft(rep({ deliver_on: "2026-12-29" }), now), 6);
  assert.equal(daysLeft(rep({ deliver_on: "2026-12-29", status: "done" }), now), null);
  assert.equal(daysLeft(rep({}), now), null);
  assert.ok(deliverySoon(rep({ deliver_on: "2026-12-24" }), now) && deliverySoon(rep({ deliver_on: "2026-12-22" }), now) && !deliverySoon(rep({ deliver_on: "2026-12-28" }), now));
  // même résultat que la base : week-end, 1er janvier, lundi de Pâques, Ascension, lundi de Pentecôte
  assert.deepEqual(["2027-01-04", "2027-01-11", "2027-03-30", "2027-05-07", "2027-05-18"].map(eve), ["2026-12-31", "2027-01-08", "2027-03-26", "2027-05-05", "2027-05-14"]);
  const thursday = Date.parse("2026-12-31T09:00:00+01:00");
  assert.ok(deliverySoon(rep({ deliver_on: "2027-01-04" }), thursday) && !deliverySoon(rep({ deliver_on: "2027-01-05" }), thursday));
  assert.ok(!deliverySoon(rep({ deliver_on: "2027-01-04", status: "done" }), thursday));
  const l = [rep({}), rep({ status: "doing", deliver_on: "2026-12-24" }), rep({ urgent: true })];
  assert.deepEqual([...l].sort(sortDesk(now)), [l[2], l[1], l[0]]);
});
test("recherche sans accents, mots dans le désordre", () => {
  assert.ok(matches("Hôtel du Canal, Élise", "elise hotel"));
  assert.ok(!matches("Hôtel du Canal", "halles"));
});
