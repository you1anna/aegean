import { Readable } from 'node:stream';
import { spec } from 'node:test/reporters';

// The spec reporter can print a pending start when the next result arrives.
// Suppress starts too, and let Node format diagnostics, failures and totals.
export default async function* focusReporter(events) {
  yield* Readable.from(events).filter(({ type, data }) =>
    type !== 'test:start' && (type !== 'test:pass' || data.skip !== undefined || data.todo !== undefined)
  ).compose(spec());
}
