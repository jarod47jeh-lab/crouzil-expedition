/* Tests du calcul des primes.
   Lancer : node --test src/lib/domain/primes.test.ts */
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  DEFAULT_BONUS_CONFIG as C,
  cleanCounts,
  defaultAssignment,
  mergeBonusConfig,
  nextGains,
  primeOf,
  recapText,
  rolesOf,
  roleStats,
  scoreOf,
  shiftMonth,
  tierOf,
} from "./primes.ts";

test("sans remarque : 100 pts, palier Or, prime maximale", () => {
  const e = { counts: {}, abs: false };
  assert.equal(scoreOf(C, "ch", e), 100);
  assert.equal(primeOf(C, "ch", 100, false), 140);
  assert.equal(primeOf(C, "pr", 100, false), 100);
  assert.equal(tierOf(C, 100, false), "or");
});

test("chaque remarque retire des points, la prime baisse jusqu'au minimum au seuil", () => {
  // 2 remarques de conduite (-20) et 1 retard (-5) : 75 pts
  const e = { counts: { cond: 2, ret: 1 }, abs: false };
  assert.equal(scoreOf(C, "ch", e), 75);
  // 70 + (75-60)/40 * 70 = 96,25 -> 96
  assert.equal(primeOf(C, "ch", 75, false), 96);
  assert.equal(tierOf(C, 75, false), "bronze");
  assert.equal(primeOf(C, "ch", 60, false), 70);
  assert.equal(primeOf(C, "ch", 59.9, false), 0);
  // un critère ne descend pas sous 0
  assert.equal(scoreOf(C, "ch", { counts: { cond: 9 }, abs: false }), 70);
});

test("absence injustifiée : prime bloquée", () => {
  assert.equal(primeOf(C, "ac", 100, true), 0);
  assert.equal(tierOf(C, 100, true), "lock");
});

test("bonus équipe : 80 % du métier à 80 pts ou plus", () => {
  const people = ["a", "b", "c", "d", "e"].map((id) => ({ id }));
  const ok = roleStats(C, "pr", people, { e: { counts: { err: 2 }, abs: false } }); // e : 80 pts, compte encore
  assert.equal(ok.qualified, 5);
  assert.ok(ok.teamOk);
  assert.equal(ok.rows[0].total, 120);
  const ko = roleStats(C, "pr", people, { d: { counts: { err: 3 }, abs: false }, e: { counts: {}, abs: true } });
  assert.equal(ko.qualified, 3);
  assert.equal(ko.need, 4);
  assert.equal(ko.teamOk, false);
  assert.equal(ko.rows[0].bon, 0);
  assert.equal(ko.rows[4].total, 0);
  assert.equal(ko.total, 100 * 3 + primeOf(C, "pr", 70, false));
});

test("gains rapides : la remarque qui rapporte le plus en premier", () => {
  const g = nextGains(C, "ch", { counts: { cond: 1, veh: 1 }, abs: false });
  assert.equal(g.length, 2);
  assert.match(g[0].txt, /Conduite/);
  assert.ok(g[0].d > g[1].d);
  assert.deepEqual(nextGains(C, "ch", { counts: { cond: 1 }, abs: true }), []);
});

test("réglages enregistrés : complétés et nettoyés", () => {
  const m = mergeBonusConfig({ seuil: 50, bonus: -3, roles: { ch: { primeMax: 160, crit: [{ id: "x", name: "", max: 100, step: 10, kind: "bonus" }] } } });
  assert.equal(m.seuil, 50);
  assert.equal(m.bonus, 20);
  assert.equal(m.roles.ch.primeMax, 160);
  assert.equal(m.roles.ch.primeMin, 70);
  assert.equal(m.roles.ch.crit[0].name, "Critère");
  assert.equal(m.roles.pr.crit.length, 5);
  assert.deepEqual(mergeBonusConfig(null), C);
});

test("métier par défaut d'après la fiche", () => {
  assert.equal(defaultAssignment({ team: "chauf", job_title: "Chauffeur-livreur" }), "ch");
  assert.equal(defaultAssignment({ team: "chauf", job_title: "Aide-chauffeur" }), "ac");
  assert.equal(defaultAssignment({ team: "prep", job_title: null }), "pr");
  assert.equal(defaultAssignment({ team: "bureau", job_title: null }), "none");
});

test("deuxième métier : noté et primé dans les deux", () => {
  assert.deepEqual(rolesOf("pr", "ac"), ["pr", "ac"]);
  assert.deepEqual(rolesOf("pr", "pr"), ["pr"]);
  assert.deepEqual(rolesOf("pr", null), ["pr"]);
  assert.deepEqual(rolesOf("none", "ac"), ["ac"]);
  assert.deepEqual(rolesOf("none", null), []);
});

test("compteurs nettoyés et mois", () => {
  assert.deepEqual(cleanCounts(C, "pr", { err: 2.4, inconnu: 3, pal: -1, film: 80 }), { err: 2, film: 50 });
  assert.equal(shiftMonth("2026-12", 1), "2027-01");
  assert.equal(shiftMonth("2026-01", -1), "2025-12");
});

test("récapitulatif", () => {
  const st = roleStats(C, "ch", [{ id: "a", name: "Anthony" }], {});
  assert.equal(recapText(C, "ch", "décembre 2026", st), "Primes Chauffeurs-livreurs - décembre 2026\nNom ; Score ; Prime ; Bonus équipe ; Total\nAnthony ; 100 pts ; 140 € ; 20 € ; 160 €\nTotal : 160 €");
});
