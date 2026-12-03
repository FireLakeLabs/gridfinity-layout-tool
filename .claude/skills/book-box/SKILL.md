---
name: book-box
description: 'Book boxes: hinged, book-shaped cases that hold Gridfinity bins, generated in src/features/generation/worker/generators/book/ from src/shared/utils/bookPlan.ts. Load when touching bookPlan, bookBase, bookLid, bookBox, coneHinge, dovetailJoint, the Book Fit Kit, BookFitProfile or scripts/export-book-*.ts, or when a book part does not fit, close, swing or seat a bin.'
---

# Book box

The feature this fork exists for. The app calls it a "Book box". "Bookfinity" is another maker's brand: never use it as a name, and never copy a dimension, mesh or layout from that model. Every number here comes from the Gridfinity spec or from this project's own test prints.

## Shape

Two printed pieces, five bodies, no supports:

- **Base**, printed as it stands: the back cover, and the page block on it (walls, pocket grid, dovetail rails and snap arms on the spine wall, magnet bores in the fore-edge wall).
- **Lid and spine**, printed flat and face down as one piece, joined by a print-in-place cone hinge: the front cover, its inner panel, and the spine.

The spine slides down the rails and a barb on it drops under the roof of a pocket in each snap arm. That roof is a bridge, the only flat face pointing down that an upright print can make. A 45° face there would let the spine ride back out.

## Rules

- `resolveBookPlan` owns every dimension. A builder that derives a size of its own will disagree with a readout.
- Two frames, both described at the top of `bookPlan.ts`: the assembled frame (base) and the hinge frame (lid and spine). `spineInBook` and `lidInBook` carry a hinge-frame solid into the book. Prefer them to a new transform.
- Clearances belong to the printer and live in `BookFitProfile`. A fit that fails is fixed there, never in a mesh. The hinge, dovetail and magnet values were read off a printed Fit Kit; the lid's two are estimates.
- Bodies of one piece touch and never overlap, so each can take its own toolhead. Do not fuse them for a 3MF.
- The pocket floor is the back cover. A bin's foot is taller than the pocket profile, so it lands there, and the interior height follows. `bookBox.test.ts` seats a real bin; change the stack only with that test.
- Build a solid as primitives fused oversize and trimmed last. Two solids fused while ending on one plane is what OCCT gets wrong.

## Traps

| Symptom                                        | Cause                                                                   |
| ---------------------------------------------- | ----------------------------------------------------------------------- |
| A bounds check fails by about 0.005 mm         | `getBounds` pads any solid with a curved face                           |
| An extruded section lands mirrored along Y     | An `XZ` sketch at origin `o` extrudes over y from `−o − length` to `−o` |
| Zero shared volume where parts plainly collide | `sharedVolumeMm3` reads a failed boolean as zero: add a known hit       |
| The headless slicer turns or moves the pieces  | The CLI arranges a plain file. The desktop apps keep the layout         |

## Checks

```bash
pnpm run test:run src/shared/utils/bookPlan
pnpm exec vitest run --project generators src/features/generation/worker/generators/book/
pnpm exec tsx --tsconfig tsconfig.app.json scripts/export-book-box.ts <out-dir>
```
