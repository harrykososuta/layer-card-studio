---
name: create-layer-card
description: >-
  Generate a complete 5-layer 3D popup diorama card (5 photorealistic layers via
  image-generator + scientific encyclopedia & geo-distribution metadata) and save
  it into the local Layer-Card Studio folder DB (`db/cards/<card-id>/`).
  Use whenever the user asks to create, generate, or add a new 3D layer card,
  diorama card, or creature/scene card in this workspace.
---

# Create 5-Layer 3D Diorama Card (Layer-Card Studio)

Follow this exact procedure whenever generating a new card for `Layer-card`.

## 1. Determine Card ID & Number

1. Inspect `db/cards/` to find existing folders (`001-...`, `002-...`, etc.).
2. Pick the next sequential number (e.g., `001`, `002`, ...) and a clean ASCII slug:
   - Format: `<NNN>-<slug>` (e.g., `001-rosalia-batesi`, `002-alcedo-atthis`, `003-shima-enaga`).
   - Card `no` field: `No.<NNN>` (e.g., `No.001`).
3. Determine aspect ratio:
   - Default is `portrait` (`3:4` for image generation, displayed as vertical 5:7 card).
   - If the user asks for horizontal / landscape, use `landscape` (`4:3` for image generation).

## 2. Design Accurate Metadata & Distribution Map

Build complete, biologically/factually accurate metadata for the subject:
- `title`: Japanese common name (e.g., `ルリボシカミキリ`)
- `headerTitle`: Poetic short scene title (e.g., `ルリボシカミキリの森`)
- `latin`: Scientific name or English subtitle (e.g., `Rosalia batesi`)
- `fullLatin`: Full scientific name with authority/year if biological (e.g., `Rosalia batesi Harold, 1877`)
- `badge`: Single Japanese Kanji category (`虫`, `蝶`, `鳥`, `獣`, `両`, `爬`, `魚`, `花`, `菌`, `景`, `幻`, etc.)
- `rarity`: 5-star rating string (e.g., `★★★☆☆`, `★★★★☆`, `★★★★★`)
- `skill`: Poetic 4–8 char signature phrase (e.g., `碧瑠璃の羽音`)
- `size`: Typical body size or scale (e.g., `20-30mm`, `全長17cm`)
- `serial`: e.g., `JP-FOREST-001` or `WORLD-BIO-002`
- `desc`: Concise 1–2 sentence front-card caption (around 45–65 Japanese chars)
- `family`, `season`, `ecology`: Back-card encyclopedia details
- `accent`: Matching hex accent color for map pins (e.g., `#38bdf8`, `#4ade80`, `#f59e0b`, `#a78bfa`)

### Collection Binder (auto-sorted 図鑑)
The app's コレクション図鑑 screen automatically files each card into a binder. Choose `badge` carefully, because it drives the sorting:
- `虫` `蝶` → 昆虫図鑑 / `鳥` → 鳥類図鑑 / `獣` → 哺乳類図鑑 / `両` `爬` → 両生・爬虫類図鑑
- `魚` `貝` → 水の生き物図鑑 / `花` `菌` → 植物・菌類図鑑 / `景` `幻` → 風景・幻想図鑑 / anything else → その他の図鑑
- If no badge matches, `family` / `title` keywords are used as a fallback.
- Optional `collection` (string): set it only to force a binder. Use a key (`insect`, `bird`, `mammal`, `herp`, `aqua`, `flora`, `scene`, `other`) or a new name (e.g. `"高山の生き物"`) to create a special-edition binder automatically. Leave it out in normal cases.

### Strict Geographic Distribution Rules
- **Species naturally living in Japan**:
  - `livesInJapan: true`, `defaultMapMode: "jp"`
  - `highlightCountryIds`: include `"392"` (plus any other native ISO 3166-1 numeric 3-digit country codes)
  - `jpPoints`: 5–8 accurate `[lon, lat]` pairs in Japan
  - `worldPoints`: 3–8 accurate `[lon, lat]` pairs across its native global range
- **Species NOT naturally living in Japan** (e.g. Hercules beetle, Koala, Panda):
  - `livesInJapan: false`, `defaultMapMode: "world"`
  - `jpPoints: []`
  - `mapJpLabel`: `"日本には自然分布しません（原産：〇〇）"`
  - `highlightCountryIds`: exact ISO 3166-1 numeric 3-digit codes (e.g. `"036"` Australia, `"156"` China, `"484"` Mexico, `"076"` Brazil, `"170"` Colombia, `"218"` Ecuador, `"604"` Peru)
  - `worldPoints`: 5–10 accurate `[lon, lat]` pairs

## 3. Choose Optimal Chroma-Key Colors (CRITICAL)

The local app keeps raw generated PNGs in `db/cards/<id>/` and runs adaptive non-destructive chroma-keying (`white`, `green`, `magenta`, or `none`). Pick the cleanest background color for each cutout layer so subjects never get eroded:

- **Layer 1 (`bg`)**: `chroma: "none"`. Full photorealistic habitat background with gentle depth-of-field bokeh. NO main subject, NO text, NO card frame.
- **Layer 2 (`mid`)**: Framing trunks/rocks/reeds ONLY on the extreme left and right edges (and tiny ground foliage at the very bottom corners), leaving **70% of the center completely empty solid background**.
  - Usually `chroma: "white"` (`pure solid white #FFFFFF background, no shadows on background`).
  - If the midground elements are white/snowy (e.g., birch trunks, snow-covered trees), use `chroma: "magenta"` (`solid pure bright magenta chroma key background (#FF00FF)`).
