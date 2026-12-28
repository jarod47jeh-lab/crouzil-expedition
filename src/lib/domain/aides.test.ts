import { test } from "node:test";
import assert from "node:assert/strict";
import { applyEvent, fixText, flagsOf, mondayOf, paris, readEvent, shift, weekLabel, weekTotal, workOf, type DayEvent, type HelperDay } from "./aides.ts";

const R = { pauseFrom: 360, pauseShort: 30, serviceDay: 720 };
const id = "00000000-0000-4000-8000-000000000001";
const trip = { driver: "Paul", truck: null, tour: null };
const D = "2027-01-14";
const at = (h: string) => new Date(`${D}T${h}:00+01:00`).toISOString();
const ok = (d: HelperDay | string) => (assert.equal(typeof d, "object", String(d)), d as HelperDay);
const ev = (kind: string, h: string, o = {}) => ({ id, date: D, at: at(h), kind, ...o }) as DayEvent;

test("heure de Paris, été comme hiver, et semaines", () => {
  assert.deepEqual(paris("2027-01-14T04:45:00Z"), { date: D, min: 345 });
  assert.deepEqual(paris("2027-07-14T22:30:00Z"), { date: "2027-07-15", min: 30 });
  assert.equal(mondayOf("2027-01-17"), "2027-01-11");
  assert.equal(mondayOf("2027-01-11"), "2027-01-11");
  assert.equal(shift("2027-03-28", 1), "2027-03-29");
  assert.equal(weekLabel("2027-01-11"), "du 11 au 15 janvier 2027");
  assert.equal(weekLabel("2026-12-28"), "du 28 décembre au 1er janvier 2027");
});
test("journée aux boutons, avec pause", () => {
  let d = ok(applyEvent(undefined, ev("start", "05:45", trip)));
  assert.equal(workOf(d, 405), 60);
  d = ok(applyEvent(d, ev("pause", "09:00")));
  assert.equal(workOf(d, 600), 195);
  d = ok(applyEvent(d, ev("resume", "09:30")));
  d = ok(applyEvent(d, ev("end", "13:00")));
  assert.equal(workOf(d), 405);
  assert.deepEqual([d.manual, d.late, d.fixes.length], [false, false, 0]);
  assert.deepEqual(flagsOf(d, R), []);
});
test("fin pendant la pause, et pause déclarée à la fin", () => {
  const d = ok(applyEvent(undefined, ev("start", "06:00", trip)));
  assert.equal(ok(applyEvent(ok(applyEvent(d, ev("pause", "11:00"))), ev("end", "11:20"))).pause_min, 20);
  assert.equal(ok(applyEvent(d, ev("end", "13:00", { pause: 30 }))).pause_min, 30);
  assert.deepEqual(flagsOf(ok(applyEvent(d, ev("end", "13:00"))), R), ["Pause à vérifier"]);
  assert.deepEqual(flagsOf(ok(applyEvent(d, ev("end", "18:30", { pause: 45 }))), R), ["12 h ou plus"]);
});
test("gestes sans suite refusés", () => {
  const d = ok(applyEvent(undefined, ev("start", "06:00", trip)));
  for (const r of [applyEvent(undefined, ev("end", "12:00")), applyEvent(d, ev("start", "07:00", trip)), applyEvent(d, ev("resume", "07:00")), applyEvent(d, ev("end", "06:00"))]) assert.equal(typeof r, "string");
});
test("correction : l'heure d'origine reste visible", () => {
  let d = ok(applyEvent(undefined, ev("start", "06:00", trip)));
  d = ok(applyEvent(d, ev("end", "11:30")));
  d = ok(applyEvent(d, ev("save", "12:30", { ...trip, start_min: 360, end_min: 720, pause_min: 20 })));
  assert.deepEqual(d.fixes.map(fixText), ["Fin de tournée : 11h30 remplacé par 12h00", "Pause : aucune remplacé par 20 min"]);
  assert.equal(d.manual, false);
  assert.equal(ok(applyEvent(undefined, ev("save", "12:30", { ...trip, start_min: 360, end_min: 720, pause_min: 0 }))).manual, true);
});
test("envoi tardif signalé, total seulement si tout est terminé", () => {
  const e = ev("start", "06:00", trip);
  const d = ok(applyEvent(undefined, e, Date.parse(e.at) + 3600000));
  assert.equal(d.late, true);
  assert.equal(weekTotal([d]), null);
  assert.equal(weekTotal([]), null);
  assert.equal(weekTotal([ok(applyEvent(d, ev("end", "12:00")))]), 360);
});
test("le serveur refuse les saisies incohérentes", () => {
  const now = Date.parse(at("12:00"));
  const bad = (o: object) => assert.equal(typeof readEvent({ id, date: D, at: at("12:00"), ...o }, now), "string", JSON.stringify(o));
  bad({ kind: "end", at: at("13:00") });
  bad({ kind: "start", ...trip, driver: " " });
  bad({ kind: "start", ...trip, date: "2027-01-13" });
  bad({ kind: "save", ...trip, date: "2027-01-15", start_min: 1, end_min: 2, pause_min: 0 });
  bad({ kind: "save", ...trip, date: "2026-10-01", start_min: 1, end_min: 2, pause_min: 0 });
  bad({ kind: "save", ...trip, start_min: 500, end_min: 400, pause_min: 0 });
  bad({ kind: "save", ...trip, start_min: 400, end_min: 1000, pause_min: 0 });
  bad({ kind: "sign", total: 1, signature: "data:image/svg+xml,<svg onload=alert(1)>" });
  bad({ kind: "autre" });
  assert.equal(typeof readEvent({ id, date: D, at: at("12:00"), kind: "end" }, now), "object");
});
