import { createHmac, timingSafeEqual } from 'node:crypto';

const sorts = {
  relevance: { order: "score DESC, p.id ASC", cursor: (v, p, scoreSql) => `(${scoreSql} < $${p} OR (${scoreSql} = $${p} AND p.id > $${p + 1}))`, values: v => [v.score, v.id] },
  price_asc: { order: "p.price_cents ASC, p.id ASC", cursor: (v, p) => `(p.price_cents, p.id) > ($${p}, $${p + 1})`, values: v => [v.price, v.id] },
  price_desc: { order: "p.price_cents DESC, p.id DESC", cursor: (v, p) => `(p.price_cents, p.id) < ($${p}, $${p + 1})`, values: v => [v.price, v.id] },
  newest: { order: "p.created_at DESC, p.id DESC", cursor: (v, p) => `(p.created_at, p.id) < ($${p}, $${p + 1})`, values: v => [v.createdAt, v.id] },
  name: { order: "p.name ASC, p.id ASC", cursor: (v, p) => `(p.name, p.id) > ($${p}, $${p + 1})`, values: v => [v.name, v.id] }
};
const secret = () => process.env.CURSOR_SECRET || 'local-demo-secret-change-me';
const sign = data => createHmac('sha256', secret()).update(data).digest('base64url');
const pack = value => { const body = Buffer.from(JSON.stringify(value)).toString('base64url'); return `${body}.${sign(body)}`; };
const unpack = token => {
  if (!token) return null;
  const [body, signature, extra] = token.split('.');
  if (!body || !signature || extra) throw Object.assign(new Error('Cursor inválido.'), { status: 400 });
  const expected = Buffer.from(sign(body)); const actual = Buffer.from(signature);
  if (expected.length !== actual.length || !timingSafeEqual(expected, actual)) throw Object.assign(new Error('Cursor inválido ou adulterado.'), { status: 400 });
  try { return JSON.parse(Buffer.from(body, 'base64url').toString()); } catch { throw Object.assign(new Error('Cursor inválido.'), { status: 400 }); }
};

function normalize(input) {
  const q = String(input.q || '').trim().slice(0, 120);
  const min = input.minPrice === '' || input.minPrice == null ? null : Number(input.minPrice);
  const max = input.maxPrice === '' || input.maxPrice == null ? null : Number(input.maxPrice);
  if ((min != null && (!Number.isFinite(min) || min < 0)) || (max != null && (!Number.isFinite(max) || max < 0))) throw Object.assign(new Error('Faixas de preço inválidas.'), { status: 400 });
  if (min != null && max != null && min > max) throw Object.assign(new Error('O preço mínimo deve ser menor ou igual ao máximo.'), { status: 400 });
  const tags = [...new Set((Array.isArray(input.tags) ? input.tags : String(input.tags || '').split(',')).map(x => String(x).trim().toLowerCase()).filter(Boolean))].slice(0, 10);
  const categories = [...new Set((Array.isArray(input.category) ? input.category : String(input.category || '').split(',')).map(x => String(x).trim()).filter(Boolean))].slice(0, 10);
  const sort = sorts[input.sort] ? input.sort : 'relevance';
  const limit = Math.min(50, Math.max(1, Number.parseInt(input.limit, 10) || 12));
  return { q, min, max, tags, categories, sort, limit };
}
function addFilters(filters, { omitCategory = false } = {}) {
  const clauses = ['TRUE']; const values = [];
  const bind = value => { values.push(value); return `$${values.length}`; };
  if (filters.q) { const q = bind(`%${filters.q}%`); clauses.push(`(p.name || ' ' || p.description) ILIKE ${q}`); }
  if (filters.min != null) clauses.push(`p.price_cents >= ${bind(Math.round(filters.min * 100))}`);
  if (filters.max != null) clauses.push(`p.price_cents <= ${bind(Math.round(filters.max * 100))}`);
  if (filters.tags.length) clauses.push(`p.tags @> ${bind(filters.tags)}::text[]`);
  if (!omitCategory && filters.categories.length) clauses.push(`p.category = ANY(${bind(filters.categories)}::text[])`);
  return { clauses, values };
}

export async function searchProducts(pool, raw) {
  const f = normalize(raw); const cursor = unpack(raw.cursor); const filterKey = JSON.stringify({ q:f.q,min:f.min,max:f.max,tags:f.tags,categories:f.categories,sort:f.sort });
  if (cursor && (cursor.v !== 1 || cursor.key !== filterKey || !cursor.last)) throw Object.assign(new Error('Este cursor pertence a outra busca. Inicie uma nova consulta.'), { status: 400 });
  const { clauses, values } = addFilters(f);
  if (f.sort === 'relevance' && f.q) values.push(`%${f.q}%`);
  const scoreSql = f.sort === 'relevance' && f.q ? `similarity(p.name || ' ' || p.description, $${values.length})` : '0::real';
  if (cursor) {
    const spec = sorts[f.sort]; const cursorValues = spec.values(cursor.last); const start = values.length;
    for (const value of cursorValues) values.push(value);
    clauses.push(spec.cursor(cursor.last, start + 1, scoreSql));
  }
  const limitIndex = values.length + 1; values.push(f.limit + 1);
  const result = await pool.query(`SELECT p.id, p.name, p.description, p.category, p.price_cents, p.tags, p.image_emoji, p.created_at, ${scoreSql} AS score FROM products p WHERE ${clauses.join(' AND ')} ORDER BY ${sorts[f.sort].order} LIMIT $${limitIndex}`, values);
  const hasMore = result.rows.length > f.limit; const rows = result.rows.slice(0, f.limit); const last = rows.at(-1);
  const nextCursor = hasMore && last ? pack({ v:1, key:filterKey, last: { id:last.id, price:last.price_cents, createdAt:last.created_at, name:last.name, score:Number(last.score) } }) : null;

  // Facets use the active text/range/tag filters but omit selected category, so alternatives remain discoverable.
  const facetFilters = addFilters(f, { omitCategory:true });
  const facetResult = await pool.query(`SELECT p.category, COUNT(*)::int AS count FROM products p WHERE ${facetFilters.clauses.join(' AND ')} GROUP BY p.category ORDER BY p.category`, facetFilters.values);
  const countResult = await pool.query(`SELECT COUNT(*)::int AS total FROM products p WHERE ${addFilters(f).clauses.join(' AND ')}`, addFilters(f).values);
  return { items:rows.map(row => ({ id:row.id, name:row.name, description:row.description, category:row.category, price:row.price_cents/100, tags:row.tags, emoji:row.image_emoji, createdAt:row.created_at })), facets:{ categories:facetResult.rows }, page:{ limit:f.limit, total:countResult.rows[0].total, hasMore, nextCursor } };
}
