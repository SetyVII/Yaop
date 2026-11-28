// The object page: a thin wrapper so the shell keeps importing `Editor` from `views/`.
// Everything lives in `src/editor/` (page, blocks, menus and the pure operations).

import { EditorPage } from '../editor/EditorPage';

export function Editor({ objectId }: { objectId: string }) {
  return <EditorPage objectId={objectId} />;
}
