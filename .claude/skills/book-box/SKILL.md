---
name: book-box
description: 'Book boxes: hinged, book-shaped cases that hold Gridfinity bins, generated in src/features/generation/worker/generators/book/ from src/shared/utils/bookPlan.ts. Load when touching bookPlan, bookBase, bookLid, bookBox, pinHinge, edgeRelief, the Book Fit Kit, BookFitProfile, scripts/export-book-*.ts or src/features/bin-designer/components/Book/, or when a book part does not fit, close, swing or seat a bin, or its preview stays on plain boxes.'
---

# Book box

This fork's feature, called a "Book box" in the app. "Bookfinity" is another maker's brand: never use it as a name, and never copy a dimension, mesh or layout from that model. Every number here comes from the Gridfinity spec or from this project's own test prints.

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
- Bodies of one piece touch and never overlap, so each can take its own toolhead. Do not fuse them for a 3MF.
- The pocket floor is the back cover. A bin's foot is taller than the pocket profile, so it lands there, and the interior height follows. `bookBox.test.ts` seats a real bin; change the stack only with that test.
- Build a solid as primitives fused oversize and trimmed last. Two solids fused while ending on one plane is what OCCT gets wrong.
- Edges are rounded by cutting (`edgeRelief.ts`): the kernel's fillet refuses a hinge leaf. Cutters must cross or nest, never touch: a round tangent to a face, or to another round at a corner, passes at most sizes and leaves an open mesh at a few. After changing a cutter, build every size (`scripts/sweep-book-sizes.ts`).

## In the designer

The `book` item kind, behind the `book_box` labs flag, kept out of the layout's bin registry.

- **One mesh, a face group per body.** `tag = BOOK_FACE_TAG_BASE + index` in `listBookBodies` order. A pose is a `bookGroupMove` on each rigid group. Color and toolhead edits reuse the geometry.
- **Boxes stand in** for the shell (`bookProxy.ts`). The exact mesh must carry the current `bookGeometryKey` and its shell must pass `bookPartsMatch`. The 3MF waits for that mesh. A second generation request would cancel the one the preview is waiting on.
- **Inlays** share `planBookInlays` between the panel and worker. Ink and cutters are clipped from the same prism, reflected to read from the bed face. STL and STEP use the uncut shell as the union.
- **3MF** keeps per-body toolhead numbers. `bookFirstLayer` orders inks before their hosts per plate. Free assignment can create a cycle, which the panel reports. Open the file to apply its first-layer order.
- **A book's saved row is a book from its first save** (`useDesignerInit`), and `useBookAutoSave` writes through `designSaveGate`.

## Traps

| Symptom                                        | Cause                                                                   |
| ---------------------------------------------- | ----------------------------------------------------------------------- |
| A bounds check fails by about 0.005 mm         | `getBounds` pads any solid with a curved face                           |
| An extruded section lands mirrored along Y     | An `XZ` sketch at origin `o` extrudes over y from `−o − length` to `−o` |
| Zero shared volume where parts plainly collide | `sharedVolumeMm3` reads a failed boolean as zero: add a known hit       |
| The headless slicer turns or moves the pieces  | The CLI arranges a plain file. The desktop apps keep the layout         |
| The lid snaps open instead of swinging         | A canvas drawn on demand reports its idle time as the next frame delta  |
| A flat face shades as if it bulged             | Creased normals smooth the 15° edge of a round: pass `exactNormals`     |

## Checks

```bash
pnpm run test:run src/shared/utils/bookPlan
pnpm exec vitest run --project generators src/features/generation/worker/generators/book/
pnpm run test:run src/features/bin-designer/components/Book
pnpm exec tsx --tsconfig tsconfig.app.json scripts/export-book-box.ts <out-dir>
pnpm exec tsx --tsconfig tsconfig.app.json scripts/sweep-book-sizes.ts
```
