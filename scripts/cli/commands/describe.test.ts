import { expect, it } from 'vitest';
import { validateBookFile } from '@/shared/items/book/designFile';
import { generateBookSchema } from '../../schema/bookSchema';
import { describeBook } from '../components/book/describe';
import { command } from './describe';

it('describes every live schema field without changing its constraints or defaults', async () => {
  const { schema, examples } = await describeBook();
  const source = generateBookSchema();
  expect(Object.keys(schema.$defs ?? {})).toEqual(Object.keys(source.$defs ?? {}));
  for (const [name, shape] of Object.entries(source.$defs ?? {})) {
    const described = schema.$defs?.[name].properties ?? {};
    expect(Object.keys(described)).toEqual(Object.keys(shape.properties ?? {}));
    for (const [field, property] of Object.entries(shape.properties ?? {})) {
      expect(described[field]).toEqual({
        ...Object(property),
        description: expect.stringMatching(/\S/),
      });
    }
  }
  for (const example of Object.values(examples)) {
    expect(validateBookFile(example)).toHaveProperty('file');
  }
});

it('rejects unsupported design kinds', () => {
  expect(() => command.run(['unsupported'], {})).toThrow('Unknown design kind');
});
