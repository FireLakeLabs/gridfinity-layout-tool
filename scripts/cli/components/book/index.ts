import { BOOK_DESIGN_TYPE, BOOK_SERIES_TYPE } from '@/shared/items/book/serializeBookDesign';
import { BOOK_PIECE_IDS } from '@/shared/utils/bookBodies';
import { BOOK_PLATE_GAP_MM } from '@/shared/utils/bookPlates';
import { BOOK_RENDER_VIEWS } from '../../render';
import type { ComponentType } from '../../core/component';
import { readDesign } from '../../core/design';
import { UserError } from '../../core/result';
import { binIssues, diagnosticBook, loadBook } from './design';
import { describeBook } from './describe';
import { inspectBook, bedIssue } from './inspect';
import { buildBookDesignMesh } from './mesh';
import { export3mf, exportSolid } from './export';
import { renderBookTiles } from './render';

export async function loadBookFile(path: string) {
  return loadBook(await readDesign(path));
}

export const book: ComponentType = {
  name: 'book',
  markers: [BOOK_DESIGN_TYPE, BOOK_SERIES_TYPE],
  poses: BOOK_RENDER_VIEWS,
  defaultPose: 'closed',
  defaultViews: ['closed', 'closed:bottom', 'open', 'plate'],
  platePose: 'plate',
  describe: describeBook,
  async load(raw, diagnosticBed) {
    let design;
    try {
      design = loadBook(raw, !diagnosticBed);
    } catch (error) {
      if (!(error instanceof UserError) || !diagnosticBed) throw error;
      const recovered = diagnosticBook(raw, error.issues);
      if (!recovered) throw error;
      const { book, originalPath } = recovered;
      const inspected = await inspectBook(book, diagnosticBed);
      const additional = [...binIssues([book]), ...inspected.lettering].map((issue) => ({
        ...issue,
        path: originalPath(issue.path),
      }));
      const bed = bedIssue(inspected);
      throw new UserError([...error.issues, ...additional, ...(bed ? [bed] : [])]);
    }
    return {
      kind: design.kind,
      resultKey: 'books',
      parts: design.books.map((book, index) => ({
        directory: design.kind === 'book-series' ? `book-${index + 1}` : undefined,
        async inspect(bed) {
          const inspected = await inspectBook(book, bed);
          const placementIssues = diagnosticBed ? binIssues([book]) : [];
          return {
            facts: inspected.report,
            designIssues: placementIssues.length
              ? [...placementIssues, ...inspected.lettering]
              : [],
            bedIssue: bedIssue(inspected),
            meshIssues: inspected.lettering,
            async mesh(options) {
              const built = await buildBookDesignMesh(book.structure, options);
              return {
                quality: built.quality,
                cacheHit: built.cacheHit,
                triangleCount: built.mesh.indices.length / 3,
                notice: options.draft ? 'Draft - no decoration or bins' : undefined,
                render: (pose, view) => renderBookTiles(built, inspected, pose, view),
              };
            },
            async export(format, options) {
              const { files, cacheHit } =
                format === '3mf'
                  ? await export3mf(book, inspected, bed, options)
                  : await exportSolid(book.structure, format, bed);
              const emptySolid = format !== '3mf' && inspected.plan.structure.bins.length === 0;
              const pieces = BOOK_PIECE_IDS.map((piece) => inspected.report.pieces[piece]);
              const solidSizes =
                format === 'stl'
                  ? pieces
                  : [
                      {
                        x:
                          pieces.reduce((width, piece) => width + piece.x, 0) +
                          BOOK_PLATE_GAP_MM * (pieces.length - 1),
                        y: Math.max(...pieces.map(({ y }) => y)),
                      },
                    ];
              return {
                files: files.map((file, index) => ({
                  ...file,
                  sizeMm: emptySolid
                    ? solidSizes[index]
                    : inspected.layout.view.plates[index].sizeMm,
                })),
                cacheHit,
                notices:
                  format === '3mf'
                    ? undefined
                    : [
                        'These files carry no colour or inlaid lettering. Relief geometry is retained.',
                        ...(emptySolid && format === 'step'
                          ? [
                              'The STEP assembles the three pieces side by side for CAD. Use 3MF for bed placement.',
                            ]
                          : []),
                      ],
              };
            },
          };
        },
      })),
    };
  },
};
