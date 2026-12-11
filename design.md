# LeSpot UI Design — Google Maps-style map experience

Updated 2026-10-27. This document is the UI source of truth.

## Goal

Prioritize the **interaction model of Google Maps**: a full-bleed interactive map, persistent compact floating search, contextual results, a small place preview and optional expanded details. Do not imitate Google's logo, brand identity, proprietary tiles, imagery, reviews or protected content. LeSpot remains a distinct product.

Feature parity with all of Google Maps (global POI index, turn-by-turn navigation, 3D, live traffic, Street View, reviews and offline maps) is outside the current free project. Use established navigation and layout patterns instead.

## Initial viewport

- Map takes 100% of viewport width and height, edge-to-edge, no header, footer, left dock, or permanent white sidebar.
- The only always-present controls are a compact search field at top left, information + opt-in geolocation at top right, accessible zoom controls, and OpenFreeMap/OpenMapTiles/OpenStreetMap attribution.
- An unobtrusive "スポットを見る · N件" action appears near the bottom only when no other panel is open.
- The map is interactive immediately and requests OpenFreeMap vector tiles after the user opens the map. Render the self-hosted style `public/map-style.json` (OpenFreeMap Bright converted by `npm run map:style`: place labels, POIs, buildings, parks, water and relief shading stay; parking and bus stops are removed; railway/subway stations stay; owner decision 2026-12-06, see `docs/DECISIONS.md`). If tiles fail, show the warning with a "地図を再読み込み" button while the list and external map links keep working. User location permission is requested **only** on an explicit control click, never automatically.
- White background overlays are not framed in permanent surrounding containers; all surfaces float above the same map. Use subtle depth only for legibility.

## Search experience

- The main search input is visible at all times. Focusing it or typing a query opens a contextual results panel.
- "検索条件を開く" toggles the filter drawer beneath the search capsule, and closes without navigation.
- Filters are real functional settings: area, user location, category, cost and straight-line distance. Changing a filter updates map pins and opens relevant results.
- The search origin (the centre the list is sorted from) is one of four kinds: an area (栄・久屋大通・矢場町), the current location, the map area (「このエリアを検索」), or a spot (opened from a shared URL, a search suggestion or the saved places; opening a spot from a pin or a list card does not change the origin). The results heading 「<origin>から近い順 · 直線距離」 and the 「検索する地域」 select always name the actual origin: for a spot the heading shows the spot name and the select shows 「選んだスポット」, and the origin stays on that spot after its sheet is closed, until the user picks another origin (2026-12-07).
- Continuous location updates move the origin only while the origin kind is the current location; otherwise they update only the location marker and walking estimates. The locate button and 「現在地から探す」 are explicit actions: when pressed, they make the current location the origin whatever the origin kind was. On phone widths (799px or less), while the place sheet (a spot or a user post) is shown in peek size, the locate button moves up to just above the sheet's top edge (12px gap) and at least 56px in from the right edge (clear of the zoom slider), so it stays pressable; the location message bubble above it is not drawn while it is lifted (kept for screen readers). While the sheet is expanded with 「詳細を見る」, or when lifting would bring the button within 8px of the top-right column (short screens, tall sheets), or when the sheet height cannot be measured, the button stays at the bottom right under the sheet, and the user closes the sheet first or uses 「現在地から探す」 in the filter drawer. The result list sheet does not lift the button. Known limits: the lifted button covers a pin that happens to sit under it (the user moves the map to press that pin), and on a 320×568 screen almost every spot's sheet is too tall, so the button is not lifted there. Desktop and tablet positions are unchanged (2026-12-08; replaces the 2026-12-07 note that the sheet always covers the button).
- Close the results panel without clearing filters. A separate reset action clears filters.
- Desktop results: temporary scrollable panel below search on the left, width <=412px, map remains visible around it.
- Mobile results: temporary bottom sheet with rounded top corners, safe-area padding, independent scrolling and a handle. The map stays visible behind it. No full-screen white page.

## Place experience

