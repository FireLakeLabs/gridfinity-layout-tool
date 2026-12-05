// @vitest-environment jsdom
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { useState } from 'react';
import { expect, it, vi } from 'vitest';
import { getTypeMeasurer } from '@/features/generation/worker/generators/textBuilder';
import * as fontHook from '@/shared/hooks/useTypeMeasurer';
import { loadTestFonts } from '@/test/loadTestFonts';
import type { BookStructure } from '@/shared/types/book';
import { BOOK_DECORATION_LIMIT } from '@/shared/types/bookJacket';
import type { BookDecoration } from '@/shared/types/bookJacket';
import { DEFAULT_BOOK_STRUCTURE } from '@/shared/types/book';
import { planBookInlays } from '@/shared/utils/bookInlays';
import { resolveBookPlan } from '@/shared/utils/bookPlan';
import * as artworkWorker from './runBookArtwork';
import { BookJacketEditor } from './BookJacketEditor';

const rectangle = '<rect width="20" height="20"/>';
const svg = (markup: string) => `<svg xmlns="http://www.w3.org/2000/svg">${markup}</svg>`;
const unsupported = 'Use plain filled paths and shapes.';
const entities = Array.from(
  { length: 8 },
  (_, i) => `<!ENTITY a${i + 1} "${`&a${i};`.repeat(10)}">`
).join('');

function chooseSvg(source: string) {
  const dialog = screen.getByRole('dialog', { name: 'Edit jacket' });
  const input = dialog.querySelector('input[type=file]');
  if (!input) throw new Error('SVG file picker is missing');
  fireEvent.change(input, {
    target: { files: [new File([source], 'jacket.svg', { type: 'image/svg+xml' })] },
  });
}

it.each([
  ['script', svg(rectangle + '<script id="imported-node">void 0</script>'), unsupported],
  ['root onload', svg(rectangle).replace('<svg ', '<svg onload="void 0" '), unsupported],
  ['shape onclick', svg('<rect width="20" height="20" onclick="void 0"/>'), unsupported],
  ['title onclick', svg(rectangle + '<title onclick="void 0">Art</title>'), unsupported],
  [
    'javascript href',
    svg(rectangle + '<a id="imported-node" href="javascript:void(0)"/>'),
    unsupported,
  ],
  [
    'foreignObject',
    svg(rectangle + '<foreignObject><div xmlns="http://www.w3.org/1999/xhtml"/></foreignObject>'),
    unsupported,
  ],
  ['external image', svg(rectangle + '<image href="https://example.invalid/art"/>'), unsupported],
  ['external use', svg(rectangle + '<use href="https://example.invalid/art#ink"/>'), unsupported],
  [
    'entity expansion',
    '<!DOCTYPE svg [<!ENTITY a0 "ink">' + entities + ']>' + svg('<title>&a8;</title>' + rectangle),
    'This file could not be read as SVG.',
  ],
])('refuses %s from the picker without mounting it', async (_name, source, reason) => {
  const updateBook = vi.fn();
  render(
    <BookJacketEditor
      plan={resolveBookPlan()}
      updateBook={updateBook}
      onClose={() => {}}
      measurer={null}
      lettering={{ inlays: [], issues: {} }}
    />
  );
  chooseSvg(source);

  expect(await screen.findByRole('alert')).toHaveTextContent(reason);
  expect(screen.queryByRole('button', { name: /^Place SVG/ })).toBeNull();
  expect(updateBook).not.toHaveBeenCalled();
  expect(
    document.querySelector(
      '#imported-node, [onload], [onclick], foreignObject, image, use, [href^="javascript:"]'
    )
  ).toBeNull();
});

