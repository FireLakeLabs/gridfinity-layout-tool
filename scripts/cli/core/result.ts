export interface CliIssue {
  readonly path?: string;
  readonly message: string;
}

export class UserError extends Error {
  readonly issues: readonly CliIssue[];

  constructor(issues: readonly CliIssue[]) {
    super(issues.map(({ message }) => message).join(', '));
    this.issues = issues;
  }
}

export function userError(message: string, path?: string): never {
  throw new UserError([{ message, path }]);
}

export type CliResult =
  | { readonly ok: true; readonly result: unknown }
  | { readonly ok: false; readonly errors: readonly CliIssue[] };

export async function runCli(run: () => Promise<unknown>): Promise<{
  readonly exitCode: 0 | 1 | 2;
  readonly output: CliResult;
}> {
  try {
    return { exitCode: 0, output: { ok: true, result: await run() } };
  } catch (error) {
    if (error instanceof UserError) {
      return { exitCode: 1, output: { ok: false, errors: error.issues } };
    }
    const message = error instanceof Error ? error.message : String(error);
    return { exitCode: 2, output: { ok: false, errors: [{ message }] } };
  }
}
