# Book box design files

Enable Book box in Settings → Labs. In Saved designs, choose **Import** to paste or open a file. Use the designer’s **Book design JSON** button to export a standalone copy, or **Series JSON** in Bookshelf to export linked volumes together.

The file contains the editable design. Printer selection and export destinations come from the receiving app. Start from [a standalone book](examples/book-design-minimal.json) or [a series](examples/book-series-minimal.json), then validate it with `pnpm run validate:json`.

A book uses 42 mm columns and rows, 7 mm height units, and 21 mm pockets when `halfPockets` is on. Bin positions start at the tail and spine. Jacket positions are percentages of available travel and read from the outer face. Artwork rings use normalized coordinates with Y increasing down. The final edge closes back to the first vertex.

Volumes are ordered by their places in the array. The series root is at the zero-based `rootIndex`. Shared fields come from that book. Per-volume overrides claim individual shared fields, while the footprint, bin plan, title text, spine text and volume number remain local. An import creates fresh IDs for all volumes and restores their links together.

The importer also checks for repeated bin IDs, invalid polygon rings, more than 1,000 vertices in one decoration, and invalid series root references. A saved design can still contain a bin that needs moving or art that needs resizing before it can print. The editor shows these print checks.

A panel on either cover uses millimetres for width, height, corner radius, and outline width. Its fill uses `toolhead` and its outline uses `outlineToolhead`. Place artwork or lettering completely inside the fill with a 0.6 mm clearance and a contrasting toolhead. The cutaways and all inks share one flush inlay depth.

## Formats

<!-- schema:root:book-design.schema.json -->

<!-- generated:start -->

_No fixed properties._

<!-- generated:end -->

## Standalone book

<!-- schema:BookDesign -->

<a id="bookdesign"></a>

<!-- generated:start -->

