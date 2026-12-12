import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import {
  FREE_SHIPPING_THRESHOLD,
  STANDARD_SHIPPING_FEE,
  SUPPLEMENTS,
} from "@/data/supplements";

const MIGRATION_PATH = resolve(
  process.cwd(),
  "supabase/migrations/20261212193300_create_supplements_catalog_and_sync_rpc.sql"
);

function parseSeededSupplementsFromSql(sql: string) {
  const rowPattern = /\(\s*'([^']+)'\s*,\s*'([^']+)'\s*,\s*([0-9]+\.[0-9]{2})\s*,\s*(true|false)\s*\)/g;
  const rows: Array<{ id: string; name: string; price: number; inStock: boolean }> = [];
  let match: RegExpExecArray | null;
  while ((match = rowPattern.exec(sql)) !== null) {
    rows.push({
      id: match[1],
      name: match[2],
      price: Number(match[3]),
      inStock: match[4] === "true",
    });
  }
  return rows;
}

describe("supplements catalog SQL parity", () => {
  const sql = readFileSync(MIGRATION_PATH, "utf8");

  it("matches every product ID, name, and unit price between src/data/supplements.ts and SQL seed", () => {
    const seededRows = parseSeededSupplementsFromSql(sql);
    expect(seededRows).toHaveLength(SUPPLEMENTS.length);

    const byId = new Map(seededRows.map((row) => [row.id, row]));
    for (const product of SUPPLEMENTS) {
      const dbRow = byId.get(product.id);
      expect(dbRow, `Missing SQL seed row for product id ${product.id}`).toBeDefined();
      expect(dbRow?.name).toBe(product.name);
      expect(dbRow?.price).toBeCloseTo(product.price, 2);
      expect(dbRow?.inStock).toBe(true);
    }
  });

  it("queries public.supplements with in_stock filtering inside create_supplement_order instead of hardcoded CASE pricing", () => {
    expect(sql).toContain("FROM public.supplements s");
    expect(sql).toContain("WHERE s.id = v_product_id");
    expect(sql).toContain("AND s.in_stock = true");
    expect(sql).not.toContain("CASE v_product_id");
  });

  it("matches frontend free-shipping threshold and standard shipping fee in create_supplement_order", () => {
    const expectedShippingClause = `CASE WHEN v_subtotal >= ${FREE_SHIPPING_THRESHOLD} THEN 0.00 ELSE ${STANDARD_SHIPPING_FEE.toFixed(2)} END`;
    expect(sql).toContain(expectedShippingClause);
  });
});
