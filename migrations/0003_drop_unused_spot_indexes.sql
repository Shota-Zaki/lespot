-- D1の無料枠（書き込み行数）を節約するため、まだ使っていない索引を外す。
-- 索引があると、スポット1件の追加・更新ごとに索引の分も書き込みとして数えられる。
-- 範囲検索などで必要になったら、そのときに改めて作る。
DROP INDEX IF EXISTS spots_category;
DROP INDEX IF EXISTS spots_lat_lon;
