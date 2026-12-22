-- ============================================================================
-- MIGRATION 0010: FIX VARIANT UNITS, TRACK_STOCK & PARENT SUMMARY PARITY
-- ============================================================================
-- Fixes existing production data where product_variants inherited parent unit
-- (e.g., variant 'ikat' saved with unit 'karung') or where variant products
-- were saved with track_stock = 0 despite having variant stock > 0.

PRAGMA foreign_keys = ON;

-- 1. Align product_variants.unit with TRIM(variant_name) whenever the variant
--    unit is blank or was copied verbatim from the parent product's unit while
--    the variant_name itself is different (e.g., variant_name='ikat', unit='karung').
UPDATE product_variants
SET unit = TRIM(variant_name)
WHERE deleted_at IS NULL
  AND TRIM(variant_name) <> ''
  AND product_id IN (SELECT id FROM products WHERE has_variants = 1 AND deleted_at IS NULL)
  AND (
    TRIM(COALESCE(unit, '')) = ''
    OR (
      LOWER(TRIM(unit)) = LOWER(TRIM((SELECT p.unit FROM products p WHERE p.id = product_variants.product_id)))
      AND LOWER(TRIM(variant_name)) <> LOWER(TRIM(unit))
    )
  );

-- 2. Enable track_stock and synchronize parent stock_qty for variant products
--    that already have positive variant stock but had track_stock = 0.
UPDATE products
SET track_stock = 1,
    stock_qty = COALESCE((
      SELECT SUM(pv.stock_qty)
      FROM product_variants pv
      WHERE pv.product_id = products.id AND pv.deleted_at IS NULL
    ), 0)
WHERE has_variants = 1
  AND deleted_at IS NULL
  AND track_stock = 0
  AND EXISTS (
    SELECT 1
    FROM product_variants pv
    WHERE pv.product_id = products.id
      AND pv.deleted_at IS NULL
      AND pv.stock_qty > 0
  );

-- 3. Backfill parent sell_price / cost_price when parent sell_price is 0 but
--    active variants already have positive sell prices.
UPDATE products
SET sell_price = COALESCE((
      SELECT MIN(pv.sell_price)
      FROM product_variants pv
      WHERE pv.product_id = products.id
        AND pv.deleted_at IS NULL
        AND pv.sell_price > 0
    ), sell_price),
    cost_price = CASE
      WHEN cost_price <= 0 THEN COALESCE((
        SELECT MIN(pv.cost_price)
        FROM product_variants pv
        WHERE pv.product_id = products.id
          AND pv.deleted_at IS NULL
          AND pv.cost_price > 0
      ), cost_price)
      ELSE cost_price
    END
WHERE has_variants = 1
  AND deleted_at IS NULL
  AND sell_price <= 0
  AND EXISTS (
    SELECT 1
    FROM product_variants pv
    WHERE pv.product_id = products.id
      AND pv.deleted_at IS NULL
      AND pv.sell_price > 0
  );
