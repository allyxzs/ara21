CREATE EXTENSION IF NOT EXISTS pg_trgm;
CREATE TABLE IF NOT EXISTS products (
  id BIGSERIAL PRIMARY KEY,
  name TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  category TEXT NOT NULL,
  price_cents INTEGER NOT NULL CHECK (price_cents >= 0),
  tags TEXT[] NOT NULL DEFAULT '{}',
  image_emoji TEXT NOT NULL DEFAULT '📦',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
-- Trigram indexes support fast substring text search; B-tree indexes support stable sort + keyset seeks.
CREATE INDEX IF NOT EXISTS products_search_trgm_idx ON products USING GIN ((name || ' ' || description) gin_trgm_ops);
CREATE INDEX IF NOT EXISTS products_category_idx ON products (category);
CREATE INDEX IF NOT EXISTS products_price_id_idx ON products (price_cents ASC, id ASC);
CREATE INDEX IF NOT EXISTS products_created_id_idx ON products (created_at DESC, id DESC);
CREATE INDEX IF NOT EXISTS products_name_id_idx ON products (name ASC, id ASC);
CREATE INDEX IF NOT EXISTS products_tags_idx ON products USING GIN (tags);
