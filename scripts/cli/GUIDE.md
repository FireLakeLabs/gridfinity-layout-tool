# Gridfinity CLI guide

Ask what must fit, which printer and filaments the user has, and how the
Book box should look and stay shut. Start at 2 × 3 × 4U if there is no target.
Pockets are 42 mm, half pockets 21 mm, and height units 7 mm. Keep lettering
cap height at least 6 mm and art lines and gaps at least 0.6 mm.

## Design loop

Run from the checkout root with dependencies installed and Node 26 active.
From another directory, call Node with the absolute path to the launcher.
Save one example below as design.json. Set PRINTER to the exact name in
`gridfinity slice-check --list-printers`. Set PROFILES to use separate local
presets instead. The loop checks the first plate. Repeat with each export path.

```sh
set -e
DESIGN=${DESIGN:-design.json}
OUT=${OUT:-out}
mkdir -p "$OUT"
gridfinity() { pnpm run --silent gridfinity -- "$@"; }
gridfinity describe book > "$OUT/describe.json"
gridfinity validate "$DESIGN" > "$OUT/validate.json"
gridfinity render "$DESIGN" -o "$OUT" > "$OUT/render.json"
gridfinity export "$DESIGN" -o "$OUT" --format 3mf --bed 270x270 > "$OUT/export.json"
plate=$(node -p 'require(process.argv[1]).result.books[0].files[0].path' "$(realpath "$OUT/export.json")")
if [ -n "${PROFILES:-}" ]; then
  if [ -n "${SLICER_COMMAND:-}" ]; then set -- --slicer-command "$SLICER_COMMAND"; else set --; fi
  gridfinity slice-check "$plate" --profiles "$PROFILES" "$@" > "$OUT/slice.json"
else
  gridfinity slice-check "$plate" --printer "${PRINTER:-Snapmaker U1 (0.4 nozzle)}" > "$OUT/slice.json"
fi
```

Each command returns one JSON object. Success is exit 0 with `ok: true`.
Exit 1 identifies user errors by field path and exit 2 means internal failure.
All commands accept `--help`. Use the paths in the JSON to locate output.

- **describe** accepts book or bin and returns the schema and examples.
  Files declare their type. For a custom bin, start with the
  [bin design schema](../../docs/schemas/bin-design.md) and use result.bins.
  CLI bin outputs cover the main body. Use the app for companion solids,
  split exports and per-feature colours. The CLI previews the body colour.
- **validate** reports dimensions and warnings. For books, check
  printableFaces, letteringSlots, contents.clearanceAboveTallestBinMm and
  plates. Printable faces report width, height and keepout rectangles in mm.
  The origin is at the upper left of each face as seen from outside. Bed errors include the dimensions under result. Placement offsets
  are in mm relative to the bed centre. Use `--mesh` for exact geometry or
  `--draft` for a Book box proxy. Fix lettering issues before exact render
  or export. Fix a first-layer toolhead cycle by changing an ink or host tool.
- **render** defaults to a contact sheet with front, back, open and one
  picture per print plate for a Book box. Use `--no-contact-sheet` for
  separate PNGs and `--views` for a comma-separated pose or camera list
  such as closed, open:top, plate, or three-quarter-back. `--size WxH`
  defaults to 520x390 per tile. The draft omits decoration and contents.
  Show the exact PNG before approval.
- **export** writes to a fresh subdirectory. Use `--bed WxD` in mm
  (default 270x270). Use 3MF for toolheads and plate positions. Open a Book
  box 3MF as a project, check the material slots, and confirm the first-layer
  order against firstLayer.order for that plate. STL and STEP carry no colour
  or inlaid lettering. Filled Book boxes follow the app’s plate grouping.
  Empty books export one STL per piece or one STEP with the pieces side by side.
