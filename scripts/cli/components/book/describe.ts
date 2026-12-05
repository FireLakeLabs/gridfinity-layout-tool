import { readFile } from 'node:fs/promises';
import { generateBookSchema } from '../../../schema/bookSchema';
import {
  BOOK_HINGE_PIN_DIAMETER_MM,
  BOOK_INLAY_MIN_CAP_HEIGHT_MM,
  BOOK_INLAY_MIN_LINE_MM,
  BOOK_MAGNET_SIZES,
} from '@/shared/constants/bookFit';
import { GRIDFINITY_SPEC } from '@/shared/printSettings/gridfinityGeometry';
import { DEFAULT_BOOK_STRUCTURE, BOOK_TOOLHEADS } from '@/shared/types/book';
import { BOOK_ART_VERTEX_LIMIT } from '@/shared/types/bookJacket';
import type { BookJacket } from '@/shared/types/bookJacket';
import { bookTemplate } from '@/shared/utils/bookTemplates';
import type { BookTemplate } from '@/shared/utils/bookTemplates';
import { BOOK_INLAY_FONT } from '@/shared/utils/bookInlays';
import { BOOK_BODY_ROLES } from '@/shared/utils/bookSettings';
import { BOOK_DESIGN_TYPE, BOOK_FILE_SCHEMA_ID } from '@/shared/items/book/serializeBookDesign';

const lettering = {
  text: 'Lettering to print, or an empty string to omit it',
  font: `Bundled typeface, using ${BOOK_INLAY_FONT} when omitted`,
  capHeightMm: 'Uppercase letter height in millimetres',
  placement: 'Optional jacket position, using the role’s built-in slot when omitted',
};
const placement = {
  face: 'Outside face on which to place the inlay',
  x: 'Horizontal position as a percent of usable travel as viewed from outside',
  y: 'Vertical position as a percent of usable travel from head toward tail',
  turn: 'Rotation in degrees',
};
const decoration = { ...placement, toolhead: 'One-based inlay filament slot' };
const designFields = {
  type: 'Discriminator for the design document',
  $schema: 'Optional schema URI for JSON editors',
  version: 'Version of the design document format',
  name: 'Display name for the design library',
  structure: 'Printable Book box settings',
};

