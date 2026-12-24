import { test } from "node:test";
import assert from "node:assert/strict";
import { budget, checkFile, shownAmount, yearOf, type Purchase, type Quote } from "./achats.ts";

const p = (o: Partial<Purchase>): Purchase => ({
  id: "1", title: "x", kind: "materiel", reason: "x", urgency: "Normal", amount: 100, needed_by: null, asset_id: null, repair_id: null, status: "draft",
  submitted_at: null, submitted_by: null, submitted_by_name: null, decided_at: null, decided_by_name: null, decision_note: null, approved_amount: null,
  final_amount: null, closed_on: null, created_at: "2026-01-01T00:00:00Z", created_by: null, updated_at: null, ...o,
});

test("montant affiché : devis retenu, puis accepté, puis réglé", () => {
  const q = [{ id: "q", request_id: "1", name: "A", amount: 80, delay: null, note: null, chosen: true }] as Quote[];
  assert.equal(shownAmount(p({})), 100);
  assert.equal(shownAmount(p({}), q), 80);
  assert.equal(shownAmount(p({ status: "approved", approved_amount: 90 }), q), 90);
  assert.equal(shownAmount(p({ status: "done", approved_amount: 90, final_amount: 95 }), q), 95);
  assert.equal(shownAmount(p({ amount: null })), null);
});

test("budget : chaque montant dans son année, brouillons et refus exclus de l'accepté", () => {
  const b = budget(
    [
      p({}),
      p({ status: "pending", submitted_at: "2026-05-02T08:00:00Z", amount: 200 }),
      p({ status: "refused", submitted_at: "2026-05-02T08:00:00Z", decided_at: "2026-05-03T08:00:00Z", amount: 50 }),
      p({ status: "done", kind: "reparation", submitted_at: "2025-12-20T08:00:00Z", decided_at: "2026-01-04T08:00:00Z", amount: 300, approved_amount: 300, final_amount: 310, closed_on: "2026-02-01" }),
    ],
    2026,
  );
  assert.deepEqual(b.total, { asked: 250, accepted: 300, spent: 310 });
  assert.deepEqual(b.lines.map((l) => l.kind), ["reparation", "materiel"]);
});

test("le 31 décembre à 23 h 30 UTC est déjà l'année suivante à Paris", () => assert.equal(yearOf("2026-12-31T23:30:00Z"), 2027));

test("fichiers : format et taille", () => {
  assert.deepEqual(checkFile({ name: "Devis.PDF", size: 10 }), { ext: "pdf", mime: "application/pdf" });
  assert.ok("error" in checkFile({ name: "page.html", size: 10 }));
  assert.ok("error" in checkFile({ name: "gros.pdf", size: 21 * 1024 * 1024 }));
});
