---
title: Book boxes
description: 'Design a hinged case shaped like a hardback book that holds Gridfinity bins, check how it prints on your bed, and export it for your slicer.'
questions:
  - 'Can I make a case that looks like a book and holds my bins?'
  - 'Will the pieces of my book box fit on one print plate?'
  - 'How do I make and print a series of book boxes?'
sources:
  - src/core/labs/features.ts
  - src/features/bin-designer/components/Bookshelf/
  - src/features/bin-designer/components/Book/
  - src/features/bin-designer/components/DesignListDialog/DesignListHeader.tsx
  - src/features/bin-designer/hooks/useBookAutoSave.ts
  - src/features/generation/export/bookExport.ts
  - src/shared/items/book/designFile.ts
  - src/shared/types/book.ts
  - src/shared/constants/bookFit.ts
  - src/shared/components/BookFromSelectionButton/
  - src/shared/utils/bookBinPlates.ts
  - src/shared/utils/bookBodies.ts
  - src/shared/utils/bookBatchPlates.ts
  - src/shared/utils/bookPlan.ts
  - src/shared/utils/bookPlates.ts
  - src/shared/printSettings/printerBedPresets.ts
---

# Book boxes

A **book box** is a case shaped like a hardback book. It stands on a shelf with its spine out, and it opens like a book: a hinge joins the spine to each cover. Inside is a Gridfinity grid, so your bins click in and stay in place.