it('renders only a generated path when SVG geometry is placed', async () => {
  function Editor() {
    const [book, setBook] = useState(DEFAULT_BOOK_STRUCTURE);
    const plan = resolveBookPlan(book);
    return (
      <BookJacketEditor
        plan={plan}
        updateBook={(changes) =>
          setBook((current) => ({
            ...current,
            ...(typeof changes === 'function' ? changes(current) : changes),
          }))
        }
        onClose={() => {}}
        measurer={null}
        lettering={planBookInlays(plan, null)}
      />
    );
  }

  render(<Editor />);
  chooseSvg(svg('<desc>&lt;script id="imported-node"&gt;void 0&lt;/script&gt;</desc>' + rectangle));
  fireEvent.click(await screen.findByRole('button', { name: 'Place SVG on Front cover' }));

  fireEvent.click(screen.getByRole('button', { name: 'Icon panel' }));
  const board = screen.getByRole('img', { name: 'Unfolded book jacket' });
  await waitFor(() => expect(board.querySelectorAll('path')).toHaveLength(3));
  await waitFor(() => expect(board.querySelector('path')).toBeInTheDocument());
  const path = [...board.querySelectorAll('path')].find((node) =>
    /^M[\d.]+ [\d.]+(?:L[\d.]+ [\d.]+){3}Z$/.test(node.getAttribute('d') ?? '')
  );
  expect(path?.getAttribute('d')).toMatch(/^M[\d.]+ [\d.]+(?:L[\d.]+ [\d.]+){3}Z$/);
  expect(path).toHaveAttribute('fill-rule', 'evenodd');
  expect(board.querySelector('script, desc, #imported-node, [href]')).toBeNull();
});

it('applies a template as a single update and retains the book title', () => {
  const plan = resolveBookPlan({
    text: { ...DEFAULT_BOOK_STRUCTURE.text, title: { text: 'Atlas', capHeightMm: 8 } },
  });
  const updateBook = vi.fn();
  render(
    <BookJacketEditor
      plan={plan}
      updateBook={updateBook}
      onClose={() => {}}
      measurer={null}
      lettering={{ inlays: [], issues: {} }}
    />
  );
  const dialog = within(screen.getByRole('dialog', { name: 'Edit jacket' }));
  fireEvent.click(dialog.getByRole('button', { name: 'Apply classic jacket' }));
  expect(updateBook).toHaveBeenCalledExactlyOnceWith(
    expect.objectContaining({
      jacket: expect.objectContaining({ bands: 4, pageTexture: true }),
      text: expect.objectContaining({
        title: expect.objectContaining({ text: 'Atlas', font: 'source-serif' }),
      }),
    })
  );
});

it('adds an editable cover panel and offers it on both covers', () => {
  function Editor() {
    const [book, setBook] = useState(DEFAULT_BOOK_STRUCTURE);
    const plan = resolveBookPlan(book);
    return (
      <BookJacketEditor
        plan={plan}
        updateBook={(changes) =>
          setBook((current) => ({
            ...current,
            ...(typeof changes === 'function' ? changes(current) : changes),
          }))
        }
        onClose={() => {}}
        measurer={null}
        lettering={planBookInlays(plan, null)}
      />
    );
  }
  render(<Editor />);
  fireEvent.click(screen.getByRole('button', { name: 'Back cover' }));
  fireEvent.click(screen.getByRole('button', { name: 'Icon panel' }));
  expect(screen.getByLabelText('Panel width')).toBeInTheDocument();
  expect(screen.getByLabelText('Outline width')).toBeInTheDocument();
  expect(
    screen.getByRole('img', { name: 'Unfolded book jacket' }).querySelectorAll('path')
  ).toHaveLength(2);
});

const addedLayer = {
  kind: 'rule',
  face: 'frontCover',
  x: 50,
  y: 50,
  turn: 0,
  toolhead: 3,
  scale: 50,
} as const satisfies BookDecoration;

async function startPreset() {
  fireEvent.click(await screen.findByRole('button', { name: 'Illustrated cover' }));
  fireEvent.click(
    within(screen.getByRole('dialog', { name: 'Illustrated cover' })).getByRole('button', {
      name: 'Apply',
    })
  );
}