- **slice-check** takes one 3MF. Choose `--slicer snapmaker|orca` (default
  snapmaker), then run `--list-printers` with the same slicer selection.
  `--printer NAME` uses the installed machine's defaults. Orca can use
  Snapmaker's installed JSON library when Orca ships binary presets.
  Override process and materials with `--process NAME` and
  `--filaments 'NAME;NAME;…'` in toolhead order. With `--profiles DIR`, use
  machine.json, process.json and pla.json, or give filenames with
  `--filaments`. Parents resolve from local or installed JSON presets.
  Set `--slicer-command` only to override the Flatpak with a native
  executable or JSON argument array. Trust estimates only for status success,
  which checks effective G-code printer, process, flavour, nozzle, bed and
  toolhead profiles. Supply a filament preset for each assigned toolhead.
  Assigned tools must extrude in the G-code. Book inlays require a 0.4 mm
  nozzle, a 0.25 mm first layer and 0.2 mm later layers. Relay verifiedProfiles and warnings. For unreliable or
  unavailable results, use the desktop slicer and omit estimates.

Validate, render and export accept `--cache-dir DIR` or `--no-cache`.
Drafts and solid exports build afresh. Slice-check writes its G-code in the
cache. GRIDFINITY_CACHE_DIR sets the default. Cache entries are eligible for
cleanup after 30 days. Copy G-code you want to retain.

## Worked designs

**Fasteners** is a compact, plain case for an existing whole-cell bin. It uses
one filament, a printed latch, and two pins.

```json
{
  "type": "gridfinity-book-design",
  "version": "1.0",
  "name": "Fasteners",
  "structure": {
    "kind": "book",
    "schemaVersion": 1,
    "columns": 1,
    "rows": 1,
    "heightUnits": 4,
    "magnetId": "4x3",
    "closureMagnets": false,
    "snapLatch": true,
    "toolheads": {
      "backCover": 1,
      "pageBlock": 1,
      "frontCover": 1,
      "lidPanel": 1,
      "spine": 1,
      "title": 1,
      "author": 1,
      "spineText": 1
    }
  }
}
```

**Seeds** uses a two-color shell, contrasting title, magnetic closure, and one
matching bin. The remaining pockets can take existing bins later.

```json
{
  "type": "gridfinity-book-design",
  "version": "1.0",
  "name": "Seeds",
  "structure": {
    "kind": "book",
    "schemaVersion": 1,
    "columns": 2,
    "rows": 3,
    "heightUnits": 4,
    "magnetId": "6x2",
    "toolheads": {
      "backCover": 1,
      "pageBlock": 2,
      "frontCover": 1,
      "lidPanel": 2,
      "spine": 1,
      "title": 3,
      "author": 3,
      "spineText": 3
    },
    "text": {
      "title": { "text": "Seeds", "capHeightMm": 8 },
      "author": { "text": "", "capHeightMm": 6 },
      "spineText": { "text": "", "capHeightMm": 6 }
    },
    "bins": [
      {
        "id": "seed-bin",
        "x": 0,
        "y": 0,
        "width": 1,
        "depth": 1,
        "height": 4,
        "label": "",
        "toolhead": 2
      }
    ]
  }
}
```

## Fit Kit and assembly

On a new printer, print the mechanical Fit Kit first with the intended
settings. Try the labeled pin and magnet bores. If using the latch, try the
matched 0.15, 0.25, 0.35, and 0.50 mm spring and catch pairs and pick the one
that holds and releases comfortably. Use the color plate to check fine
lettering and tool alignment. Save the chosen offsets in the design's fit
profile. Get the kit from the designer or run the existing
[Fit Kit exporter](../export-book-fit-kit.ts) from the repo root with
`pnpm exec tsx --tsconfig tsconfig.app.json scripts/export-book-fit-kit.ts out/`.

Print the three pieces outer face down without supports. Press in opposing
closure magnets, if enabled, with attracting poles facing. Interleave the
base and spine knuckles. Feed 1.75 mm filament into the wider hole at the head
until it wedges in the tapered seat, then trim flush. Repeat for the lid.
Report the two pin lengths from the resolved design. To remove a pin, push
it out from the small tail hole with a thin wire.
