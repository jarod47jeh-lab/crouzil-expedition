import assert from "node:assert/strict";
import { test } from "node:test";
import { COLUMNS, compareHours, readDate, readHours, readPause, readTime, type Known } from "./aides-import.ts";
import { weekHistory, type HelperDay } from "./aides.ts";

const now = Date.parse("2027-01-14T12:00:00+01:00");
const people = [{ id: "a", name: "Lucas Martin" }, { id: "b", name: "Inès Moreau" }];
const row = (...r: unknown[]) => r;
const L = ["Lucas Martin", "11/01/2027", "8", "Camion 3", "Paul Durand", "5h45", "13h00", 30];

test("dates, heures et pauses, écrites à la main ou par Excel", () => {
  assert.deepEqual([readDate("11/01/2027"), readDate("1/2/27"), readDate("2027-01-11"), readDate(46398), readDate("31/02/2027"), readDate("")], ["2027-01-11", "2027-02-01", "2027-01-11", "2027-01-11", null, null]);
  assert.deepEqual([readTime("5h45"), readTime("05:45"), readTime("5:45:00"), readTime("6h"), readTime(0.25), readTime(6), readTime("25h00"), readTime("5h75")], [345, 345, 345, 360, 360, null, null, null]);
  assert.deepEqual([readPause(30), readPause("45 min"), readPause("aucune"), readPause(null), readPause("0h30"), readPause(-1), readPause("beaucoup")], [30, 45, 0, 0, 30, null, null]);
});
test("retrouve les colonnes où qu'elles soient, et la personne quel que soit l'ordre du nom", () => {
  const f = readHours([[["Heures"], []], [["Titre"], ["Jour", ...COLUMNS], ["Lundi", ...L], ["Mardi", "MOREAU ines", 46399, null, null, "Paul", 0.25, 0.5, null]]], people, now);
  assert.deepEqual(f.errors, []);
  assert.deepEqual(f.rows[0], { line: 3, employee: "a", name: "Lucas Martin", date: "2027-01-11", start_min: 345, end_min: 780, pause_min: 30, driver: "Paul Durand", truck: "Camion 3", tour: "8" });
  assert.deepEqual([f.rows[1].employee, f.rows[1].date, f.rows[1].start_min, f.rows[1].pause_min, f.rows[1].truck], ["b", "2027-01-12", 360, 0, null]);
  assert.throws(() => readHours([[["Nom", "Heures"]]], people, now), /Colonnes introuvables/);
});
test("une ligne fausse est signalée, les autres passent, une ligne vide est ignorée", () => {
  const w = (i: number, v: unknown) => L.map((x, k) => (k === i ? v : x));
  const f = readHours([[COLUMNS, L, L, w(0, "Zoé"), w(1, "15/01/2027"), w(6, ""), w(6, "5h00"), w(4, " "), row("Lucas Martin", "12/01/2027"), [], w(7, 500)]], people, now);
  assert.equal(f.rows.length, 1);
  assert.deepEqual(f.errors.map((e) => e.line), [3, 4, 5, 6, 7, 8, 11]);
  assert.match(f.errors[0].text, /déjà présente à la ligne 2/);
});
test("comparaison : ajoutée, modifiée, identique", () => {
  const { rows } = readHours([[COLUMNS, L, L.map((x, k) => (k === 1 ? "12/01/2027" : x)), L.map((x, k) => (k === 1 ? "13/01/2027" : x))]], people, now);
  const k: Known = { employee_id: "a", date: "2027-01-11", start_min: 345, end_min: 780, pause_min: 30, driver: "Paul Durand", truck: "Camion 3", tour: "8", version: 4 };
  const c = compareHours(rows, [k, { ...k, date: "2027-01-12", end_min: null }]);
  assert.deepEqual([c.same, c.changed.map((x) => x.version), c.added.map((x) => x.date)], [1, [4], ["2027-01-13"]]);
});
test("heures par semaine : semaines vides comprises, journées ouvertes ignorées", () => {
  const d = (date: string, end_min: number | null) => ({ date, start_min: 360, end_min, pause_min: 30, pause_from: null }) as HelperDay;
  assert.deepEqual(weekHistory([d("2027-01-11", 750), d("2027-01-12", null), d("2026-12-28", 420)], "2027-01-11", 3), [{ monday: "2026-12-28", min: 30 }, { monday: "2027-01-04", min: 0 }, { monday: "2027-01-11", min: 360 }]);
});
