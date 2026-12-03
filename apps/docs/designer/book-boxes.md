---
title: Book boxes
description: 'Design a hinged case shaped like a hardback book that holds Gridfinity bins, check how it prints on your bed, and export it for your slicer.'
questions:
  - 'Can I make a case that looks like a book and holds my bins?'
  - 'Will both pieces of my book box fit on one print plate?'
  - 'How do I print the covers of my book box in another color?'
sources:
  - src/core/labs/features.ts
  - src/features/bin-designer/components/Book/
  - src/features/bin-designer/components/DesignListDialog/DesignListHeader.tsx
  - src/features/bin-designer/hooks/useBookAutoSave.ts
  - src/features/generation/export/bookExport.ts
  - src/shared/types/book.ts
  - src/shared/constants/bookFit.ts
  - src/shared/utils/bookBodies.ts
  - src/shared/utils/bookPlan.ts
  - src/shared/utils/bookPlates.ts
  - src/shared/printSettings/printerBedPresets.ts
---

# Book boxes

A **book box** is a case shaped like a hardback book. It stands on a shelf with its spine out, and it opens on a hinge like a book. Inside is a Gridfinity grid, so your bins click in and stay in place.

Book boxes are a [Labs](../settings/labs#book-boxes) feature. They are not finished, and the fit of the hinge, the catch and the magnets can still change.

## Start a book box

1. Open Settings, select <Ui k="settings.tabs.labs" />, and turn on **Book Boxes**.
2. Open the [bin designer](https://gridfinitylayouttool.com/designer).
3. Open your saved designs. On a computer, click the icon button next to the design name. Its tooltip reads <Ui k="binDesigner.openDesignList" />.
4. In <Ui k="binDesigner.savedDesigns" />, click <Ui k="bookBox.new" />.

The panel on the left holds the settings. The 3D view on the right shows the book. A book box saves to your saved designs as you change it, and you open it again from the same list.

<Screenshot id="designer-book-boxes-start" alt="Clicking Designs in the header, then New book box in Saved designs. A book box opens with its lid swung open, and the panel shows Size, Closure, Print and Assembly." spec="Bin designer at 1600 x 960 with Book Boxes on in Labs. Click Designs, then New book box. End on the new book box with the lid open." />

## Set the size

The size of a book box is the size of the grid it holds. Under <Ui k="common.size" />, set three numbers:

| Setting                            | What it sets                                                                 | Range  |
| ---------------------------------- | ---------------------------------------------------------------------------- | ------ |
| <Ui k="bookBox.size.columns" />    | Grid cells from the spine to the edge where the book opens                   | 1 to 6 |
| <Ui k="bookBox.size.rows" />       | Grid cells along the spine                                                   | 1 to 7 |
| <Ui k="bookBox.size.height" /> (U) | The tallest bin the book closes over, in height units, with its stacking lip | 3 to 9 |

Below the fields, the panel shows the outer size of the closed book in millimeters. The covers and the grid below the bins add to the height, so the book is taller than its bins.

The 3D view shows plain boxes at once when you change a size. The exact shape replaces them some seconds later. While it is not ready, the view reads <Ui k="bookBox.preview.refining" />.

## Pick the magnets

Round magnets hold the lid shut. Under <Ui k="bookBox.closure.title" />, pick the <Ui k="bookBox.magnet.label" /> you have. Each size is diameter × height:

- 4 × 3 mm
- 6 × 2 mm
- 6 × 3 mm

The panel shows how many magnets the book needs.

## Look at the book

The bar below the 3D view poses the book:

| View                             | What you see                          |
| -------------------------------- | ------------------------------------- |
| <Ui k="bookBox.view.closed" />   | <Ui k="bookBox.view.closedTitle" />   |
| <Ui k="bookBox.view.open" />     | <Ui k="bookBox.view.openTitle" />     |
| <Ui k="bookBox.view.exploded" /> | <Ui k="bookBox.view.explodedTitle" /> |
| <Ui k="bookBox.view.plate" />    | <Ui k="bookBox.view.plateTitle" />    |

In the <Ui k="bookBox.view.open" /> and <Ui k="bookBox.view.exploded" /> views, the slider sets the <Ui k="bookBox.view.lidAngle" /> from 0 to 180 degrees.

The buttons on the right turn the camera. Press <kbd>1</kbd> to <kbd>4</kbd> for the front, side, top and isometric views, and press <kbd>F</kbd> to fit the book in the view.

## Check the print bed

A book box prints as two pieces. The **base** is the back cover with the pages and the grid. The **lid and spine** is the front cover with the spine, and the hinge between them prints in place.

Under <Ui k="bookBox.print.title" />, pick your <Ui k="printBedInput.printerLabel" /> or type the size of your <Ui k="settings.printBed" />. This is the same print bed that your layout uses. The panel then tells you how the pieces fit:

- <Ui k="bookBox.print.onePlate" />
- <Ui k="bookBox.print.twoPlates" />
- A warning, if a piece is larger than the bed. Make the book smaller, or pick a larger bed.

Click <Ui k="bookBox.print.showPlates" /> to see the pieces on the bed as they export. A bed that is too small for its piece shows a red outline.

<Screenshot id="designer-book-boxes-plates" alt="The Print section with a 270 mm bed and the message that both pieces fit on one plate. The 3D view shows the base and the lid with its spine side by side on one print bed." spec="A new book box at 2 columns, 3 rows and 4U with the Snapmaker U1 picked as the printer. Click Show plates. Crop to the Print section and the 3D view." />

## Export the files

The <Ui k="bookBox.print.title" /> section has three export buttons:

| Button                             | What you get                                                                                                                     |
| ---------------------------------- | -------------------------------------------------------------------------------------------------------------------------------- |
| <Ui k="workshop.export.threeMf" /> | One 3MF file with the pieces in place on the plate. A book that needs two plates downloads as a ZIP with one 3MF for each plate. |
| <Ui k="workshop.export.stl" />     | A ZIP with one STL file for each piece                                                                                           |
| <Ui k="workshop.export.step" />    | A STEP file to edit in CAD                                                                                                       |

Use the 3MF file for a print in more than one color. In the 3MF, each piece is a set of named parts: the back cover, the page block, the front cover, the lid panel and the spine. In your slicer, give each part its own filament. All parts start on the first filament.

The 3MF export uses the exact shape. If you click the button while the shape is not ready, the export waits for it.

## Put it together

1. Print both pieces as they lie on the plate, without supports.
2. Press the magnets into the lid and into the wall that the lid closes on. Turn each pair so that the two magnets pull at each other.
3. Slide the spine down onto the rails of the base until it clicks.

## Limits

- A book box stays on this device. It doesn't sync to your account, and you can't share it.
- You can't place a book box in a layout.
- The preview shows the covers and the pages in fixed colors. Your slicer sets the real colors.