const meanings: Readonly<Record<string, Readonly<Record<string, string>>>> = {
  BookDesign: designFields,
  BookItem: {
    kind: 'Item kind for the designer',
    schemaVersion: 'Version of the Book box settings',
    columns: 'Number of Gridfinity columns across the book',
    rows: 'Number of Gridfinity rows along the book',
    heightUnits: 'Nominal height of matching bins in Gridfinity height units',
    magnetId: 'Closure magnet size; changes the fore-edge wall geometry',
    closureMagnets: 'Add a pair of magnet pockets on both the base and lid',
    snapLatch: 'Add a printed spring and catch on the fore-edge',
    volume: 'Volume label, appended to the spine lettering',
    fit: 'Printer-specific clearances in millimetres',
    colors: 'Preview palette keyed by the one-based toolhead slot',
    toolheads: 'Assign a filament slot to each shell and lettering role',
    text: 'Set title, author and spine lettering',
    jacket: 'Configure decorative inlays, spine bands and page texture',
    halfPockets: 'Enable half-unit pockets and half-unit bin positions and sizes',
    binMagnets: 'Add magnet bores in the pocket floor independently of closure magnets',
    bins: 'Matching bins to place in the cavity and include on their own print plates',
  },
  BookFit: {
    knuckleGapMm: 'Axial gap between adjacent hinge knuckles',
    pinBoreExtraMm: 'Clearance added to the hinge pin bore diameter',
    magnetBoreExtraMm: 'Clearance added to the magnet bore diameter',
    lidClearanceMm: 'Clearance between the lid panel and the walls',
    padGapMm: 'Clearance at the closure pads',
    latchClearanceMm: 'Clearance between the latch spring and catch',
  },
  BookColors: Object.fromEntries(
    BOOK_TOOLHEADS.map((slot) => [slot, `Preview color for toolhead ${slot}`])
  ),
  BookToolheads: Object.fromEntries(
    BOOK_BODY_ROLES.map((role) => [role, `Filament slot for the ${role} body`])
  ),
  BookText: {
    title: 'Main title, placed on the front cover by default',
    author: 'Author line, placed on the front cover by default',
    spineText: 'Spine lettering, combined with the volume label',
  },
  BookTextSetting: lettering,
  BookPlacement: placement,
  BookJacket: {
    decorations: 'Additional lettering, built-in marks and polygon artwork',
    bands: 'Filament slot for raised spine bands, with null disabling them',
    pageTexture: 'Add a page-edge texture to the page block',
  },
  BookTextDecoration: { ...decoration, ...lettering, kind: 'Additional text inlay' },
  BookArtDecoration: {
    ...decoration,
    kind: 'Polygon artwork inlay',
    sizeMm: 'Maximum artwork dimension in millimetres',
    acceptedDetailLoss:
      'Records explicit acceptance of changes to fine detail in the printable SVG',
    regions: 'Non-overlapping filled polygons with optional holes',
  },
  BookPanelDecoration: {
    ...decoration,
    kind: 'Two-color rounded panel on a cover',
    toolhead: 'Filament slot for the fill',
    outlineToolhead: 'Filament slot for the outline',
    widthMm: 'Panel width before rotation',
    heightMm: 'Panel height before rotation',
    radiusMm: 'Outer corner radius',
    outlineMm: 'Outline width',
  },
  BookMarkDecoration: {
    ...decoration,
    kind: 'Built-in frame, guards or rule',
    scale: 'Size as a percentage of the available face area’s linear dimensions',
  },
  BookArtRegion: {
    outer: 'Boundary ring of the filled area',
    holes: 'Cutout rings inside the outer boundary',
  },
  BookArtPoint: {
    x: 'Normalized horizontal artwork coordinate',
    y: 'Normalized vertical artwork coordinate',
  },
  BookBin: {
    id: 'Unique bin identifier within the book',
    x: 'Left grid coordinate from the bottom-left origin',
    y: 'Bottom grid coordinate from the bottom-left origin',
    width: 'Width in Gridfinity units',
    depth: 'Depth in Gridfinity units',
    height: 'Height in Gridfinity height units',
    label: 'Bin name used in the print project',
    toolhead: 'Filament slot, also used to group bins by print plate',
  },
  BookSeries: {
    ...designFields,
    rootIndex: 'Zero-based index of the volume whose style is shared',
    books: 'Volumes in shelf order',
  },
  BookSeriesEntry: { ...designFields, overrides: 'Per-volume exceptions to the root style' },
  BookOverrides: {
    titleStyle: 'Local title style, preserving the volume’s title text',
    author: 'Local author lettering and style',
    spineStyle: 'Local spine style, preserving the volume’s spine text',
  },
  BookLetteringStyle: lettering,
};

function meaning(definition: string, field: string): string {
  const found = meanings[definition]?.[field];
  if (found) return found;
  if (definition === 'BookOverrides') {
    const [prefix, key] = field.split('.');
    const group = prefix === 'fit' ? 'BookFit' : prefix === 'tool' ? 'BookToolheads' : 'BookColors';
    const original = key
      ? meanings[group][key]
      : (meanings.BookJacket[field] ?? meanings.BookItem[field]);
    if (original) return `Volume override for ${original[0].toLowerCase()}${original.slice(1)}`;
  }
  throw new Error(`Missing field description for ${definition}.${field}`);
}

