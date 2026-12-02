-- 홈 편성(F14): 배너(banner)와 홈 영역 순서(layout)를 편성 행으로 저장한다. 기존 행과 값 형식은 그대로다.
ALTER TABLE shop_merch DROP CONSTRAINT shop_merch_kind_check;
ALTER TABLE shop_merch ADD CONSTRAINT shop_merch_kind_check
  CHECK (kind IN ('sets', 'pairs', 'blurbs', 'badges', 'order', 'banner', 'layout'));
