# Book box CLI guide

Ask what needs to fit, which printer and filaments are available, and how the
case should look and stay shut. A Book box holds standard Gridfinity bins. Start
with 2 columns × 3 rows × 4U if the user has no target. Standard pockets are
42 mm, half pockets are 21 mm, and a height unit is 7 mm. Use the resolved
dimensions and check clearance above the tallest bin's lip. Matching bins
print on separate plates grouped by toolhead. The three shell pieces print
outer face down and assemble with two pins made from 1.75 mm filament.

Use a short title and contrasting ink. Keep capitals at least 6 mm tall and
art lines and gaps at least 0.6 mm. Keep art 4 mm from the edges and respect
hinge, magnet and band clearance. The printable area reads from the outside.
Save the design as versioned JSON using the [Book design schema](../../docs/schemas/book-design.md).
Use the worked designs below as starting points.

## Design loop

Run from the checkout root with dependencies installed. Save one worked
design as design.json, or set DESIGN to its path. Set PROFILES if you have
local slicer presets. From another directory, run Node with the absolute path
to the checkout's scripts/cli/gridfinity.mjs launcher. The loop checks the first exported plate. Repeat the
last command on each plate for a complete slice check.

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
gridfinity slice-check "$plate" --profiles "${PROFILES:-profiles}" > "$OUT/slice.json"
```

Each command writes one JSON object to stdout. Success is `{ ok: true, result }`
(exit 0). Failure is `{ ok: false, errors }` (1 for user input, 2 for internal
failure). Follow each error's path. Every command supports `--help` or `-h`.
Plan on about 1.5 seconds for validation, 6–19 seconds for the first exact
build, and 2–3 seconds with the mesh cached, plus any time spent slicing.

- **describe book** returns the schema, fields, presets, and example designs.
- **validate** reports dimensions, hardware, contents, plates and warnings
  under result.books. Use `--bed WxD` in millimetres (default 270x270).
  `--mesh` builds the exact mesh and `--draft` builds the shell proxy. Choose
  one or omit both for plan-only validation. Fix lettering warnings before
  exact rendering or export. Resolve a first-layer toolhead cycle by changing
  an ink or host assignment.
- **render** requires `-o` or `--output`. The default `--contact-sheet` writes
  one captioned PNG. `--no-contact-sheet` writes individual PNGs. Set
  `--views` to a comma-separated list of closed, open, plate (the print
  layout), three-quarter-front, three-quarter-back, top, bottom or front. Named
  cameras default to the closed pose. Use pose:camera to combine them, such
  as open:top. By default it shows closed, open at 110°, and print layout.
  `--size WxH` sets the tile size in pixels (default 520x390, 1–1600 per
  axis). Sheets add caption and gutter space. `--bed WxD` controls plate
  layout. `--draft` displays a **draft without decoration or bins**
  in both the image and JSON. Show the exact PNG before approval. Each
  result.books entry reports quality, cacheHit, dimensions, warnings and
  images, with each image's path and view/pose list.
- **export** requires `-o` or `--output`. Set `--format` to 3mf (default),
  stl or step, and `--bed WxD` to the printer's usable dimensions. Use
  result.books[].files for paths, sizes and triangle counts. 3MF retains
  toolhead assignments and positions. Open it to apply first-layer order.
  For a series, render and export write one numbered directory per volume.
- **slice-check** accepts one 3MF plate. `--slicer snapmaker|orca` defaults
  to Snapmaker Orca. `--profiles DIR` defaults to ./profiles and expects
  machine.json, process.json, and pla.json. PLA is repeated on four toolheads.
  Presets should be fully resolved. `--slicer-command` accepts an executable
  or a quoted JSON string array with leading arguments for a local install.
  Without an override it uses the selected Flatpak. A missing slicer or
  profile returns available: false with reason and message. Successful
  slices return available: true, gcodePath, elapsedMs, estimatedPrintSeconds,
  per-toolhead filament, layerCount, toolChanges, lastToolChangeHeightMm,
  supportsGenerated, primeTowerUsed and warnings. Report the profiles used.
  If unavailable, give the user the exported plates for their own slicer.

Validate, render and export accept `--cache-dir DIR` or `--no-cache`.
Draft meshes bypass the cache. STL and STEP are built afresh. Slice-check
accepts `--cache-dir DIR` for its run artifacts. GRIDFINITY_CACHE_DIR overrides
the platform cache default for all four commands.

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
