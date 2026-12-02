/* Tests des KPI trimestriels d'erreurs de livraison.
   Lancer : node --test src/lib/domain/quarter.test.ts */
import { test } from "node:test";
import assert from "node:assert/strict";
import { errorCost, errorSignature, parseKpiFile, per1000, quarterKpi, quarterRange, rangeKpi, type QuarterError } from "./quarter.ts";

const e = (date: string, error_type: string, extra: Partial<QuarterError> = {}): QuarterError => ({ date, client_name: "CLIENT A", error_type, origin: "Intégration Préparateur", ...extra });

test("bornes du trimestre", () => {
  assert.deepEqual(quarterRange("2026-09"), { from: "2026-09-01", to: "2026-11-30" });
  assert.deepEqual(quarterRange("2026-12"), { from: "2026-12-01", to: "2027-02-28" });
});

test("taux pour 1000 BL, arrondi au dixième", () => {
  assert.equal(per1000(90, 3072), 29.3);
  assert.equal(per1000(76, 3072), 24.7);
  assert.equal(per1000(3, 0), null);
});

test("fenêtre couverte : du premier BL connu à la dernière erreur saisie", () => {
  const volumes = { "2026-09-15": 100, "2026-09-16": 100, "2026-10-01": 200, "2026-10-02": 50 };
  const errors = [
    e("2026-09-03", "Livraison non conforme", { origin: "Livreur" }), // avant le premier BL : hors taux
    e("2026-09-15", "Manquant"),
    e("2026-09-16", "Erreur de commande client"),
    e("2026-10-01", "Inconnu"),
    e("2026-10-01", "Casse", { qty: 2, packaging: "Bouteilles" }),
  ];
  const k = quarterKpi(errors, volumes, "2026-09");
  assert.deepEqual(k.window, { from: "2026-09-15", to: "2026-10-01" });
  assert.equal(k.bl, 400); // le 02/10 est après la dernière saisie : non couvert
  assert.deepEqual(k.uncoveredDays, ["2026-10-02"]);
  assert.equal(k.errors, 4);
  assert.equal(k.outside, 1);
  assert.equal(k.imputables, 2); // hors commande client et inconnu
  assert.equal(k.rateGlobal, 10);
  assert.equal(k.rateImputable, 5);
  assert.deepEqual(k.weeks.map((w) => [w.week, w.bl, w.errors]), [["2026-09-14", 200, 2], ["2026-09-28", 200, 2]]);
  assert.match(k.limits[0], /après le 01\/10/);
  assert.match(k.limits[1], /1 erreur hors taux/);
});

test("sans BL connu, pas de taux", () => {
  const k = quarterKpi([e("2026-09-15", "Manquant")], {}, "2026-09");
  assert.equal(k.window, null);
  assert.equal(k.rateGlobal, null);
  assert.equal(k.outside, 1);
});

test("coût estimé d'une erreur", () => {
  assert.equal(errorCost(e("2026-09-15", "Manquant")), 45 / 60 * 25 + 25); // main-d'œuvre + livraison complémentaire
  assert.equal(errorCost(e("2026-09-15", "Casse", { qty: 2, packaging: "Fût 30L" })), 30 / 60 * 25 + 2 * 90);
  assert.equal(errorCost(e("2026-09-15", "Erreur produit (mauvais article)", { qty: 10, packaging: "Carton" })), 25 + 25 + 10 * 30 * 0.1);
});

test("lecture du fichier JSON et signature", () => {
  const f = parseKpiFile({
    bl_par_jour: [{ date: "2026-09-15", bl: 93 }, { date: "2026-09-16", bl: 0 }],
    erreurs: [{ date: "2026-09-15", type: "Manquant", client: " CLIENT A ", qte: 1, preparateur: "P1" }, { date: "mauvaise", type: "Casse" }],
  });
  assert.deepEqual(f.volumes, { "2026-09-15": 93 });
  assert.equal(f.rows.length, 1);
  assert.equal(f.rows[0].client_name, "CLIENT A");
  assert.equal(errorSignature(f.rows[0]), errorSignature({ date: "2026-09-15", client_name: "client a", error_type: "manquant", qty: 1, picker: "p1", driver: null }));
  assert.throws(() => parseKpiFile({} as never));
});

test("un mois dans un trimestre garde ses derniers BL (fenêtre imposée)", () => {
  const volumes = { "2026-10-27": 100, "2026-10-30": 100, "2026-11-03": 100 };
  const errors = [e("2026-10-27", "Manquant"), e("2026-11-03", "Manquant")];
  const q = quarterKpi(errors, volumes, "2026-09");
  const seul = rangeKpi(errors, volumes, "2026-10-01", "2026-10-31");
  const dansTrimestre = rangeKpi(errors, volumes, "2026-10-01", "2026-10-31", q.window);
  assert.equal(seul.bl, 100); // s'arrête à la dernière erreur d'octobre (27/10)
  assert.equal(dansTrimestre.bl, 200); // le 30/10 compte : des erreurs sont saisies après
  assert.equal(dansTrimestre.rateGlobal, 5);
});
