import { BOOK_DESIGN_TYPE, BOOK_SERIES_TYPE } from '@/shared/items/book/serializeBookDesign';
import { BOOK_RENDER_VIEWS } from '../../render';
import type { ComponentType } from '../../core/component';
import { readDesign } from '../../core/design';
import { loadBook } from './design';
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
  load(raw) {
    const design = loadBook(raw);
    return {
      kind: design.kind,
      resultKey: 'books',
      parts: design.books.map((book, index) => ({
        directory: design.kind === 'book-series' ? `book-${index + 1}` : undefined,
        async inspect(bed) {
          const inspected = await inspectBook(book, bed);
          return {
            facts: inspected.report,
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
                  : await exportSolid(inspected, format, bed);
              return {
                files: files.map((file, index) => ({
                  ...file,
                  sizeMm: inspected.layout.view.plates[index].sizeMm,
                })),
                cacheHit,
                notices:
                  format === '3mf'
                    ? undefined
                    : [
                        'These files carry no colour or inlaid lettering. Relief geometry is retained.',
                        'The CLI writes one file per plate. For an empty Book box the app writes STL by piece and STEP as one model.',
                      ],
              };
            },
          };
        },
      })),
    };
  },
};