- Clicking any map marker opens a peek-size place sheet; it does not navigate to another page or hide the map.
- Spot names are not drawn on the map (owner decision 2026-12-11; replaces the 2026-12-06 three-mode name button, which is removed). A spot pin is a white teardrop with a dark outline (`--text`, so it stays visible on the light map) and an inner circle in its category colour with a white symbol: ベンチ・休憩スペース = bench, 喫煙所 = cigarette with smoke, トイレ = two person figures, 充電スポット = lightning bolt, カフェ = cup. A spot past its verification date is grey with 「？」 whatever its category. The selected pin keeps its colour, grows and gets a thicker outline; hover only grows it slightly; keyboard focus uses the global focus ring. The name is given by the place sheet heading, the button's accessible name 「<スポット名>を選択」 and the hover tooltip 「<スポット名>（<種類>）」. A legend 「地図のピンの見方」 in 「使い方・情報」 shows each symbol and colour with its name in text, plus the user post pin and the current location mark. User post pins (purple dashed square), the pending post mark and the current location mark are unchanged. No clustering.
- Peek shows name, category, straight-line distance, a safe walking-directions external link, and "詳細を見る" to reveal evidence/conditions. Closing returns to unobstructed map.
- Place details expand within the same floating sheet. A deliberate "一覧で詳細を見る" returns to the matching result and focuses its title. On phone widths (799px or less) the expanded sheet stacks its parts vertically: the heading, the close button and the action row (with 「詳細を閉じる」) stay in place, and the details area uses the rest of the sheet height and scrolls on its own, so its end (「出典・確認日」 and the lines inside it) can always be scrolled into view; the sheet itself does not scroll. On short screens (320×568) the details area is small (about 84–106px). Desktop is unchanged (2026-12-08). On desktop widths (800px or wider) the place sheet is capped at the viewport height minus 108px, so its top never rises above 84px (the search bar area); in 「詳細を見る」 the details area shrinks to fit. On low screens — phone widths up to 23.75em tall (380px at the default text size: phones in landscape, 200% zoom, or a 200% browser text size) and desktop widths up to 30em tall (480px) — the whole sheet becomes one scroll area instead: the heading, the action row and the details scroll together, so the end can always be reached; there, while 「詳細を見る」 is open on phone widths, the sheet sits above the top-right button column so its close button stays pressable. A user post sheet scrolls as a whole with its heading and close button pinned at the top (not pinned on low screens; focus scrolling leaves room for the pinned heading). On phone widths it is capped at `min(74dvh, 720px)` (the same as 「詳細を見る」 at the default text size; with a 200% browser text size 「詳細を見る」 is taller), and on low phone screens also at the viewport height minus 122px, so its top stays at or below 122px and its unpinned heading is not under the search bar's chip row; it sits above the top-right button column so its close button stays pressable. On screens under 360px tall the app no longer keeps a 360px minimum height, so the map, the buttons and the sheets fit the screen (2026-12-08).
- The source, verification date, usage conditions and externally opened map links remain available. Do not invent photos, star ratings, live availability, opening status or walking times.
- Shareable spot URL (I-22, 2026-12-06): `/?spot=<spot id>` opens that spot's peek sheet directly and moves the map there, without filling the search box or changing filters. The URL carries the spot id only — never the current location, map centre, search origin, filters or the admin key. The value is used only after it matches the spot id pattern and is never rendered. An unknown or malformed id falls back to the normal screen, removes `spot` from the URL and shows 「共有されたスポットが見つかりませんでした」. While the place sheet is shown the URL follows it with `history.replaceState` (no extra history entries; other query parameters and the hash are kept); closing removes `spot`. User posts, the result list and the information panel do not set `spot`. While a sheet opened from a shared URL, a search suggestion or the saved places is shown, a location fix updates only the location marker and walking estimate (it does not move the search origin or camera or close the sheet). If the shared spot does not match the filters in effect when loading finishes (for example after a failed load, a filter change and 「再試行」), the filters are kept, the sheet is not opened, the result list is shown with 「共有されたスポットは、いまの検索条件に合わないため表示していません」 and `spot` is removed from the URL.
- The place sheet has a text button 「共有」 next to 「保存」 (not on list cards). It calls the system share sheet with the spot name and `<origin>/?spot=<id>` only; without one it copies that URL and shows 「リンクをコピーしました」; if neither works it shows 「リンクをコピーできませんでした。アドレスバーのURLを共有してください」. Cancelling the share sheet shows nothing.
- Desktop place detail appears at the lower left. Mobile place sheet rests at the bottom above the map, respecting safe-area insets.
- Notices (toasts, 2026-12-08): one notice at a time, drawn by one component (`src/components/ui/NoticeBar.tsx`) as `role="status"` with the text and a 「通知を閉じる」 button (drawn as a 22px circle, pressable over a 44×44px square; negative outer margins keep the notice's size and place unchanged, and the focus ring follows the 44px square, 2026-12-08); a new notice replaces the current one, except that a location notice is not shown while another notice is up (its text stays in the bubble above the locate button). Place: never over the search field, the one-tap filters or the top-right column. Desktop (800px or more): bottom edge 12px above the bottom dock, centred, but the centre never left of 640px, max width 288px. Phone (799px or less): at least 12px from the left and 56px from the right (clear of the zoom slider), bottom edge 146px above the bottom of the screen (plus the safe area); while a panel (result list, place sheet, user post, information) is shown and there is room, 12px above the panel top, or 8px above the lifted locate button; when that would come within 8px of the search container, the map warning, 「このエリアを検索」 or the top-right column (tall sheets, the filter drawer, short screens) or cannot be measured, it stays at the default place and may cover the content of the sheet. The place above a panel is also not used when the notice would overlap 「投稿の続きを書く」 or the area around the map centre (24px each way from the centre, where the pin of a spot chosen by name or shared URL and the post crosshair sit); the default place is used instead (tall phones with the place sheet in peek size). The notice is never moved below the default place, so it stays clear of the attribution, closed or open; on short screens the default place may overlap 「投稿の続きを書く」 (known limit). The location bubble is not drawn while a notice is up. No animation. Dismissal: only notices that are safe to miss dismiss themselves, after 8 seconds: 「絞り込みを外して表示しました」, 「リンクをコピーしました」 and the four location notices (the same text stays in the bubble and the filter drawer). A location failure notice is also removed when a later location request succeeds. Failures and notices that ask for a next step (shared spot not found, shared spot hidden by the filters, saving failed, link not copied, 「目印を出しました…」) stay until the close button is pressed. The 8 seconds do not run while the pointer is on the notice or focus is inside it, and start again from 8 seconds afterwards. When a notice goes away while focus is inside it, focus moves to the element that had focus before the notice (if it is still there and enabled), otherwise to the heading of the modal sheet on top if one is open, otherwise to the 「スポット一覧を開く」 button, never to the body; focus elsewhere is left alone. Notice state is kept in memory only.

## Design tokens and motion

- Functional teal #08796f; white overlay surfaces; dark #20282b text; subdued #667278 metadata; self-hosted OpenFreeMap Bright map base without parking or bus stops (2026-12-06, replaces the earlier light neutral road-only base; see `docs/DECISIONS.md`).
- Pin category colours (`src/styles/tokens.css`, 2026-12-11; white symbol contrast in brackets): `--pin-rest` #08796f (5.28:1), `--pin-smoking` #6d4c41 (7.61:1), `--pin-toilet` #1d4ed8 (6.70:1), `--pin-charging` #a21caf (6.32:1), `--pin-cafe` #b45309 (5.02:1), `--pin-stale` #5f6368 (6.05:1). The colour is chosen by `data-pin-genre` (`src/components/map/PinShape.module.css`); the TypeScript side keeps only the symbol shapes. User post pin purple `--submission-pin` #5b3fa8 and current location blue `--user-location` #1a73e8 (shared by the map and the legend).
- System Japanese typography, 14-16px UI and 16-18px titles. Controls >=44px touch targets.
- Floating search: corner radius ~13px, 54px height. Sheets: 12px desktop, 18px upper mobile corners. Tiny soft shadows only for map readability.
- No marketing hero, no badges for decorative emphasis, no fake cartographic background, no bento layout, no large ornamental text, no fixed white frame.
- Support keyboard focus, aria labels, reduced motion, 320px mobile width, 390px phones, 800-1024px tablets and 1280px desktops.

## Technology and privacy

- Keep React + Vite and Upstash Redis through validated server-only Vercel Functions. Use MapLibre GL JS with OpenFreeMap's public no-key vector tiles; do not add a Google Maps JS API or photo API.
- DB is the only live facility source via GET /api/spots. Admin writes use authenticated server endpoints; public browsing never receives DB credentials.
- GPS coordinates are volatile state only. Do not transmit them to Redis, analytics or external directions URL as the start location.
- In the information panel, explain OpenFreeMap requests, data accuracy limits, privacy and administrative access.

## Verification

- Run TypeScript, ESLint, Prettier, Vitest, Vite build and published API smoke test.
- Run Playwright at desktop and mobile sizes before claiming screenshot/interaction validation. Test initial map-only state; search/filter panel toggles; marker -> peek -> expanded details; closing and returning to results; denied GPS; keyboard; missing map tiles; no horizontal overflow; and axe.
- Do not confuse mock-based tests with full production browser verification. Real iOS Safari and Android Chrome remain separate QA tasks.

## 2026-10-24 map gesture and autocomplete iteration

### Viewport search

The map is the user's spatial workspace. A manual drag, scroll-wheel zoom or map zoom-control action raises a small floating **「このエリアを検索」** action, without issuing a new DB request during each gesture. Clicking it applies the visible map bounds and sorts the existing, validated Redis-derived spots from that map center. The search radius dropdown is used for manual area search; when searching the visible map, bounds take precedence. Selecting a fixed area or changing a manual filter clears the prior viewport constraint.

**Do not forcibly fitBounds after each filter change**. Camera recenter happens only when the user deliberately chooses a new search area/current location/POI suggestion. Result and marker updates must preserve the user's camera. Marker selection pans deliberately.

### Suggestions

The search capsule shows at most five matching registered spots from the same public DB dataset; display name and address only. Never fake Google's global POI database or suggest unverified businesses. Provide arrow/Enter/Escape keyboard support; selecting a suggestion pans to it and reveals its place detail. A spot chosen by name (a suggestion, Enter, the search history or the saved places) always opens: if it does not match the filters in effect, every filter except the search text (set to the spot name) and the radius is reset to its default and 「絞り込みを外して表示しました」 is shown (it dismisses itself after 8 seconds like the other self-dismissing notices, see "Notices" under "Place experience", and also when the user picks another spot by name or changes a filter); if it matches, the filters are kept and nothing is shown. Shared URLs and back/forward keep the filters as before (2026-12-08). No separate geocoding API or paid quota required.

### Mobile bottom sheets

The handle at the top of results and place panels supports vertical drag via pointer events. Results move from **peek → half → expanded**, and downward from peek dismisses. The selected-place preview expands to evidence and conditions when swiped up; downward shrinks or closes. Maintain a visible strip of the map; body scrolling inside the panel should not drag the map. Handle is a keyboard-operable button as well.

### Limitations

This is a functional approximation of familiar map interaction patterns, not Google Maps itself. No Google imagery, proprietary listings, transit, traffic, routing engine, offline downloads or reviews. MapLibre GL JS + OpenFreeMap public tiles keep the self-hosted style keyless; Spot CRUD remains on the existing Upstash Redis API.

## 2026-12-06 self-hosted bright map (replaces the 2026-10-27 road-only map)

- Owner decision 2026-12-06 (`docs/DECISIONS.md`): the current Bright-based look is the reference, not a road-only map.
- Use MapLibre GL JS with OpenFreeMap public tiles and the self-hosted style `public/map-style.json` (generated from OpenFreeMap Bright by `npm run map:style` / `scripts/map-style.ts`; not transformed at runtime). Tiles, glyphs and sprite stay on `https://tiles.openfreemap.org/`.
- Keep place labels, POI symbols, buildings, boundaries, parks, water, relief shading and railway/subway stations. Remove parking and bus stops (bus terminals stay). LeSpot spot markers remain available.
- Show OpenFreeMap, OpenMapTiles and OpenStreetMap attribution, even when the style fails (`customAttribution`). Keep zoom controls accessible. No provider API key or account is required.

## 2026-10-27 road-only map (replaced on 2026-12-06, see `docs/DECISIONS.md`)

Kept as history. Superseded by the section above.

- Use MapLibre GL JS with the public OpenFreeMap Positron vector style, transformed at runtime to retain only the neutral background and road lines.
- Remove map labels, POI symbols, buildings, boundaries, parks, water and transit layers. LeSpot spot markers remain available.
- Show OpenFreeMap, OpenMapTiles and OpenStreetMap attribution. Keep zoom buttons accessible. No provider API key or account is required.
