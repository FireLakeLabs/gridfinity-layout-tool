# Driving the Book box CLI

A Book box is a hardback-shaped Gridfinity case. It prints as a base, spine,
and lid, with optional matching bins on separate plates. Two filament pins
join the covers to the spine. It stands on a shelf and opens flat. The CLI's
first target is standalone Book boxes. The web designer handles Bookshelf
series, and Book boxes cannot be placed in drawer layouts.

## Ask in this order

1. **What needs to fit?** Ask for existing bin footprints, foot type, and
   heights, or for the items to organize. Start at 2 columns × 3 rows × 4U
   when the user has no target. Columns run from spine to opening edge and
   rows along the spine. Choose 1–6 columns, 1–7 rows, and 3–9U. A standard
   cell is 42 mm and a height unit is 7 mm. Choose height for the tallest bin
   with its stacking lip and report the resolved closed size. Larger and
   taller books use more material and bed space.
2. **Which printer, bed, and loaded filaments?** Get the usable bed width and
   depth. A U1 example uses 270 × 270 mm. Start with one filament for simple
   printing, or use Cover on toolhead 1, Paper on 2, Ink on 3, and Accent on
   4 when those slots exist. Color chips preview the design. Slicer filament
   assignments determine the real colors. Extra tools can add changes,
   purge, tower space, and print time. Ask about a proven fit profile.
3. **Existing bins or print a set?** Keep standard pockets and an empty bin
   plan by default. Use 21 mm half pockets for half-cell placement. Existing
   42 mm-grid bins need half sockets to sit in these pockets. Matching bins
   add separate print plates, grouped by toolhead. Optional bin retention
   uses matching pairs of 6 × 2 mm magnets in the floor and bins.
4. **How should it stay shut?** Default to 4 × 3 mm closure magnets, or use
   compatible 6 × 2 or 6 × 3 mm round magnets the user owns. Confirm the
   count from the resolved design before giving a shopping list. A printed
   snap latch works alone or with magnets and uses the same three shell
   pieces. All versions need two lengths of 1.75 mm filament for pins.
5. **What should it look like?** Ask for a short title, optional author and
   spine wording, and desired colors. A plain jacket is a good default.
   Keep artwork simple with broad strokes, deliberate spacing, and strong
   contrast between filaments. Flat SVG shapes can be represented as
   normalized polygon rings with holes in the JSON. Jacket coordinates read
   from the outside and placement percentages measure available travel.

## Run the design loop

Run from the repo root. The versioned design JSON carries all design state.

```sh
gridfinity describe book
gridfinity validate design.json
gridfinity render design.json -o out/
gridfinity export design.json -o out/ --format 3mf --bed 270x270
gridfinity slice-check out/book.3mf
```

Read describe for current defaults and limits, draft the JSON, then validate.
Each command returns one JSON object on stdout, with progress on stderr.
Exit 0 is success, 1 is a user error, and 2 is an internal failure. Use
`--help` for flags. The brief specifies these forms. The exact rendered views,
export filenames, and slicer configuration flags depend on integration.
Use the returned paths and substitute the user's bed dimensions.

Show the actual PNGs before export. Use available views to confirm the jacket,
interior layout, and scale. Explain hardware, plate count, and anything the
user trades for a simpler print. Revise the JSON, validate and render again,
then export once the user approves. Use 3MF for positioned plates and retained
tool assignments, STL for single-material pieces, or STEP for CAD. Open each
3MF in the slicer to apply its first-layer order.

Slice-check is optional and works one 3MF plate at a time. Relay the estimated
time, filament per toolhead, warnings, tool changes and their last height, and
whether there was support or a prime tower. Qualify estimates with the
profiles used. If the slicer or profiles are unavailable, give the user the
exported plate files for checking in their slicer.

## Read errors and print warnings

- Follow the field path to the bad value. Correct the type, enum, or range
  using describe and the [Book design schema](../../docs/schemas/book-design.md).
  A valid file can still need changes before it prints.
- Move, resize, or remove overlapping, unseated, or over-height bins. Start
  bin coordinates at the tail and spine. Check both the selected pocket pitch
  and clearance above the bin lip.
- Keep capital letters at least 6 mm tall and lines and gaps at least 0.6 mm.
  Keep art 4 mm from face edges and respect hinge, magnet, and band keep-outs.
  Shorten crowded lettering, use a bolder font, simplify fine art, or move
  layers apart. Shrink oversize art only while it stays printable.
- Resolve incompatible first-layer orders by reassigning a toolhead so each
  ink can print before its host on the same plate. Assign ink and host to
  distinct loaded filaments if the inlay should be visible.
- Several plates are normal. If a single piece is too large, reduce the
  offending footprint dimension or use a larger bed. Unexpected supports or
  many late tool changes merit checking the plate pose and slicer presets.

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

## Local slicer profiles

Use compatible machine and process preset JSON saved as machine.json and
process.json in a profile directory. Save your PLA preset as pla.json to
repeat it on four toolheads, or supply ordered filenames via the slice
library's filamentProfiles option. Export full presets from the slicer, or
resolve bundled presets by merging each inheritance chain from parent to
leaf. Use profiles from the slicer and printer actually selected.

The library defaults to Snapmaker Orca or OrcaSlicer Flatpak, with a staged
copy of the plate and profiles in an isolated run directory. Its command
option accepts an executable and leading arguments for a native install.
No vendor presets are bundled because redistribution terms for these copies
were unverified. The smoke test generates synthetic presets for either
installed Flatpak. Set GRIDFINITY_TEST_SNAPMAKER_PROFILES or
GRIDFINITY_TEST_ORCA_PROFILES to test with your own profiles.