- **Layer 3 (`log`)**: The diagonal perch / fallen mossy log / branch / rock / lily pad spanning the **lower third** (from bottom-left to middle-right) where the hero sits/flies above.
  - Usually `chroma: "white"`. Use `chroma: "magenta"` if snowy/white.
- **Layer 4 (`hero`)**: Main subject centered (slightly around middle to lower-middle so it pairs naturally with Layer 3), sharp macro focus, angled slightly diagonally, zero background shadows.
  - **If the subject has white fur/feathers/petals/markings** (e.g., Shima-enaga, snowy owl, swan, panda, polar bear, white spots on butterfly): MUST use `chroma: "green"` (`solid pure bright lime-green chroma key studio background (#00FF00), no green tint or reflection on subject`).
  - **If the subject is vivid green** (e.g., tree frog, mantis, green snake): MUST use `chroma: "white"` (or `"magenta"` if also white).
  - **Otherwise**: `chroma: "white"` (`pure solid white #FFFFFF background, no cast shadows`).
- **Layer 5 (`fg`)**: Framing leaves / twigs / blossoms ONLY at the **extreme corner tips** (top-right, bottom-left, bottom-right — **less than 18% of image area**), leaving **82% of the center completely empty solid background**.
  - Usually `chroma: "white"`.

## 4. Generate the 5 Layer Images with `image-generator`

1. Invoke the `image-generator` subagent for all 5 layers (`bg`, `mid`, `log`, `hero`, `fg`) in parallel for speed.
2. Note: `image-generator` saves generated `.jpg` files into the main agent's artifact directory and returns their saved paths. Once all 5 finish, copy them via PowerShell (`Copy-Item`) into:
   - `db/cards/<card-id>/bg.jpg`
   - `db/cards/<card-id>/mid.jpg`
   - `db/cards/<card-id>/log.jpg`
   - `db/cards/<card-id>/hero.jpg`
   - `db/cards/<card-id>/fg.jpg`
   (Both `.jpg` and `.png` are natively supported by `server.js`.)
3. Use consistent lighting direction, season, and color temperature across all 5 prompts (DSLR photorealistic nature photography style unless the user specifically requests anime/illustration/fantasy style).
4. Always instruct: `no text, no watermark, no border, no frame, vertical 3:4 aspect ratio` (or `4:3` for landscape).

## 5. Inspect & Save `card.json`

1. Quickly inspect the generated images (`read_file`) to confirm:
   - `mid` and `fg` have an open empty center and clean solid background.
   - `hero` is cleanly isolated with the requested chroma background and not cropped awkwardly.
   - Regenerate any layer that has messy clutter or a bad background.
2. Write `db/cards/<card-id>/card.json` using this exact schema:

```json
{
  "id": "001-rosalia-batesi",
  "createdAt": "2026-12-11T10:30:00+09:00",
  "updatedAt": "2026-12-11T10:30:00+09:00",
  "source": "antigravity-nanobanana",
  "ratio": "portrait",
  "meta": {
    "title": "ルリボシカミキリ",
    "headerTitle": "ルリボシカミキリの森",
    "latin": "Rosalia batesi",
    "fullLatin": "Rosalia batesi Harold, 1877",
    "badge": "虫",
    "rarity": "★★★☆☆",
    "skill": "碧瑠璃の羽音",
    "size": "20-30mm",
    "serial": "JP-FOREST-001",
    "desc": "...",
    "no": "No.001",
    "family": "カミキリムシ科",
    "season": "6月〜8月 / ブナ帯",
    "ecology": "...",
    "accent": "#38bdf8",
    "livesInJapan": true,
    "defaultMapMode": "jp",
    "mapJpLabel": "...",
    "mapWorldLabel": "...",
    "highlightCountryIds": ["392"],
    "jpPoints": [[141.3, 43.0]],
    "worldPoints": [[138.5, 36.5]]
  },
  "layers": {
    "bg":   { "file": "bg.png",   "chroma": "none",  "x": 0, "y": 0, "scale": 1, "visible": true, "prompt": "..." },
    "mid":  { "file": "mid.png",  "chroma": "white", "x": 0, "y": 0, "scale": 1, "visible": true, "prompt": "..." },
    "log":  { "file": "log.png",  "chroma": "white", "x": 0, "y": 0, "scale": 1, "visible": true, "prompt": "..." },
    "hero": { "file": "hero.png", "chroma": "white", "x": 0, "y": 0, "scale": 1, "visible": true, "prompt": "..." },
    "fg":   { "file": "fg.png",   "chroma": "white", "x": 0, "y": 0, "scale": 1, "visible": true, "prompt": "..." }
  },
  "view": {
    "depthScale": 1.35,
    "extrudeScale": 1.1,
    "uiZ": 178,
    "showUiFront": true,
    "showFrame": true,
    "showParticles": true,
    "showHolo": true
  }
}
```

## 6. Notify User

Once `card.json` and all 5 PNGs are saved in `db/cards/<card-id>/`:
- If `server.js` is already running at `http://127.0.0.1:3456`, the browser automatically detects the new folder via SSE and pops up the card in 3D.
- Tell the user the card has been added to `db/cards/<card-id>/`, and remind them they can tweak layer positions/scale/chroma in the right panel and click **「DB保存」** to persist any fine adjustments.