Book boxes are a [Labs](../settings/labs#book-boxes) feature. Use the Book Fit Kit to check the fit on your printer before printing a full book.

## Start a book box

1. Open Settings, select <Ui k="settings.tabs.labs" />, and turn on **Book Boxes**.
2. Open the [bin designer](https://gridfinitylayouttool.com/designer).
3. Open your saved designs. Use <Ui k="binDesigner.openDesignList" /> on a computer or tap the design name on a phone.
4. In <Ui k="binDesigner.savedDesigns" />, click <Ui k="bookBox.new" />.

The settings sit beside the 3D view on a computer and below it on a phone or portrait tablet. Scroll inside the panel. A wide bin plan scrolls sideways within its own area. A book box saves to your saved designs as you change it, and you open it again from the same list.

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

## Fill the book

In <Ui k="bookBox.inside.title" />, use <Ui k="bookBox.inside.add" /> to make a matching bin or <Ui k="bookBox.inside.fill" /> to fill all empty pockets. New bins use the book's full interior height with a stacking lip. Select a bin to change its size, label, or toolhead. Click an empty cell to move its lower-left corner there. The open 3D view shows the bins on the pocket floor. Use <Ui k="bookBox.inside.saveCopy" /> to save a separate editable design in the bin designer.

Turn on <Ui k="bookBox.inside.half" /> for 21 mm placement steps. Matching bins use a 21 mm grid so each foot takes a magnet at the pocket center. Existing bins on a 42 mm grid can seat in these pockets if they have half sockets. Whole-cell feet fit the standard 42 mm pockets. If a sizing or pocket change leaves some planned bins without a seat, move, resize, or remove them before export.

<Ui k="bookBox.inside.magnets" /> adds blind pockets to the floor for 6 × 2 mm magnets. Matching bins get pockets at the same centers. Press a magnet into each floor pocket you want to use and install its mate in the bin with opposite poles facing.

To start from the layout planner, select one or more bins and choose <Ui k="bookBox.selection.create" /> in the inspector. The book uses the selection's sizes and labels. Bins that cannot keep their relative positions within the book are rearranged on its grid. The book must fit a 270 × 270 mm bed and use the standard 42 mm grid and 7 mm height units.

## Choose the closure

Round magnets hold the lid shut. Under <Ui k="bookBox.closure.title" />, pick the <Ui k="bookBox.magnet.label" /> you have. Each size is diameter × height:

- 4 × 3 mm
- 6 × 2 mm
- 6 × 3 mm

The panel shows how many magnets the book needs. Turn off <Ui k="bookBox.closure.magnets" /> to omit the bores.

<Ui k="bookBox.closure.latch" /> adds a flexible tab to the fore-edge wall and a recessed catch to the lid. Use it with the magnets or on its own. Press the lid shut until the tab snaps over the catch. Pull the tab outward while lifting the lid to open it. The latch prints in the wall and lid colors. It keeps the three-piece assembly and uses the same plates.

## Add lettering and colors

Use <Ui k="bookBox.inlay.section" /> for the title and author on the front cover and a separate line along the spine. Leave a field blank to omit it. The lettering fills matching pockets and prints flush with the outer face. You can change each field's capital height. If the text is too small, too fine or too large for its space, the panel shows what to fix before export.

Under <Ui k="bookBox.color.section" />, click a swatch to set the preview color for each of the four toolheads. The covers and spine start on T1 (Cover), the page block and inner lid panel on T2 (Paper), and the text on T3 (Ink). T4 (Accent) is available for any part. Books saved before toolhead settings still open with their original single-toolhead assignment. Use the picker beside a part to assign it to any toolhead, including the three text inlays.

## Design the jacket

Open <Ui k="bookBox.jacket.editor" /> under <Ui k="bookBox.inlay.section" />. The board shows the back cover, spine, and front cover as they read from the outside. Select a face to add lettering, a frame, corner guards, a decorative rule, a rounded icon panel, or SVG art. Select a layer on the board or in the layer picker. Drag to move it in 5% steps, or use the position fields and alignment buttons. The size, face, rotation, and typeface controls apply to the selected layer. The display and serif fonts download when used. Lilita One is a heavy display sans-serif.

Dashed lines mark the printable area. Allow 4 mm at the edges, extra room next to the hinges, and clearance over the lid magnets. Shaded spine strips reserve space for the bands when enabled. Capitals need at least 6 mm of height, and lines and gaps need at least 0.6 mm. If a layer is too fine, crosses a keep-out, or crowds another layer, follow the warning before exporting.

An <Ui k="bookBox.jacket.panel" /> can go on either cover. Set its width, height, corner radius and outline width in the jacket editor. Assign the fill and outline toolheads under <Ui k="bookBox.color.section" />. Place lettering or art fully inside the outline, leaving at least 0.6 mm around it and using a different toolhead from the fill.

For the illustrated preset, set the title, subtitle in the author field, and cover color. Choose an SVG, then select <Ui k="bookBox.jacket.illustrated" />. The preset needs at least 2 columns and 3 rows. Confirm the replacement of the jacket, lettering, colors and toolheads.

To import an SVG, select a face, use <Ui k="bookBox.jacket.chooseSvg" />, then place it on that face. The importer turns filled artwork into a single ink layer. Dark fills add ink and light fills cut it away in SVG paint order. Assign each imported layer its toolhead in <Ui k="bookBox.color.section" />. Export closed filled paths from your drawing app and convert text and strokes to outlines first. The importer supports nested transforms and holes. Curves are simplified within 0.12% of the artwork span where possible, or up to 0.30% to fit the 1,000-vertex limit. <Ui k="bookBox.jacket.makePrintable" /> tries to widen white gaps and thicken ink lines at print size. A repair must preserve at least 85% of the filled-area overlap and 80% of sampled narrow lines and gaps in each colour. It matches shapes and holes individually and rejects broken rims. Only small details up to 1.8 mm² can be removed. The editor counts changed areas and shows a before-and-after comparison when a detail is removed. Try a larger panel to keep more detail, or turn repair off to check the original. <Ui k="bookBox.jacket.useAnyway" /> saves the printable candidate and records that you accepted its changes. The importer rejects invalid contours, scripts, embedded HTML, images, references, unsupported effects, artwork too fine for the face, and files over 128 KiB. Saved designs and series store the artwork as coordinates.

<Ui k="bookBox.jacket.classic" /> sets serif lettering, front and back frames, raised spine bands, and page texture. <Ui k="bookBox.jacket.modern" /> sets sans-serif lettering, corner guards, and a rule. Applying a template replaces the jacket layers and keeps the title, author, and spine wording. Undo restores the prior jacket.

<Ui k="bookBox.jacket.bands" /> adds two spine bands with sloped grooves alongside their flat crests. <Ui k="bookBox.jacket.pages" /> cuts shallow grooves across the three exposed page edges. Both details print in the regular flat pose without supports.

## Tune the fit

Under <Ui k="bookBox.fit.title" />, adjust the gaps between hinge knuckles and above the bins, the lid side clearance, and the extra diameter of the pin and magnet bores. The settings save with this book. <Ui k="bookBox.fit.reset" /> restores the default clearances.

<Ui k="bookBox.fit.exportKit" /> downloads a ZIP containing two 3MF plates. Print the mechanical plate to try different pin and magnet bore diameters, then enter the matching extra diameters from the coupons. The mechanical plate includes four matching pairs of spring and catch coupons, marked 0.15, 0.25, 0.35, and 0.50 mm. The smaller numbers grip more deeply. Turn the catch over and hold it over the spring block with the fore-edges aligned, as on a closed book. Try snapping each pair together and opening it repeatedly. Set <Ui k="bookBox.fit.latchClearance" /> to the value on the pair that holds securely and releases comfortably. The color plate helps you check small lettering, lines and alignment between toolheads.

## Look at the book

The bar below the 3D view poses the book:

| View                             | What you see                          |
| -------------------------------- | ------------------------------------- |
| <Ui k="bookBox.view.closed" />   | <Ui k="bookBox.view.closedTitle" />   |
| <Ui k="bookBox.view.open" />     | <Ui k="bookBox.view.openTitle" />     |
| <Ui k="bookBox.view.exploded" /> | <Ui k="bookBox.view.explodedTitle" /> |
| <Ui k="bookBox.view.plate" />    | <Ui k="bookBox.view.plateTitle" />    |

In the <Ui k="bookBox.view.open" /> and <Ui k="bookBox.view.exploded" /> views, the slider sets the <Ui k="bookBox.view.lidAngle" /> from 0 to 180 degrees. Up to 90 degrees, only the lid moves. Past 90 degrees, the spine leans back with the lid. At 180 degrees, the book lies open and flat.

The buttons on the right turn the camera. Press <kbd>1</kbd> to <kbd>4</kbd> for the front, side, top and isometric views, and press <kbd>F</kbd> to fit the book in the view.

## Check the print bed

A book box prints as three pieces:

- The **base** is the back cover with the pages and the grid.
- The **spine** is a flat strip with half of a hinge on each long edge.
- The **lid** is the front cover.

Each piece prints flat with its outer face on the bed. After the print, a pin of filament joins the spine to each cover. Every size of book prints this way.

Under <Ui k="bookBox.print.title" />, pick your <Ui k="printBedInput.printerLabel" /> or type the size of your <Ui k="settings.printBed" />. This is the same print bed that your layout uses. The panel then tells you how the pieces fit:

- <Ui k="bookBox.print.onePlate" />
- The number of plates that the three pieces need, if one plate is too small for them.
- A warning, if a piece is larger than the bed. Make the book smaller, or pick a larger bed.

On a plate, the tool keeps the pieces as they are when it can. It turns a piece by a quarter turn only when that saves a plate.

Click <Ui k="bookBox.print.showPlates" /> to see the pieces and bins on their plates as they export. A bed that is too small for its piece shows a red outline.

<Screenshot id="designer-book-boxes-plates" alt="The Print section with a 270 mm bed and the message that all three pieces fit on one plate. The 3D view shows the base, the spine and the lid side by side on one print bed." spec="A new book box at 2 columns, 3 rows and 4U with the Snapmaker U1 picked as the printer. Click Show plates. Crop to the Print section and the 3D view." />

## Export the files

The <Ui k="bookBox.print.title" /> section has three export buttons:

| Button                             | What you get                                                                                                                              |
| ---------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------- |
| <Ui k="workshop.export.threeMf" /> | One 3MF file with the pieces in place on the plate. A book that needs more than one plate downloads as a ZIP with one 3MF for each plate. |
| <Ui k="workshop.export.stl" />     | A ZIP with one STL file for each piece                                                                                                    |
| <Ui k="workshop.export.step" />    | A STEP file to edit in CAD                                                                                                                |

Use the 3MF file for a print in more than one color. Open it as a project in Snapmaker Orca or OrcaSlicer. The named parts arrive on their assigned toolheads, which use the filament colors from your slicer. The file also sets the first-layer order so the inks print before their surrounding colors. Opening the file applies that plate setting. Importing it into an open project carries the assignments only.

Each plate has one first-layer order. If two inlays need opposite orders on the same plate, the panel warns you. Change a toolhead assignment to let both inlays print first.

The tool-change height in the panel estimates the last height at which a plate needs a change. The slicer calculates the actual time and filament use. STL and STEP keep the relief and give you three single-material pieces. Use 3MF for visible flush artwork and lettering.

For a book with bins, all three formats download one ZIP with a file per plate. Bin plates group bins by toolhead, so each bin plate prints in one color. Pick the Snapmaker U1 preset for the 270 × 270 mm layout. Open 3MF plate files individually in the slicer to carry over their toolhead assignments.

The 3MF export uses the exact shape. If you click the button while the shape is not ready, the export waits for it.

## Organize and print a series

Open <Ui k="bookBox.shelf.title" /> from the tool switcher or search for it in the command palette. Select a spine to open its controls. You can open, duplicate, move, or delete that book. Use the search field and page controls to browse a large collection.

To start a series, select a book, enter a <Ui k="bookBox.series.name" />, and choose <Ui k="bookBox.series.create" />. This book supplies the shelf height and depth, artwork, lettering style, colors, toolheads, and fit. Select another book and use <Ui k="bookBox.series.add" /> to inherit those settings. Each volume keeps its own thickness so it can hold different bin heights. It also keeps its title, spine wording, volume number, pocket grid, and bins. Set the volume number in the book editor to print it on the spine.

Edit the original book to resize the whole series or change its magnet size, magnet bore clearance, or latch settings. These settings determine how far the fore-edge reaches. A smaller shelf footprint can leave some bins outside the pockets. Move or remove those bins before exporting them. Editing a shared style or fit setting on a volume overrides it for that volume. Choose <Ui k="bookBox.series.reset" /> beside an override to restore the current series setting. Deleting the shared book leaves the other volumes as standalone books with their current appearance.

Choose 3MF, STL, or STEP next to a series to export all its volumes. To export a custom selection, check books on the shelf and use the format buttons above it. The ZIP contains one file per 270 × 270 mm plate. Plates may combine book pieces and bins from several volumes. 3MF keeps the toolhead assignments and reserves space for the U1 prime tower on multicolor plates. Open each 3MF individually in your slicer. Use <Ui k="common.cancel" /> to stop an export in progress.

## Save and import editable designs

In <Ui k="bookBox.print.title" />, choose <Ui k="bookBox.file.exportBook" /> for an editable standalone copy. On the Bookshelf, choose <Ui k="bookBox.file.exportSeries" /> next to a series to save all its volumes, their order, and their shared settings and overrides.

Open <Ui k="binDesigner.savedDesigns" /> and choose <Ui k="common.import" /> to open a file or paste its JSON. Import creates a new book or a new series with fresh links. If validation highlights a field, the path identifies where to fix the file. The receiving app uses its own print bed and export settings.

## Put it together

You need a short length of 1.75 mm filament. Any filament of that size works as a hinge pin. The <Ui k="bookBox.assembly.title" /> section of the panel shows how long each of the two pins is.

1. Print the three pieces as they lie on the plate, without supports.
2. If you enabled closure magnets, press the magnets into the lid and into the wall that the lid closes on. Turn each pair so that the two magnets pull at each other.
3. Hold the spine against the base so that the knuckles of the two pieces fit between each other.
4. Find the end of the hinge with the wider hole. Push the filament into that hole until it stops. The hole gets narrow at the far end, and the filament wedges there.
5. Cut the filament off level with the cover.
6. Join the lid to the other edge of the spine in the same way.

To take the book apart, push a thin wire into the small hole at the far end of a hinge. The wire pushes the pin back out.

If the pin binds or rattles, use the Fit Kit to choose a different extra pin bore diameter in <Ui k="bookBox.fit.title" />.

## Limits

- Book boxes live in this device’s library. Share an editable copy using the JSON export.
- You can't place a book box in a layout.