| Field       | Type                       | Required | Default | Constraint  | Notes |
| ----------- | -------------------------- | -------- | ------- | ----------- | ----- |
| `type`      | `"gridfinity-book-design"` | yes      |         |             |       |
| `$schema`   | `string`                   |          |         |             |       |
| `version`   | `"1.0"`                    | yes      |         |             |       |
| `name`      | `string`                   | yes      |         | length >= 1 |       |
| `structure` | [`BookItem`](#bookitem)    | yes      |         |             |       |

<!-- generated:end -->

## Series

<!-- schema:BookSeries -->

<a id="bookseries"></a>

<!-- generated:start -->

| Field       | Type                                    | Required | Default | Constraint                | Notes |
| ----------- | --------------------------------------- | -------- | ------- | ------------------------- | ----- |
| `type`      | `"gridfinity-book-series"`              | yes      |         |                           |       |
| `$schema`   | `string`                                |          |         |                           |       |
| `version`   | `"1.0"`                                 | yes      |         |                           |       |
| `name`      | `string`                                | yes      |         | length >= 1, length <= 80 |       |
| `rootIndex` | `integer`                               | yes      |         | >= 0, <= 9007199254740991 |       |
| `books`     | [`BookSeriesEntry`](#bookseriesentry)[] | yes      |         | items >= 1                |       |

<!-- generated:end -->

## Series entry

<!-- schema:BookSeriesEntry -->

<a id="bookseriesentry"></a>

<!-- generated:start -->

| Field       | Type                              | Required | Default | Constraint  | Notes |
| ----------- | --------------------------------- | -------- | ------- | ----------- | ----- |
| `name`      | `string`                          | yes      |         | length >= 1 |       |
| `structure` | [`BookItem`](#bookitem)           | yes      |         |             |       |
| `overrides` | [`BookOverrides`](#bookoverrides) |          |         |             |       |

<!-- generated:end -->

## Book structure

<!-- schema:BookItem -->

<a id="bookitem"></a>

<!-- generated:start -->

| Field            | Type                              | Required | Default                                                                                                                          | Constraint   | Notes |
| ---------------- | --------------------------------- | -------- | -------------------------------------------------------------------------------------------------------------------------------- | ------------ | ----- |
| `kind`           | `"book"`                          | yes      |                                                                                                                                  |              |       |
| `schemaVersion`  | `1`                               | yes      |                                                                                                                                  |              |       |
| `columns`        | `integer`                         | yes      |                                                                                                                                  | >= 1, <= 6   |       |
| `rows`           | `integer`                         | yes      |                                                                                                                                  | >= 1, <= 7   |       |
| `heightUnits`    | `integer`                         | yes      |                                                                                                                                  | >= 3, <= 9   |       |
| `magnetId`       | `"4x3"` \| `"6x2"` \| `"6x3"`     | yes      |                                                                                                                                  |              |       |
| `closureMagnets` | `boolean`                         |          | `true`                                                                                                                           |              |       |
| `snapLatch`      | `boolean`                         |          | `false`                                                                                                                          |              |       |
| `volume`         | `string`                          |          | `""`                                                                                                                             | length <= 12 |       |
| `fit`            | [`BookFit`](#bookfit)             |          | `{"knuckleGapMm":0.2,"pinBoreExtraMm":0.15,"magnetBoreExtraMm":0.2,"lidClearanceMm":0.3,"padGapMm":0.5,"latchClearanceMm":0.25}` |              |       |
| `colors`         | [`BookColors`](#bookcolors)       |          | `{"1":"#3d5a80","2":"#e9e1cd","3":"#f7f2e8","4":"#d9a441"}`                                                                      |              |       |
| `toolheads`      | [`BookToolheads`](#booktoolheads) |          | `{"backCover":1,"pageBlock":1,"frontCover":1,"lidPanel":1,"spine":1,"title":1,"author":1,"spineText":1}`                         |              |       |
| `text`           | [`BookText`](#booktext)           |          | `{"title":{"text":"","capHeightMm":8},"author":{"text":"","capHeightMm":6},"spineText":{"text":"","capHeightMm":6}}`             |              |       |
| `jacket`         | [`BookJacket`](#bookjacket)       |          | `{"decorations":[],"bands":null,"pageTexture":false}`                                                                            |              |       |
| `halfPockets`    | `boolean`                         |          | `false`                                                                                                                          |              |       |
| `binMagnets`     | `boolean`                         |          | `false`                                                                                                                          |              |       |
| `bins`           | [`BookBin`](#bookbin)[]           |          | `[]`                                                                                                                             | items <= 168 |       |

<!-- generated:end -->

## Fit profile

<!-- schema:BookFit -->

<a id="bookfit"></a>

<!-- generated:start -->

| Field               | Type     | Required | Default | Constraint       | Notes |
| ------------------- | -------- | -------- | ------- | ---------------- | ----- |
| `knuckleGapMm`      | `number` | yes      |         | >= 0.1, <= 0.5   |       |
| `pinBoreExtraMm`    | `number` | yes      |         | >= 0.05, <= 0.55 |       |
| `magnetBoreExtraMm` | `number` | yes      |         | >= -0.1, <= 0.4  |       |
| `lidClearanceMm`    | `number` | yes      |         | >= 0.1, <= 0.8   |       |
| `padGapMm`          | `number` | yes      |         | >= 0.2, <= 1.5   |       |
| `latchClearanceMm`  | `number` |          | `0.25`  | >= 0.15, <= 0.5  |       |

<!-- generated:end -->

## Palette

<!-- schema:BookColors -->

<a id="bookcolors"></a>

<!-- generated:start -->

| Field | Type     | Required | Default | Constraint          | Notes |
| ----- | -------- | -------- | ------- | ------------------- | ----- |
| `1`   | `string` | yes      |         | `^#[0-9a-fA-F]{6}$` |       |
| `2`   | `string` | yes      |         | `^#[0-9a-fA-F]{6}$` |       |
| `3`   | `string` | yes      |         | `^#[0-9a-fA-F]{6}$` |       |
| `4`   | `string` | yes      |         | `^#[0-9a-fA-F]{6}$` |       |

<!-- generated:end -->

## Toolhead assignments

<!-- schema:BookToolheads -->

<a id="booktoolheads"></a>

<!-- generated:start -->

| Field        | Type                     | Required | Default | Constraint | Notes |
| ------------ | ------------------------ | -------- | ------- | ---------- | ----- |
| `backCover`  | `1` \| `2` \| `3` \| `4` | yes      |         |            |       |
| `pageBlock`  | `1` \| `2` \| `3` \| `4` | yes      |         |            |       |
| `frontCover` | `1` \| `2` \| `3` \| `4` | yes      |         |            |       |
| `lidPanel`   | `1` \| `2` \| `3` \| `4` | yes      |         |            |       |
| `spine`      | `1` \| `2` \| `3` \| `4` | yes      |         |            |       |
| `title`      | `1` \| `2` \| `3` \| `4` | yes      |         |            |       |
| `author`     | `1` \| `2` \| `3` \| `4` | yes      |         |            |       |
| `spineText`  | `1` \| `2` \| `3` \| `4` | yes      |         |            |       |

<!-- generated:end -->

## Lettering roles

<!-- schema:BookText -->

<a id="booktext"></a>

<!-- generated:start -->

| Field       | Type                                  | Required | Default | Constraint | Notes |
| ----------- | ------------------------------------- | -------- | ------- | ---------- | ----- |
| `title`     | [`BookTextSetting`](#booktextsetting) | yes      |         |            |       |
| `author`    | [`BookTextSetting`](#booktextsetting) | yes      |         |            |       |
| `spineText` | [`BookTextSetting`](#booktextsetting) | yes      |         |            |       |

<!-- generated:end -->

## Jacket placement

<!-- schema:BookPlacement -->

<a id="bookplacement"></a>

<!-- generated:start -->

| Field  | Type                                         | Required | Default | Constraint   | Notes |
| ------ | -------------------------------------------- | -------- | ------- | ------------ | ----- |
| `face` | `"backCover"` \| `"spine"` \| `"frontCover"` | yes      |         |              |       |
| `x`    | `number`                                     | yes      |         | >= 0, <= 100 |       |
| `y`    | `number`                                     | yes      |         | >= 0, <= 100 |       |
| `turn` | `0` \| `90`                                  | yes      |         |              |       |

<!-- generated:end -->

## Lettering style

<!-- schema:BookLetteringStyle -->

<a id="bookletteringstyle"></a>

<!-- generated:start -->

| Field         | Type                                                                                                                                                                                                              | Required | Default | Constraint  | Notes |
| ------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------- | ------- | ----------- | ----- |
| `capHeightMm` | `number`                                                                                                                                                                                                          | yes      |         | >= 1, <= 48 |       |
| `font`        | `"atkinson"` \| `"atkinson-bold"` \| `"jetbrains-mono"` \| `"jetbrains-mono-bold"` \| `"barlow-condensed"` \| `"poppins"` \| `"allerta-stencil"` \| `"source-serif"` \| `"source-serif-italic"` \| `"lilita-one"` |          |         |             |       |
| `placement`   | [`BookPlacement`](#bookplacement)                                                                                                                                                                                 |          |         |             |       |

<!-- generated:end -->

## Lettering

<!-- schema:BookTextSetting -->

<a id="booktextsetting"></a>

<!-- generated:start -->

| Field         | Type                                                                                                                                                                                                              | Required | Default | Constraint   | Notes |
| ------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------- | ------- | ------------ | ----- |
| `text`        | `string`                                                                                                                                                                                                          | yes      |         | length <= 80 |       |
| `capHeightMm` | `number`                                                                                                                                                                                                          | yes      |         | >= 1, <= 48  |       |
| `font`        | `"atkinson"` \| `"atkinson-bold"` \| `"jetbrains-mono"` \| `"jetbrains-mono-bold"` \| `"barlow-condensed"` \| `"poppins"` \| `"allerta-stencil"` \| `"source-serif"` \| `"source-serif-italic"` \| `"lilita-one"` |          |         |              |       |
| `placement`   | [`BookPlacement`](#bookplacement)                                                                                                                                                                                 |          |         |              |       |

<!-- generated:end -->

## Bin slot

<!-- schema:BookBin -->

<a id="bookbin"></a>

<!-- generated:start -->

| Field      | Type                     | Required | Default | Constraint                 | Notes |
| ---------- | ------------------------ | -------- | ------- | -------------------------- | ----- |
| `id`       | `string`                 | yes      |         | length >= 1, length <= 100 |       |
| `x`        | `number`                 | yes      |         | >= 0, <= 6, step 0.5       |       |
| `y`        | `number`                 | yes      |         | >= 0, <= 7, step 0.5       |       |
| `width`    | `number`                 | yes      |         | >= 0.5, <= 7, step 0.5     |       |
| `depth`    | `number`                 | yes      |         | >= 0.5, <= 7, step 0.5     |       |
| `height`   | `number`                 | yes      |         | >= 2, <= 9                 |       |
| `label`    | `string`                 | yes      |         | length <= 24               |       |
| `toolhead` | `1` \| `2` \| `3` \| `4` | yes      |         |                            |       |

<!-- generated:end -->

## Jacket

<!-- schema:BookJacket -->

<a id="bookjacket"></a>

<!-- generated:start -->

| Field         | Type                                                                                                                                                                                       | Required | Default | Constraint  | Notes |
| ------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | -------- | ------- | ----------- | ----- |
| `decorations` | [`BookTextDecoration`](#booktextdecoration) \| [`BookArtDecoration`](#bookartdecoration) \| [`BookMarkDecoration`](#bookmarkdecoration) \| [`BookPanelDecoration`](#bookpaneldecoration)[] | yes      |         | items <= 16 |       |
| `bands`       | `1` \| `2` \| `3` \| `4` \| `null`                                                                                                                                                         | yes      |         |             |       |
| `pageTexture` | `boolean`                                                                                                                                                                                  | yes      |         |             |       |

<!-- generated:end -->

## Artwork vertex

<!-- schema:BookArtPoint -->

<a id="bookartpoint"></a>

<!-- generated:start -->

| Field | Type     | Required | Default | Constraint | Notes |
| ----- | -------- | -------- | ------- | ---------- | ----- |
| `x`   | `number` | yes      |         | >= 0, <= 1 |       |
| `y`   | `number` | yes      |         | >= 0, <= 1 |       |

<!-- generated:end -->

## Artwork region

<!-- schema:BookArtRegion -->

<a id="bookartregion"></a>

<!-- generated:start -->

| Field   | Type                                | Required | Default | Constraint                | Notes |
| ------- | ----------------------------------- | -------- | ------- | ------------------------- | ----- |
| `outer` | [`BookArtPoint`](#bookartpoint)[]   | yes      |         | items >= 3, items <= 1000 |       |
| `holes` | [`BookArtPoint`](#bookartpoint)[][] | yes      |         | items <= 32               |       |

<!-- generated:end -->

## Artwork

<!-- schema:BookArtDecoration -->

<a id="bookartdecoration"></a>

<!-- generated:start -->

| Field                | Type                                         | Required | Default | Constraint              | Notes |
| -------------------- | -------------------------------------------- | -------- | ------- | ----------------------- | ----- |
| `face`               | `"backCover"` \| `"spine"` \| `"frontCover"` | yes      |         |                         |       |
| `x`                  | `number`                                     | yes      |         | >= 0, <= 100            |       |
| `y`                  | `number`                                     | yes      |         | >= 0, <= 100            |       |
| `turn`               | `0` \| `90`                                  | yes      |         |                         |       |
| `toolhead`           | `1` \| `2` \| `3` \| `4`                     | yes      |         |                         |       |
| `kind`               | `"art"`                                      | yes      |         |                         |       |
| `acceptedDetailLoss` | `boolean`                                    |          |         |                         |       |
| `sizeMm`             | `number`                                     | yes      |         | >= 1, <= 300            |       |
| `regions`            | [`BookArtRegion`](#bookartregion)[]          | yes      |         | items >= 1, items <= 32 |       |

<!-- generated:end -->

## Icon panel

<!-- schema:BookPanelDecoration -->

<a id="bookpaneldecoration"></a>

<!-- generated:start -->

| Field             | Type                            | Required | Default | Constraint     | Notes |
| ----------------- | ------------------------------- | -------- | ------- | -------------- | ----- |
| `face`            | `"frontCover"` \| `"backCover"` | yes      |         |                |       |
| `x`               | `number`                        | yes      |         | >= 0, <= 100   |       |
| `y`               | `number`                        | yes      |         | >= 0, <= 100   |       |
| `turn`            | `0` \| `90`                     | yes      |         |                |       |
| `toolhead`        | `1` \| `2` \| `3` \| `4`        | yes      |         |                |       |
| `kind`            | `"panel"`                       | yes      |         |                |       |
| `outlineToolhead` | `1` \| `2` \| `3` \| `4`        | yes      |         |                |       |
| `widthMm`         | `number`                        | yes      |         | >= 2, <= 300   |       |
| `heightMm`        | `number`                        | yes      |         | >= 2, <= 300   |       |
| `radiusMm`        | `number`                        | yes      |         | >= 0, <= 150   |       |
| `outlineMm`       | `number`                        | yes      |         | >= 0.6, <= 150 |       |

<!-- generated:end -->

## Decorative marks

<!-- schema:BookMarkDecoration -->

<a id="bookmarkdecoration"></a>

<!-- generated:start -->

| Field      | Type                                         | Required | Default | Constraint    | Notes |
| ---------- | -------------------------------------------- | -------- | ------- | ------------- | ----- |
| `face`     | `"backCover"` \| `"spine"` \| `"frontCover"` | yes      |         |               |       |
| `x`        | `number`                                     | yes      |         | >= 0, <= 100  |       |
| `y`        | `number`                                     | yes      |         | >= 0, <= 100  |       |
| `turn`     | `0` \| `90`                                  | yes      |         |               |       |
| `toolhead` | `1` \| `2` \| `3` \| `4`                     | yes      |         |               |       |
| `kind`     | `"frame"` \| `"guards"` \| `"rule"`          | yes      |         |               |       |
| `scale`    | `number`                                     | yes      |         | >= 15, <= 100 |       |

<!-- generated:end -->

## Additional text

<!-- schema:BookTextDecoration -->

<a id="booktextdecoration"></a>

<!-- generated:start -->

| Field         | Type                                                                                                                                                                                                              | Required | Default | Constraint   | Notes |
| ------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------- | ------- | ------------ | ----- |
| `face`        | `"backCover"` \| `"spine"` \| `"frontCover"`                                                                                                                                                                      | yes      |         |              |       |
| `x`           | `number`                                                                                                                                                                                                          | yes      |         | >= 0, <= 100 |       |
| `y`           | `number`                                                                                                                                                                                                          | yes      |         | >= 0, <= 100 |       |
| `turn`        | `0` \| `90`                                                                                                                                                                                                       | yes      |         |              |       |
| `toolhead`    | `1` \| `2` \| `3` \| `4`                                                                                                                                                                                          | yes      |         |              |       |
| `kind`        | `"text"`                                                                                                                                                                                                          | yes      |         |              |       |
| `text`        | `string`                                                                                                                                                                                                          | yes      |         | length <= 80 |       |
| `capHeightMm` | `number`                                                                                                                                                                                                          | yes      |         | >= 1, <= 48  |       |
| `font`        | `"atkinson"` \| `"atkinson-bold"` \| `"jetbrains-mono"` \| `"jetbrains-mono-bold"` \| `"barlow-condensed"` \| `"poppins"` \| `"allerta-stencil"` \| `"source-serif"` \| `"source-serif-italic"` \| `"lilita-one"` |          |         |              |       |

<!-- generated:end -->

## Volume overrides

<!-- schema:BookOverrides -->

<a id="bookoverrides"></a>

<!-- generated:start -->

| Field                   | Type                                                                                                                                                                                       | Required | Default | Constraint       | Notes |
| ----------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | -------- | ------- | ---------------- | ----- |
| `decorations`           | [`BookTextDecoration`](#booktextdecoration) \| [`BookArtDecoration`](#bookartdecoration) \| [`BookMarkDecoration`](#bookmarkdecoration) \| [`BookPanelDecoration`](#bookpaneldecoration)[] |          |         | items <= 16      |       |
| `bands`                 | `1` \| `2` \| `3` \| `4` \| `null`                                                                                                                                                         |          |         |                  |       |
| `pageTexture`           | `boolean`                                                                                                                                                                                  |          |         |                  |       |
| `fit.knuckleGapMm`      | `number`                                                                                                                                                                                   |          |         | >= 0.1, <= 0.5   |       |
| `fit.pinBoreExtraMm`    | `number`                                                                                                                                                                                   |          |         | >= 0.05, <= 0.55 |       |
| `fit.magnetBoreExtraMm` | `number`                                                                                                                                                                                   |          |         | >= -0.1, <= 0.4  |       |
| `fit.lidClearanceMm`    | `number`                                                                                                                                                                                   |          |         | >= 0.1, <= 0.8   |       |
| `fit.padGapMm`          | `number`                                                                                                                                                                                   |          |         | >= 0.2, <= 1.5   |       |
| `fit.latchClearanceMm`  | `number`                                                                                                                                                                                   |          |         | >= 0.15, <= 0.5  |       |
| `color.1`               | `string`                                                                                                                                                                                   |          |         | `^#[0-9a-f]{6}$` |       |
| `color.2`               | `string`                                                                                                                                                                                   |          |         | `^#[0-9a-f]{6}$` |       |
| `color.3`               | `string`                                                                                                                                                                                   |          |         | `^#[0-9a-f]{6}$` |       |
| `color.4`               | `string`                                                                                                                                                                                   |          |         | `^#[0-9a-f]{6}$` |       |
| `tool.backCover`        | `1` \| `2` \| `3` \| `4`                                                                                                                                                                   |          |         |                  |       |
| `tool.pageBlock`        | `1` \| `2` \| `3` \| `4`                                                                                                                                                                   |          |         |                  |       |
| `tool.frontCover`       | `1` \| `2` \| `3` \| `4`                                                                                                                                                                   |          |         |                  |       |
| `tool.lidPanel`         | `1` \| `2` \| `3` \| `4`                                                                                                                                                                   |          |         |                  |       |
| `tool.spine`            | `1` \| `2` \| `3` \| `4`                                                                                                                                                                   |          |         |                  |       |
| `tool.title`            | `1` \| `2` \| `3` \| `4`                                                                                                                                                                   |          |         |                  |       |
| `tool.author`           | `1` \| `2` \| `3` \| `4`                                                                                                                                                                   |          |         |                  |       |
| `tool.spineText`        | `1` \| `2` \| `3` \| `4`                                                                                                                                                                   |          |         |                  |       |
| `titleStyle`            | [`BookLetteringStyle`](#bookletteringstyle)                                                                                                                                                |          |         |                  |       |
| `author`                | [`BookTextSetting`](#booktextsetting)                                                                                                                                                      |          |         |                  |       |
| `spineStyle`            | [`BookLetteringStyle`](#bookletteringstyle)                                                                                                                                                |          |         |                  |       |
| `magnetId`              | `"4x3"` \| `"6x2"` \| `"6x3"`                                                                                                                                                              |          |         |                  |       |
| `closureMagnets`        | `boolean`                                                                                                                                                                                  |          |         |                  |       |
| `snapLatch`             | `boolean`                                                                                                                                                                                  |          |         |                  |       |

<!-- generated:end -->
