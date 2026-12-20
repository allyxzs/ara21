import { test } from "node:test";
import assert from "node:assert/strict";
import { searchProducts } from "../src/search.js";

process.env.CURSOR_SECRET = "segredo-de-teste-unitario";

function fakePool(rows) {
  const calls = [];
  return {
    calls,
    async query(sql, values) {
      calls.push({ sql, values });
      if (sql.includes("GROUP BY p.category")) return { rows: [{ category: "Áudio", count: rows.length }] };
      if (sql.includes("COUNT(*)")) return { rows: [{ total: rows.length }] };
      return { rows };
    },
  };
}

const row = (id) => ({
  id, name: `Produto ${id}`, description: "demo", category: "Áudio",
  price_cents: 1000 * id, tags: ["bluetooth"], image_emoji: "🎧",
  created_at: new Date("2026-01-01"), score: 0.5,
});

test("invalid price ranges are rejected with 400", async () => {
  const pool = fakePool([]);
  await assert.rejects(searchProducts(pool, { minPrice: "-1" }), /Faixas de preço inválidas/);
  await assert.rejects(searchProducts(pool, { minPrice: "abc" }), /Faixas de preço inválidas/);
  await assert.rejects(searchProducts(pool, { minPrice: "500", maxPrice: "100" }), /menor ou igual/);
});

test("limit is clamped to 1..50 and query is parameterized", async () => {
  const pool = fakePool([row(1)]);
  const result = await searchProducts(pool, { q: "fone'; DROP TABLE products; --", limit: "9999" });
  assert.equal(result.page.limit, 50);
  const main = pool.calls[0];
  assert.ok(!main.sql.includes("DROP TABLE"), "user input must not enter SQL text");
  assert.ok(main.values.some((v) => String(v).includes("DROP TABLE")), "input travels as bound value");
  assert.match(main.sql, /LIMIT \$\d+/);
});

test("tampered cursor is rejected", async () => {
  const pool = fakePool([row(1), row(2), row(3)]);
  const first = await searchProducts(pool, { sort: "price_asc", limit: "2" });
  assert.equal(first.page.hasMore, true);
  const cursor = first.page.nextCursor;
  assert.ok(cursor);
  const tampered = cursor.slice(0, -2) + "xx";
  await assert.rejects(searchProducts(pool, { sort: "price_asc", limit: "2", cursor: tampered }), /Cursor inválido/);
  await assert.rejects(searchProducts(pool, { sort: "price_asc", cursor: "sem-assinatura" }), /Cursor inválido/);
});

test("cursor from another search is rejected, same search continues", async () => {
  const pool = fakePool([row(1), row(2), row(3)]);
  const first = await searchProducts(pool, { sort: "price_asc", limit: "2", category: "Áudio" });
  await assert.rejects(
    searchProducts(pool, { sort: "price_asc", limit: "2", category: "Casa", cursor: first.page.nextCursor }),
    /outra busca/,
  );
  const second = await searchProducts(pool, { sort: "price_asc", limit: "2", category: "Áudio", cursor: first.page.nextCursor });
  assert.equal(second.items.length, 2);
  // Keyset clause uses bound values for (price, id).
  assert.match(pool.calls.at(-3).sql, /\(p\.price_cents, p\.id\) > \(\$\d+, \$\d+\)/);
});

test("unknown sort falls back to relevance and tags are capped/deduped", async () => {
  const pool = fakePool([]);
  const tags = Array.from({ length: 15 }, (_, i) => `Tag${i}`).join(",") + ",tag0";
  await searchProducts(pool, { sort: "preco; DROP", tags });
  const bound = pool.calls[0].values.find((v) => Array.isArray(v));
  assert.equal(bound.length, 10);
  assert.equal(new Set(bound).size, 10);
});
