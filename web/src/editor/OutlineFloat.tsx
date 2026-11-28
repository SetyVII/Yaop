// Floating Outline (TOC) & Text Statistics popover in the right margin of EditorPage
// (Capacities-style minimap indicator + Esquema / Estadísticas tabs).

import { useMemo, useState } from 'react';
import { Icon } from '../components/Icon';
import { Popover, Segmented } from '../components/Primitives';
import type { Block } from '../core/model/doc';
import { asNumber, asString } from '../core/model/wire';
import type { WireObject } from '../core/model/wireobject';
import { formatDay } from '../i18n';
import { useApp } from '../state/app';
import { displayTextOf, runsOf } from './runs';

export function OutlineFloat({
  object,
  blocks,
  onJumpBlock,
}: {
  object: WireObject;
  blocks: readonly Block[];
  onJumpBlock: (blockId: string) => void;
}) {
  const { t, lang } = useApp();
  const [anchor, setAnchor] = useState<{ x: number; y: number } | null>(null);
  const [tab, setTab] = useState<'outline' | 'stats'>('outline');

  const { headings, words, chars, readingMin } = useMemo(() => {
    const heads: Array<{ id: string; level: number; text: string }> = [];
    let w = 0;
    let c = 0;
    for (const block of blocks) {
      const text = displayTextOf(runsOf(block)).trim();
      if (text !== '') {
        c += text.length;
        w += text.split(/\s+/).filter(Boolean).length;
      }
      if (asString(block['type']) === 'heading' && text !== '') {
        heads.push({
          id: asString(block.id),
          level: Math.min(4, Math.max(1, asNumber(block['level']) ?? 1)),
          text,
        });
      }
    }
    return { headings: heads, words: w, chars: c, readingMin: Math.max(1, Math.ceil(w / 200)) };
  }, [blocks]);

  return (
    <>
      <button
        type="button"
        className="icon-button"
        title={`${t.editor.outline} · ${t.outlineFloat.stats}`}
        aria-label={t.editor.outline}
        onClick={(event) => {
          const box = event.currentTarget.getBoundingClientRect();
          setAnchor({ x: Math.max(8, box.right - 260), y: box.bottom + 6 });
        }}
      >
        <Icon name="list" size={14} />
      </button>

      {anchor ? (
        <Popover anchor={anchor} onClose={() => setAnchor(null)} width={260}>
          <div className="outline-pop">
            <Segmented
              label={t.editor.outline}
              value={tab}
              onChange={setTab}
              options={[
                { value: 'outline', label: t.editor.outline },
                { value: 'stats', label: t.outlineFloat.stats },
              ]}
            />

            {tab === 'outline' ? (
              headings.length === 0 ? (
                <p className="muted outline-empty">{t.outlineFloat.noHeadings}</p>
              ) : (
                <ul className="outline-list">
                  {headings.map((h) => (
                    <li key={h.id}>
                      <button
                        type="button"
                        className="outline-item"
                        style={{ paddingLeft: `${8 + (h.level - 1) * 12}px` }}
                        onClick={() => {
                          onJumpBlock(h.id);
                          setAnchor(null);
                        }}
                      >
                        <span className="mono outline-lvl">H{h.level}</span>
                        <span className="outline-txt">{h.text}</span>
                      </button>
                    </li>
                  ))}
                </ul>
              )
            ) : (
              <div className="stats-grid">
                <div className="stats-row">
                  <span className="muted">{t.outlineFloat.words}</span>
                  <span className="mono">{words}</span>
                </div>
                <div className="stats-row">
                  <span className="muted">{t.outlineFloat.chars}</span>
                  <span className="mono">{chars}</span>
                </div>
                <div className="stats-row">
                  <span className="muted">{t.outlineFloat.blocks}</span>
                  <span className="mono">{blocks.length}</span>
                </div>
                <div className="stats-row">
                  <span className="muted">{t.outlineFloat.readingTime}</span>
                  <span className="mono">{t.outlineFloat.minutes(readingMin)}</span>
                </div>
                {object.created_at ? (
                  <div className="stats-row">
                    <span className="muted">{t.editor.created}</span>
                    <span className="mono">
                      {formatDay(object.created_at.slice(0, 10), lang, { weekday: undefined, year: 'numeric' })}
                    </span>
                  </div>
                ) : null}
              </div>
            )}
          </div>
        </Popover>
      ) : null}
    </>
  );
}