export async function describeBook() {
  const schema = generateBookSchema();
  for (const [definition, shape] of Object.entries(schema.$defs ?? {})) {
    for (const [field, property] of Object.entries(shape.properties ?? {})) {
      if (typeof property === 'object') property.description = meaning(definition, field);
    }
  }
  const defaults = DEFAULT_BOOK_STRUCTURE;
  const templates = ['classic', 'modern'] satisfies BookTemplate[];
  const minimal: unknown = JSON.parse(
    await readFile(
      new URL('../../../../docs/schemas/examples/book-design-minimal.json', import.meta.url),
      'utf8'
    )
  );
  const preset = bookTemplate(
    {
      ...defaults,
      text: {
        title: { ...defaults.text.title, text: 'Field Guide' },
        author: { ...defaults.text.author, text: 'Workshop' },
        spineText: { ...defaults.text.spineText, text: 'Guide' },
      },
    },
    'classic'
  );
  const jacket: BookJacket = {
    bands: 4,
    pageTexture: true,
    decorations: [
      { kind: 'frame', face: 'backCover', x: 50, y: 50, turn: 0, scale: 95, toolhead: 4 },
      {
        kind: 'art',
        face: 'backCover',
        x: 50,
        y: 50,
        turn: 0,
        sizeMm: 18,
        toolhead: 3,
        regions: [
          {
            outer: [
              { x: 0, y: 0 },
              { x: 0.25, y: 0 },
              { x: 0.25, y: 0.75 },
              { x: 1, y: 0.75 },
              { x: 1, y: 1 },
              { x: 0, y: 1 },
            ],
            holes: [],
          },
        ],
      },
    ],
  };
  const full = {
    $schema: BOOK_FILE_SCHEMA_ID,
    type: BOOK_DESIGN_TYPE,
    version: '1.0',
    name: 'Field Guide',
    structure: {
      ...defaults,
      ...preset,
      jacket,
      kind: 'book',
      schemaVersion: 1,
      snapLatch: true,
      halfPockets: true,
      binMagnets: true,
      bins: [
        { id: 'bits', x: 0, y: 0, width: 1, depth: 1.5, height: 4, label: 'Bits', toolhead: 2 },
      ],
    },
  };
  return {
    kind: 'book',
    schema,
    designerDefaults: defaults,
    magnetSizes: BOOK_MAGNET_SIZES,
    templates: Object.fromEntries(
      templates.map((template) => [template, bookTemplate(defaults, template)])
    ),
    illustratedCover: {
      command:
        'gridfinity preset illustrated picture.svg --title Atlas --subtitle "Field Kit" --color "#287787" --size 3x4x4 --output atlas.json',
      darkTitle: 'Use --dark-title for dark cover and spine titles on a light cover.',
      repair:
        'Widens narrow gaps and thickens lines at print size. Reports counts, removed details and before/after outlines. Use --accept-detail-loss to approve a lossy repair or --no-repair to check original outlines.',
    },
    printable: {
      minLetterCapHeightMm: BOOK_INLAY_MIN_CAP_HEIGHT_MM,
      minLineWidthMm: BOOK_INLAY_MIN_LINE_MM,
      maxArtworkVerticesAcrossRings: BOOK_ART_VERTEX_LIMIT,
      gridPitchMm: GRIDFINITY_SPEC.GRID_SIZE,
      heightUnitMm: GRIDFINITY_SPEC.HEIGHT_UNIT,
      pinDiameterMm: BOOK_HINGE_PIN_DIAMETER_MM,
    },
    interactions: [
      'The JSON schema marks required fields and supplies file defaults. Designer defaults describe a newly created design.',
      'Templates are presets. Copy the returned text styles and jacket values into structure; preserve your own lettering strings.',
      'Half pockets halve the pitch and allow half-unit bins. Whole pockets require integer bin positions and footprints. Bin footprints cannot overlap or extend past the grid, and bin height cannot exceed the book height.',
      'Validate a filled design to see each matching bin’s opening, floor spans, height and obstructions in contents.bins[].insideMm.',
      'Closure magnets and the snap latch are independent. Pocket magnets use 6x2 magnets and follow the Gridfinity magnet lattice.',
      'Inlays must fit their face and meet minimum line width. Artwork and lettering may sit fully inside a panel with a different toolhead and clearance from its outline.',
      'The first layer prints inlays before their hosts. Reusing the same tools across different hosts can create an ordering conflict.',
      'Series volumes inherit the root footprint and wall geometry. They keep their own height, volume label, title and spine text.',
    ],
    coordinates: {
      bins: 'Origin is the spine-side tail corner of the pocket grid. +x points toward the fore-edge and +y toward the head.',
      plates:
        'Placement x/y is the part centre in millimetres relative to its bed centre. quarterTurns counts 90-degree rotations about +Z.',
      firstLayer:
        'Open the 3MF as a project, verify its material slots, and check the first-layer filament order against validate’s firstLayer.order for that plate.',
    },
    examples: {
      minimal,
      full,
      series: JSON.parse(
        await readFile(
          new URL('../../../../docs/schemas/examples/book-series-minimal.json', import.meta.url),
          'utf8'
        )
      ) as unknown,
    },
  };
}
