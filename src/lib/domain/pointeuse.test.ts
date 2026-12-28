import { test } from "node:test";
import assert from "node:assert/strict";
import { readClock, readDay, readMonth, type ClockDay } from "./pointeuse.ts";
import { DEFAULT_PARAMS as P } from "./worktime.ts";

const H = ["Jour", "Déb1", "Fin1", "Déb2", "Fin2", "Hrs pointées", "Corr 1", "Durée 1", "Hrs comptabilisées", "Cumul\r\nHebdo", "Solde_1"];
const block = (rows: unknown[][], total: number) => [["RELEVE DE POINTAGE"], ["Nom: DURAND 38H", "", "", "Matricule: 007"], ["Prénom: JEAN-PAUL", "", "", "Service: CHAUFFEUR"], [], H, ...rows, ["TOTAUX:", "", "", "", "", 0, "", "", total]];
const d = (o: Partial<ClockDay>): ClockDay => ({ badge: "7", date: "2026-11-03", spans: [], star: false, worked: null, counted: null, corr: [], balance: null, ...o });

test("lecture d'un relevé : personne, contrat, heures, corrections", () => {
  const f = readClock(block([["02/11/26", "05:31*", "15:43", "", "", 10.21, "REPAS", -1, 9.21, "", -73.5], ["03/11/26", "06:07", "", "", "", "", "", "", "", "", -73.5]], 9.21));
  assert.deepEqual(f.people, [{ badge: "7", name: "Jean-Paul Durand", service: "CHAUFFEUR", contract: 38 }]);
  assert.deepEqual(f.days[0], { badge: "7", date: "2026-11-02", spans: [[331, 943]], star: true, worked: 10.21, counted: 9.21, corr: [{ code: "REPAS", h: -1 }], balance: -73.5 });
  assert.deepEqual(f.days[1].spans, [[367, null]]);
  assert.deepEqual([f.from, f.to, f.mismatch], ["2026-11-02", "2026-11-03", []]);
  assert.deepEqual(readClock(block([["02/11/26", "05:31", "15:43", "", "", 10.2, "", "", 10.2]], 18)).mismatch, ["Jean-Paul Durand"]);
  assert.throws(() => readClock([["Clients"], ["x"]]), /pas un relevé/);
  assert.throws(() => readClock(block([["02/11/26", "5h", ""]], 0)), /illisible/);
});
test("interprétation : badge manquant, pause, durée, repos", () => {
  const L = (x: Partial<ClockDay>, b?: ClockDay) => readDay(d(x), b, P).notes.map((n) => n.label);
  assert.deepEqual(L({ spans: [[367, null]] }), ["Badge manquant"]);
  assert.deepEqual(L({ spans: [[330, 832]], worked: 8.37 }), ["Pause à vérifier"]);
  assert.deepEqual(L({ spans: [[330, 832]], worked: 8.37, corr: [{ code: "REPAS", h: -1 }] }), []);
  assert.deepEqual(L({ spans: [[465, 799], [821, 1071]], worked: 9.74 }), ["Pause trop courte"]);
  assert.deepEqual(L({ spans: [[300, 1100]], worked: 13.33, corr: [{ code: "REPAS", h: -1 }] }), ["Plus de 12 h"]);
  assert.deepEqual(L({ spans: [[300, 500]], worked: 3.33 }, d({ date: "2026-11-02", spans: [[700, 1200]] })), ["Repos court"]);
  // journée qui passe minuit : 22 h à 2 h, puis reprise à 6 h
  assert.deepEqual(L({ spans: [[360, 500]], worked: 2.33 }, d({ date: "2026-11-02", spans: [[1320, 120]] })), ["Repos court"]);
  assert.deepEqual(L({ corr: [{ code: "CP", h: 7 }], counted: 7 }), []);
});
test("mois : écart au contrat et heures sup sur les semaines complètes seulement", () => {
  const days = Array.from({ length: 14 }, (_, i) => d({ date: `2026-11-${String(i + 2).padStart(2, "0")}`, ...(i % 7 < 5 ? { spans: [[360, 900]] as [number, number][], worked: 9, corr: [{ code: "REPAS", h: -1 }], counted: 8 } : {}) }));
  const p = [{ badge: "7", name: "Jean", service: null, contract: 38 }];
  const [r] = readMonth(p, days, "2026-11", P);
  assert.deepEqual([r.present, r.work, r.counted, r.gap, r.overtime, r.toCheck.length], [10, 4800, 4800, 240, 120, 0]);
  assert.deepEqual([readMonth(p, days.slice(1), "2026-11", P)[0].gap, readMonth(p, days, "2026-10", P).length], [120, 0]);
});
