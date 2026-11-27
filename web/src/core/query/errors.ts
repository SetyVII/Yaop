// Contract errors of spec/query.md §Shape.
//
// A query either yields a result or one of these codes: a version the client does not know and
// an unknown op/match/dir/order are reported explicitly, never approximated.

export type QueryErrorCode =
  | 'unsupported_version'
  | 'unknown_op'
  | 'unknown_match'
  | 'unknown_dir'
  | 'unknown_order';

/** The `{ "error": "<code>" }` shape used by spec/fixtures/query/errors.json. */
export type QueryError = { error: QueryErrorCode };
