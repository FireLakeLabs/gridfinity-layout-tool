---
name: book-box
description: 'Book boxes: pinned hinges, fit, jackets, SVG inlays, preview and export. Load for bookPlan, the Book Fit Kit, src/features/generation/worker/generators/book/, src/features/bin-designer/components/Book/, or when a book part does not fit, close, swing, seat a bin, show its exact mesh, or slice in the right colors.'
---

# Book box

Call it a "Book box". Use the Gridfinity spec and this project's test prints for dimensions. Build the mesh and layout from those inputs.

## Shape

Three printed pieces at every size, five shell bodies plus optional inlays, no supports. Each prints flat, outer face down:

- **Base**: the back cover and the page block on it (walls, pocket grid, magnet bores).
- **Spine**: a strip with a hinge on both long edges.
- **Lid**: the front cover and its inner panel.

A hinge joins the spine to each cover (`pinHinge.ts`). A cover holds the end knuckles, and 1.75 mm filament is the pin: it goes in at the head and wedges in a tapered seat in the cover's last knuckle, open at the tail so a wire can push it out. The lid swings alone to 90°; past that the spine leans back with it (`bookSpineTiltDeg`).

## Rules

- `resolveBookPlan` owns every dimension. A builder that derives a size of its own will disagree with a readout.
- Three frames, described at the top of `bookPlan.ts`: the assembled frame (base) and a print frame each for lid and spine. `spineInBook` and `lidInBook` carry a printed solid into the book; prefer them to a new transform.
- Clearances belong to the printer and live in `BookFitProfile`. The panel changes and saves it per design. Its Fit Kit button writes the same mechanical and color plates as the CLI.
- Bodies of one piece touch and never overlap. Fuse touching regions on the same toolhead and preserve different toolheads as separate 3MF parts.
- The pocket floor is the back cover. A bin's foot is taller than the pocket profile, so it lands there, and the interior height follows. `bookBox.test.ts` seats a real bin; change the stack only with that test.
- Build a solid as primitives fused oversize and trimmed last. Two solids fused while ending on one plane is what OCCT gets wrong.
- Edges are rounded by cutting (`edgeRelief.ts`): the kernel's fillet refuses a hinge leaf. Cutters must cross or nest, never touch: a round tangent to a face, or to another round at a corner, passes at most sizes and leaves an open mesh at a few. After changing a cutter, build every size (`scripts/sweep-book-sizes.ts`).

## In the designer

The `book` item kind, behind the `book_box` labs flag, kept out of the layout's bin registry.

- **One mesh, a face group per body.** `tag = BOOK_FACE_TAG_BASE + index` in `listBookBodies` order. A pose is a `bookGroupMove` on each rigid group. Palette edits reuse geometry. Toolhead edits rebuild when they change which bodies fuse.
- **Boxes stand in** for the shell (`bookProxy.ts`). The exact mesh must carry the current `bookGeometryKey` and its shell must pass `bookPartsMatch`. The 3MF waits for that mesh. A second generation request would cancel the one the preview is waiting on.
- **Contents** are saved as one flat pocket layout. The planner uses the drawer's placement tests. A bin built by `matchingBookBin` stands at `pocketFloor`. Matching bins use native 21 mm pitch because half sockets retain the 42 mm magnet lattice. Floor magnet bores use 6 × 2 mm hardware and leave a skin over back-cover inlays.
- **Filled exports** keep bin plates separate by toolhead to avoid changes up tall bin walls. Each file holds one plate. The preview uses an independent bridge for bin meshes so it cannot cancel the shell build.
- **Inlays** share `planBookInlays` between editor and worker. Jacket coordinates read from the outside. Cut and fill the same prism in print coordinates. SVG imports store bounded polygon rings with holes and reject geometry that cannot be printed. STL and STEP use the uncut shell as the union, with band and page relief included. Band shoulders use 45° channels beside the colored crests so the spine still prints flat.
- **3MF** serializes the exact preview arrays on the generation worker. It keeps per-body toolhead numbers. `bookFirstLayer` orders inks before their hosts per plate. Free assignment can create a cycle, which the panel reports. Open the file to apply its first-layer order.
- **Files:** `designFile.ts` validates structure before import. Series files retain shelf order and overrides with fresh IDs. Run `pnpm run gen:schema-docs` after schema edits. Use the descriptor migration for saved rows.
- **Preview cost:** derive outlines only below the triangle budget and share matching-bin geometry by size.
- **Latch:** the wall carries the radiused spring, and the lid edge carries the catch. The plan sets engagement and the Fit Kit clearance ladder. The spring stays on the page-block toolhead.
- **Bookshelf:** series reuse `variantOf` and the design library. Volumes inherit rows and columns and keep their thickness. Root edits and materialized volumes commit together. Batch export uses a dedicated generation bridge and one file per plate.
- **A book's saved row is a book from its first save** (`useDesignerInit`), and `useBookAutoSave` writes through `designSaveGate`.

## Traps

| Symptom                                        | Cause                                                                   |
| ---------------------------------------------- | ----------------------------------------------------------------------- |
| Bounds drift by a few hundredths of a mm       | `getBounds` pads curved faces. Check flush inlay depth on the mesh      |
| An extruded section lands mirrored along Y     | An `XZ` sketch at origin `o` extrudes over y from `−o − length` to `−o` |
| Zero shared volume where parts plainly collide | `sharedVolumeMm3` reads a failed boolean as zero: add a known hit       |
| The headless slicer turns or moves the pieces  | The CLI arranges a plain file. The desktop apps keep the layout         |
| The lid snaps open instead of swinging         | A canvas drawn on demand reports its idle time as the next frame delta  |
| A flat face shades as if it bulged             | Creased normals smooth the 15° edge of a round: pass `exactNormals`     |

## Checks

```bash
pnpm run test:run src/shared/utils/bookPlan scripts/schema/bookDesignExport.test.ts
pnpm exec vitest run --project generators src/features/generation/worker/generators/book/
pnpm run test:run src/features/bin-designer/components/Book
pnpm exec tsx --tsconfig tsconfig.app.json scripts/export-book-box.ts <out-dir>
pnpm exec tsx --tsconfig tsconfig.app.json scripts/sweep-book-sizes.ts
```