async function stageArtwork(initial: BookStructure, preset: boolean) {
  const run = artworkWorker.runBookArtwork;
  let continueRepair!: () => void;
  const waiting = new Promise<void>((resolve) => {
    continueRepair = resolve;
  });
  const worker = vi
    .spyOn(artworkWorker, 'runBookArtwork')
    .mockImplementation(async (job, signal) => {
      if (job.kind === 'repair') await waiting;
      return run(job, signal);
    });
  let current = initial;
  const editor = () => (
    <BookJacketEditor
      plan={resolveBookPlan(current)}
      updateBook={(changes) => replace(typeof changes === 'function' ? changes(current) : changes)}
      onClose={() => {}}
      measurer={null}
      lettering={{ inlays: [], issues: {} }}
    />
  );
  const { rerender } = render(editor());
  function replace(changes: Partial<BookStructure>) {
    current = resolveBookPlan({ ...current, ...changes }).structure;
    rerender(editor());
  }
  chooseSvg(svg(rectangle));
  if (preset) {
    await startPreset();
  } else {
    fireEvent.click(await screen.findByRole('button', { name: 'Place SVG on Front cover' }));
  }
  expect(worker).toHaveBeenLastCalledWith(
    expect.objectContaining({ kind: 'repair' }),
    expect.anything()
  );
  return {
    replace,
    book: () => current,
    complete: () =>
      act(async () => {
        continueRepair();
        const request = worker.mock.results.at(-1);
        if (request?.type === 'return') await request.value;
        worker.mockRestore();
      }),
  };
}

it.each(['text', 'layout'] as const)(
  'resolves intervening %s edits during an illustrated preset',
  async (edit) => {
    await loadTestFonts(['lilita-one']);
    const font = vi.spyOn(fontHook, 'useTypeMeasurer').mockReturnValue(getTypeMeasurer());
    try {
      const initial = resolveBookPlan({
        columns: 3,
        rows: 4,
        text: { ...DEFAULT_BOOK_STRUCTURE.text, title: { text: 'Atlas', capHeightMm: 8 } },
      }).structure;
      const staged = await stageArtwork(initial, true);
      if (edit === 'text') {
        staged.replace({
          text: { ...initial.text, title: { ...initial.text.title, text: 'Chart' } },
        });
        await staged.complete();
        expect(staged.book().text.title).toMatchObject({
          text: 'Chart',
          font: 'lilita-one',
          placement: { face: 'frontCover' },
        });
        expect(staged.book().text.title.capHeightMm).toBeGreaterThan(8);
      } else {
        staged.replace({ jacket: { ...initial.jacket, decorations: [addedLayer] } });
        await staged.complete();
        expect(staged.book().jacket.decorations).toEqual([addedLayer]);
        expect(screen.getByRole('alert')).toHaveTextContent('Apply the illustrated cover again');
        await startPreset();
        await waitFor(() =>
          expect(staged.book().jacket.decorations.some(({ kind }) => kind === 'art')).toBe(true)
        );
      }
    } finally {
      font.mockRestore();
      vi.restoreAllMocks();
    }
  }
);

it('keeps the picture pending when another edit fills the jacket during repair', async () => {
  const initial = resolveBookPlan().structure;
  const staged = await stageArtwork(initial, false);
  const decorations = Array<BookDecoration>(BOOK_DECORATION_LIMIT).fill(addedLayer);
  staged.replace({ jacket: { ...initial.jacket, decorations } });
  await staged.complete();
  expect(staged.book().jacket.decorations).toEqual(decorations);
  expect(screen.getByRole('alert')).toHaveTextContent(
    `The jacket holds up to ${BOOK_DECORATION_LIMIT} added layers.`
  );
  staged.replace({ jacket: { ...initial.jacket, decorations: decorations.slice(1) } });
  fireEvent.click(screen.getByRole('button', { name: 'Place SVG on Front cover' }));
  await waitFor(() => expect(staged.book().jacket.decorations.at(-1)?.kind).toBe('art'));
});
