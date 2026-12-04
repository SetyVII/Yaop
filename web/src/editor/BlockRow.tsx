// One row of the block list: the handles, the indent guides and the renderer of its type.
//
// The row is memoised on a signature of the block (its canonical JSON), so saving one block
// re-renders one row and not the thousand of the document. Every renderer is a pure function of
// the block; the only local state is the table grid and the object picker of an embed, which are
// editor artefacts and never a copy of the vault.

import { memo, useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import type { Block } from '../core/model/doc';
import { MATH_GLYPH } from '../core/model/spans';
import { asNumber, asString, isJsonObject } from '../core/model/wire';
import { CALLOUT_TYPES, DEFAULT_EMOJI, levelOf, listMarker, typeOf } from './blockops';
import { useEditor } from './context';
import { BlockText } from './richText';
import { anchorOf, ObjectPicker } from './Menus';
import { WebCard, type WebCardSize } from './WebCard';
import { safeHref, WEB_TYPE } from './weblink';
import { Icon, TypeChip } from '../components/Icon';
import { AssetImage } from '../components/AssetImage';
import { Orb, Waveform } from '../components/Primitives';
import { assetIdOfObject, assetUrl, mediaIdOf, uploadBinaryAsset, uploadImageAsset, uploadImageFromUrl } from '../state/assets';
import { recordingClock, useVoiceNote } from './VoiceNote';
import { extractClipboardImages, normalizeWebUrl } from './paste';
import { useWorkspace } from '../state/app';
import { WhiteboardCanvas } from './WhiteboardCanvas';

/** Where a block sits inside a `group_id` run (`spec/text.md` §Groups). */
export type GroupPosition = 'none' | 'start' | 'middle' | 'end' | 'single';

export interface BlockRowProps {
  block: Block;
  /** Canonical JSON of the block: what memo compares. */
  sig: string;
  group: GroupPosition;
  first: boolean;
  /** Children hidden under a collapsed toggle (0 otherwise). */
  hidden: number;
}

/** Languages offered by the code block (identifiers, never translated). */
const CODE_LANGUAGES = [
  'text',
  'kotlin',
  'java',
  'swift',
  'python',
  'javascript',
  'typescript',
  'go',
  'rust',
  'c',
  'cpp',
  'csharp',
  'php',
  'ruby',
  'sql',
  'bash',
  'json',
  'yaml',
  'html',
  'css',
  'markdown',
  'latex',
];

function BlockRowBase({ block, group, first, hidden }: BlockRowProps) {
  const api = useEditor();
  const { t } = api;
  const type = typeOf(block);
  const id = asString(block.id);
  const level = levelOf(block);
  const style = { '--level': level } as CSSProperties;
  const placeholder = first && type === 'paragraph' ? t.editor.placeholder : undefined;

  const headingLevel = type === 'heading' ? Math.min(4, Math.max(1, asNumber(block['level']) ?? 1)) : undefined;

  return (
    <div
      className="block"
      data-block={id}
      data-type={type}
      data-level={headingLevel}
      data-group={group}
      style={style}
      tabIndex={-1}
    >
      <div className="block-gutter">
        <button
          type="button"
          className="block-handle"
          aria-label={t.editor.addBlock}
          title={t.editor.addBlock}
          onClick={() => api.insertAfter(id)}
        >
          <Icon name="plus" size={14} />
        </button>
        <button
          type="button"
          className="block-handle block-handle-menu"
          aria-label={t.editor.blockMenu}
          title={group === 'start' ? t.editor.blockMode.dragGroup : t.editor.blockMenu}
          onPointerDown={(event) => api.dragBlock(id, event.nativeEvent)}
          onClick={(event) => {
            api.openBlockMenu({ blockId: id, anchor: anchorOf(event.currentTarget) });
          }}
        >
          <Icon name="grip" size={14} />
        </button>
      </div>
      <div className="block-body">
        {level > 0 ? (
          <span className="guides" aria-hidden="true">
            {Array.from({ length: level }, (_, index) => (
              <i key={index} />
            ))}
          </span>
        ) : null}
        <div className="block-content">
          <BlockBody block={block} placeholder={placeholder} hidden={hidden} />
        </div>
      </div>
    </div>
  );
}

export const BlockRow = memo(
  BlockRowBase,
  (prev, next) =>
    prev.sig === next.sig && prev.group === next.group && prev.first === next.first && prev.hidden === next.hidden,
);

function BlockBody({ block, placeholder, hidden = 0 }: { block: Block; placeholder?: string; hidden?: number }) {
  const api = useEditor();
  const { t } = api;
  const type = typeOf(block);
  const id = asString(block.id);

  switch (type) {
    case 'heading': {
      const level = Math.min(4, Math.max(1, asNumber(block['level']) ?? 1));
      return (
        <div className="bt-heading-row">
          <BlockText
            block={block}
            className={`bt-heading bt-h${level}`}
            label={t.blocks[`heading${Math.min(4, Math.max(1, level))}` as 'heading1' | 'heading2' | 'heading3' | 'heading4']}
          />
          <span className="heading-level-badge mono" aria-hidden="true">{`H${level}`}</span>
        </div>
      );
    }
    case 'bullet_list':
    case 'numbered_list':
    case 'alphabetic_list':
    case 'roman_list':
      return (
        <div className="bt-list">
          <span className="list-marker" aria-hidden="true">
            {listMarker(block)}
          </span>
          <BlockText block={block} className="bt-list-text" label={t.blocks[type as 'bullet_list']} />
        </div>
      );
    case 'todo': {
      const checked = block['checked'] === true;
      return (
        <div className="bt-list" data-checked={checked ? 'true' : 'false'}>
          <button
            type="button"
            role="checkbox"
            aria-checked={checked}
            aria-label={t.editor.checked}
            className="todo-box"
            onMouseDown={(event) => event.preventDefault()}
            onClick={() => api.toggleField(id, 'checked', !checked)}
          >
            {checked ? <Icon name="check" size={12} stroke={3} className="todo-check" /> : null}
          </button>
          <BlockText block={block} className={`bt-list-text${checked ? ' is-checked' : ''}`} label={t.blocks.todo} />
        </div>
      );
    }
    case 'toggle': {
      const expanded = block['expanded'] !== false;
      return (
        <div className="bt-toggle">
          <button
            type="button"
            className="toggle-caret"
            aria-expanded={expanded}
            aria-label={expanded ? t.editor.collapse : t.editor.expand}
            onMouseDown={(event) => event.preventDefault()}
            onClick={() => api.toggleField(id, 'expanded', !expanded)}
          >
            <Icon name="toggle" size={14} stroke={2} />
          </button>
          <BlockText block={block} label={t.blocks.toggle} />
          {!expanded && hidden > 0 ? (
            <span className="toggle-hidden mono" contentEditable={false}>
              {t.editor.hiddenChildren(hidden)}
            </span>
          ) : null}
        </div>
      );
    }
    case 'quote':
      return (
        <div className="bt-quote">
          <BlockText block={block} label={t.blocks.quote} />
        </div>
      );
    case 'callout': {
      const callout = CALLOUT_TYPES.includes(asString(block['callout_type']) as 'NOTE') ? asString(block['callout_type']) : 'NOTE';
      const emoji = asString(block['emoji']) || DEFAULT_EMOJI;
      return (
        <div className="bt-callout" data-callout={callout}>
          <span className="callout-emoji" aria-hidden="true">
            {emoji}
          </span>
          <BlockText block={block} label={t.blocks.callout} />
        </div>
      );
    }
    case 'code':
      return <CodeBlock block={block} />;
    case 'math':
      return <MathBlock block={block} />;
    case 'divider':
      return <hr className="bt-divider" />;
    case 'table':
      return <TableBlock block={block} />;
    case 'embed':
      return <EmbedBlock block={block} />;
    case 'image':
      return <ImageBlock block={block} />;
    case 'audio':
      return <AudioBlock block={block} />;
    case 'pdf':
      return <PdfBlock block={block} />;
    case 'bookmark':
      return <BookmarkBlock block={block} />;
    case 'canvas':
      // On a whiteboard object the board view shows (and migrates) it; here it would be drawn twice.
      return <CanvasBlock block={block} objectId={api.objectId} />;
    default:
      return <BlockText block={block} placeholder={placeholder} label={t.blocks.paragraph} />;
  }
}

// ── Code ──────────────────────────────────────────────────────────────────────

function CodeBlock({ block }: { block: Block }) {
  const api = useEditor();
  const { t } = api;
  const id = asString(block.id);
  const text = asString(block['text']);
  const language = asString(block['language']) || 'kotlin';
  const lines = text === '' ? 2 : text.split('\n').length;
  const languages = CODE_LANGUAGES.includes(language) ? CODE_LANGUAGES : [language, ...CODE_LANGUAGES];

  return (
    <div className="block-card code-card">
      <header className="card-head">
        <span className="card-badge" aria-hidden="true">
          {'{ }'}
        </span>
        <label className="sr-only" htmlFor={`lang-${id}`}>
          {t.editor.language}
        </label>
        <select
          id={`lang-${id}`}
          className="select code-language"
          value={language}
          onChange={(event) => api.editFields(id, { language: event.target.value })}
        >
          {languages.map((option) => (
            <option key={option} value={option}>
              {option}
            </option>
          ))}
        </select>
        <div className="spacer" />
        <button
          type="button"
          className="pill"
          onClick={() => {
            void navigator.clipboard?.writeText(text);
            api.notify(t.actions.copied);
          }}
        >
          {t.editor.copyCode}
        </button>
      </header>
      <textarea
        className="code-text"
        value={text}
        rows={Math.min(28, Math.max(2, lines))}
        spellCheck={false}
        aria-label={t.editor.code}
        onChange={(event) => api.editFields(id, { text: event.target.value })}
      />
    </div>
  );
}

// ── Math ──────────────────────────────────────────────────────────────────────

function latexOf(block: Block): string {
  const runs = Array.isArray(block['runs']) ? block['runs'] : [];
  for (const value of runs) {
    if (isJsonObject(value)) return asString(value['latex']);
  }
  return '';
}

function MathBlock({ block }: { block: Block }) {
  const api = useEditor();
  const { t } = api;
  const id = asString(block.id);
  const latex = latexOf(block);
  return (
    <div className="block-card math-card">
      <span className="card-badge" aria-hidden="true">
        ∑
      </span>
      <input
        className="input math-input"
        value={latex}
        placeholder={t.blocks.math}
        aria-label={t.blocks.math}
        spellCheck={false}
        onChange={(event) => {
          const value = event.target.value;
          api.editFields(id, {
            runs: [{ text: MATH_GLYPH, type: 'math', latex: value, display: true }],
          });
        }}
      />
      <code className="math-chip">{latex === '' ? `$${t.blocks.math}$` : `$${latex}$`}</code>
    </div>
  );
}

// ── Table ─────────────────────────────────────────────────────────────────────

function tableRows(block: Block): string[][] {
  const raw = Array.isArray(block['rows']) ? block['rows'] : [];
  const rows = raw.map((row) =>
    Array.isArray(row)
      ? row.map((cell) => (isJsonObject(cell) ? asString(cell['text']) : asString(cell)))
      : [''],
  );
  const width = rows.reduce((max, row) => Math.max(max, row.length), 0);
  if (rows.length === 0 || width === 0) return [['', ''], ['', ''], ['', '']];
  return rows.map((row) => {
    const next = [...row];
    while (next.length < width) next.push('');
    return next;
  });
}

function TableBlock({ block }: { block: Block }) {
  const api = useEditor();
  const { t } = api;
  const id = asString(block.id);
  const stored = useMemo(() => tableRows(block), [block]);
  const [rows, setRows] = useState<string[][]>(stored);
  const box = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (box.current && box.current.contains(document.activeElement)) return;
    setRows(stored);
  }, [stored]);

  const commit = (next: string[][]) => {
    setRows(next);
    api.editFields(id, { rows: next.map((row) => row.map((text) => ({ text }))) });
  };

  const setCell = (row: number, column: number, value: string) => {
    const next = rows.map((line) => [...line]);
    const line = next[row];
    if (!line) return;
    line[column] = value;
    commit(next);
  };

  const addRow = () => {
    const width = rows[0]?.length ?? 2;
    commit([...rows.map((row) => [...row]), Array.from({ length: width }, () => '')]);
  };

  const addColumn = () => {
    commit(rows.map((row) => [...row, '']));
  };

  return (
    <div className="block-card table-card" ref={box}>
      <div
        className="table-grid"
        style={{ '--cols': rows[0]?.length ?? 2 } as CSSProperties}
        role="grid"
        aria-label={t.blocks.table}
      >
        {rows.map((row, rowIndex) =>
          row.map((cell, columnIndex) => (
            <input
              key={`${rowIndex}-${columnIndex}`}
              className="table-cell"
              value={cell}
              aria-label={`${t.blocks.table} ${rowIndex + 1}.${columnIndex + 1}`}
              onChange={(event) => setCell(rowIndex, columnIndex, event.target.value)}
            />
          )),
        )}
      </div>
      <footer className="card-foot">
        <button type="button" className="pill" onClick={addRow}>
          {t.editor.tableAddRow}
        </button>
        <button type="button" className="pill" onClick={addColumn}>
          {t.editor.tableAddColumn}
        </button>
      </footer>
    </div>
  );
}

// ── Media and link cards ──────────────────────────────────────────────────────

function EmbedBlock({ block }: { block: Block }) {
  const api = useEditor();
  const ws = useWorkspace();
  const { t } = api;
  const id = asString(block.id);
  const objectId = asString(block['object_id']);
  const viewMode = asString(block['view_mode']) || 'link';
  const targetObj = objectId === '' ? undefined : ws.get(objectId);
  const target = objectId === '' ? null : api.objectOf(objectId);
  const [picking, setPicking] = useState(false);

  if (objectId !== '' && target && target.typeId === WEB_TYPE) {
    return <WebCard block={null} objectId={objectId} size={webCardSize(viewMode)} />;
  }

  if (objectId !== '' && target) {
    const tags = Array.isArray(targetObj?.properties['tags'])
      ? (targetObj.properties['tags'] as unknown[]).filter((x): x is string => typeof x === 'string').slice(0, 3)
      : [];
    const coverAsset = targetObj ? assetIdOfObject(targetObj) : '';
    const rawBlocks = targetObj && Array.isArray(targetObj.properties['blocks']) ? targetObj.properties['blocks'] : [];
    const firstText = rawBlocks.find((b) => typeof (b as { text?: unknown })?.text === 'string' && (b as { text: string }).text.trim() !== '');
    const snippet = firstText ? asString((firstText as { text?: string }).text).trim().slice(0, 140) : '';

    if (viewMode === 'link') {
      return (
        <div className="block-card embed-card embed-link">
          <button
            type="button"
            className="embed-link-main"
            onClick={() => api.openObject(objectId)}
            title={t.actions.open}
          >
            <TypeChip typeId={target.typeId} size={20} />
            <span className="embed-link-title">{target.title || t.editor.untitled}</span>
            {tags.length > 0 ? (
              <span className="embed-tags">
                {tags.map((tag) => (
                  <span key={tag} className="embed-tag-pill">
                    #{tag}
                  </span>
                ))}
              </span>
            ) : (
              <span className="card-meta">{api.typeLabel(target.typeId)}</span>
            )}
          </button>
          <button
            type="button"
            className="embed-more"
            aria-label={t.editor.blockMenu}
            title={t.editor.blockMenu}
            onClick={(event) => api.openBlockMenu({ blockId: id, anchor: anchorOf(event.currentTarget) })}
          >
            <Icon name="more" size={14} />
          </button>
        </div>
      );
    }

    if (viewMode === 'wide' || viewMode === 'full') {
      return (
        <div className="block-card embed-card embed-wide">
          <button
            type="button"
            className="embed-wide-body"
            onClick={() => api.openObject(objectId)}
            title={t.actions.open}
          >
            {coverAsset !== '' ? (
              <AssetImage
                assetId={coverAsset}
                alt={target.title || t.editor.untitled}
                className="embed-wide-thumb"
                fallback={<Orb kind={orbOfType(target.typeId)} size={36} />}
              />
            ) : (
              <Orb kind={orbOfType(target.typeId)} size={36} />
            )}
            <span className="card-main">
              <span className="card-title">{target.title || t.editor.untitled}</span>
              {snippet !== '' ? <span className="embed-snippet">{snippet}</span> : null}
              <span className="card-meta">
                {api.typeLabel(target.typeId)}
                {tags.length > 0 ? ` · ${tags.map((tag) => `#${tag}`).join(' ')}` : ''}
              </span>
            </span>
          </button>
          <button
            type="button"
            className="embed-more"
            aria-label={t.editor.blockMenu}
            title={t.editor.blockMenu}
            onClick={(event) => api.openBlockMenu({ blockId: id, anchor: anchorOf(event.currentTarget) })}
          >
            <Icon name="more" size={14} />
          </button>
        </div>
      );
    }

    return (
      <div className="block-card embed-card embed-compact">
        <button
          type="button"
          className="embed-link-main"
          onClick={() => api.openObject(objectId)}
          title={t.actions.open}
        >
          {coverAsset !== '' ? (
            <AssetImage
              assetId={coverAsset}
              alt={target.title || t.editor.untitled}
              className="embed-compact-thumb"
              fallback={<Orb kind={orbOfType(target.typeId)} size={32} />}
            />
          ) : (
            <Orb kind={orbOfType(target.typeId)} size={32} />
          )}
          <span className="card-main">
            <span className="card-title">{target.title || t.editor.untitled}</span>
            <span className="card-meta">{api.typeLabel(target.typeId)}</span>
          </span>
        </button>
        <button
          type="button"
          className="embed-more"
          aria-label={t.editor.blockMenu}
          title={t.editor.blockMenu}
          onClick={(event) => api.openBlockMenu({ blockId: id, anchor: anchorOf(event.currentTarget) })}
        >
          <Icon name="more" size={14} />
        </button>
      </div>
    );
  }

  return (
    <div className="block-card embed-card">
      <span className="card-badge" aria-hidden="true">
        <Icon name="link" size={18} />
      </span>
      <span className="card-main">
        <span className="card-title">{t.blocks.embed}</span>
        <span className="card-meta">{objectId}</span>
      </span>
      <button type="button" className="pill" onClick={() => setPicking(true)}>
        {t.actions.select}
      </button>
      {picking ? (
        <ObjectPicker
          onClose={() => setPicking(false)}
          onPick={(picked) => {
            setPicking(false);
            api.editFields(id, { object_id: picked });
          }}
        />
      ) : null}
    </div>
  );
}

function ImageBlock({ block }: { block: Block }) {
  const api = useEditor();
  const ws = useWorkspace();
  const { t } = api;
  const id = asString(block.id);
  const width = Math.round((asNumber(block['width_percent']) ?? 1) * 100);
  const asset = asString(block['asset_id']);
  const [urlInput, setUrlInput] = useState('');
  const [busy, setBusy] = useState(false);

  const onUpload = async (file: File) => {
    if (busy) return;
    setBusy(true);
    try {
      const assetId = await uploadImageAsset(ws, file);
      api.editFields(id, { asset_id: assetId });
      api.flush(id);
      api.notify(t.toast.saved);
    } catch {
      api.notify(t.toast.error);
    } finally {
      setBusy(false);
    }
  };

  const onUploadUrl = async (event: React.FormEvent) => {
    event.preventDefault();
    if (busy) return;
    const clean = normalizeWebUrl(urlInput);
    if (!clean) return;
    setBusy(true);
    try {
      const assetId = await uploadImageFromUrl(ws, clean);
      api.editFields(id, { asset_id: assetId });
      api.flush(id);
      setUrlInput('');
      api.notify(t.toast.saved);
    } catch {
      api.notify(t.toast.error);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      className="block-card image-card"
      onPaste={(event) => {
        // The caption already took this paste (its text, or the images as new blocks below):
        // replacing the photo too would handle the same clipboard twice.
        if (event.defaultPrevented) return;
        const images = extractClipboardImages(event.clipboardData);
        if (images.length > 0) {
          event.preventDefault();
          void onUpload(images[0]!);
        }
      }}
    >
      <div className="image-frame" style={{ width: `${Math.max(25, Math.min(100, width))}%` }}>
        {asset !== '' ? (
          <AssetImage
            assetId={asset}
            alt={asString(block['caption']) || t.blocks.image}
            className="image-rendered"
            fallback={
              <span className="image-placeholder" aria-hidden="true">
                <Orb kind="image" size={44} />
              </span>
            }
          />
        ) : (
          <div className="image-upload-empty-wrap">
            <label className="image-upload-empty">
              <Icon name="upload" size={18} />
              <span>{busy ? t.editor.createModal.uploading : t.editor.pasteImageHint}</span>
              <input
                type="file"
                accept="image/*"
                className="sr-only"
                disabled={busy}
                onChange={(event) => {
                  const file = event.target.files?.[0];
                  event.target.value = '';
                  if (file) void onUpload(file);
                }}
              />
            </label>
            <form className="image-upload-url-row" onSubmit={(event) => void onUploadUrl(event)}>
              <input
                type="text"
                inputMode="url"
                className="input"
                value={urlInput}
                placeholder={t.editor.pasteImageUrl}
                disabled={busy}
                onChange={(event) => setUrlInput(event.target.value)}
              />
              <button
                type="submit"
                className="button"
                data-variant="primary"
                disabled={busy || normalizeWebUrl(urlInput) === null}
              >
                {t.actions.save}
              </button>
            </form>
          </div>
        )}
      </div>
      <div className="card-foot">
        <BlockText block={block} className="caption" placeholder={t.editor.imageCaption} label={t.editor.imageCaption} />
        <label className="button" data-variant="ghost">
          <Icon name="upload" size={12} />
          <span>{t.editor.uploadImage}</span>
          <input
            type="file"
            accept="image/*"
            className="sr-only"
            onChange={(event) => {
              const file = event.target.files?.[0];
              event.target.value = '';
              if (file) void onUpload(file);
            }}
          />
        </label>
        <label className="sr-only" htmlFor={`width-${id}`}>
          {t.editor.viewFull}
        </label>
        <select
          id={`width-${id}`}
          className="select width-select"
          value={width}
          onChange={(event) => api.editFields(id, { width_percent: Number(event.target.value) / 100 })}
        >
          {[25, 50, 75, 100].map((option) => (
            <option key={option} value={option}>
              {option}%
            </option>
          ))}
        </select>
      </div>
    </div>
  );
}

function AudioBlock({ block }: { block: Block }) {
  const api = useEditor();
  const ws = useWorkspace();
  const { t } = api;
  const id = asString(block.id);
  const assetId = asString(block['asset_id']);
  const stored = asNumber(block['duration_seconds']) ?? 0;
  const media = assetId === '' ? undefined : ws.get(mediaIdOf(assetId));
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const [url, setUrl] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [playing, setPlaying] = useState(false);
  const [position, setPosition] = useState(0);
  const [length, setLength] = useState(stored);
  const voice = useVoiceNote((newAsset, seconds) => {
    api.editFields(id, { asset_id: newAsset, duration_seconds: seconds });
    api.flush(id);
  });

  useEffect(() => setLength(stored), [stored]);

  const clock = (value: number) =>
    `${String(Math.floor(value / 60)).padStart(2, '0')}:${String(Math.floor(value % 60)).padStart(2, '0')}`;

  const toggle = async () => {
    const element = audioRef.current;
    if (playing && element) {
      element.pause();
      return;
    }
    let source = url;
    if (!source) {
      setLoading(true);
      source = await assetUrl(ws, assetId);
      setLoading(false);
      if (!source) {
        api.notify(t.editor.voice.unavailable);
        return;
      }
      setUrl(source);
    }
    const player = audioRef.current ?? new Audio();
    if (!audioRef.current) {
      audioRef.current = player;
      player.ontimeupdate = () => setPosition(player.currentTime);
      player.onloadedmetadata = () => {
        if (Number.isFinite(player.duration) && player.duration > 0) setLength(player.duration);
      };
      player.onplay = () => setPlaying(true);
      player.onpause = () => setPlaying(false);
      player.onended = () => {
        setPlaying(false);
        setPosition(0);
      };
    }
    if (player.src !== source) player.src = source;
    void player.play().catch(() => api.notify(t.editor.voice.unavailable));
  };

  useEffect(() => () => audioRef.current?.pause(), []);

  if (assetId === '') {
    const rec = voice.recorder;
    return (
      <div className="block-card audio-card audio-empty">
        <button
          type="button"
          className="button"
          data-variant={rec.recording ? 'danger' : 'primary'}
          disabled={api.readOnly || voice.saving}
          onMouseDown={(event) => event.preventDefault()}
          onClick={() => (rec.recording ? void voice.finish() : void rec.start())}
        >
          <Icon name={rec.recording ? 'stop' : 'mic'} size={14} />
          {rec.recording ? `${t.editor.voice.stop} · ${recordingClock(rec.seconds)}` : voice.saving ? t.editor.voice.saving : t.editor.voice.recordHere}
        </button>
        {rec.recording ? (
          <button type="button" className="button" data-variant="ghost" onClick={() => rec.cancel()}>
            {t.editor.voice.discard}
          </button>
        ) : (
          <label className="button" data-variant="ghost" aria-disabled={api.readOnly || voice.saving}>
            <Icon name="upload" size={14} />
            {t.editor.voice.uploadFile}
            <input
              type="file"
              accept="audio/*"
              className="sr-only"
              disabled={api.readOnly || voice.saving}
              onChange={(event) => {
                const file = event.target.files?.[0];
                event.target.value = '';
                if (!file) return;
                void uploadBinaryAsset(ws, file, 'audio')
                  .then((newAsset) => {
                    api.editFields(id, { asset_id: newAsset });
                    api.flush(id);
                  })
                  .catch(() => api.notify(t.editor.voice.failed));
              }}
            />
          </label>
        )}
      </div>
    );
  }

  return (
    <div className="block-card audio-card">
      <button
        type="button"
        className="play-button"
        aria-label={playing ? t.editor.pause : t.editor.play}
        title={playing ? t.editor.pause : t.editor.play}
        disabled={loading}
        onMouseDown={(event) => event.preventDefault()}
        onClick={() => void toggle()}
      >
        <Icon name={loading ? 'sync' : playing ? 'pause' : 'play'} size={18} className={loading ? 'spin' : 'play-glyph'} />
      </button>
      <span className="audio-main">
        <span className="audio-head">
          <span className="card-title">{media?.title || t.blocks.audio}</span>
          <span className="type-pill">
            <Orb kind="audio" size={8} />
            {t.blocks.audio}
          </span>
          <span className="audio-time">
            {clock(position)} / {clock(length)}
          </span>
        </span>
        <Waveform seed={id} bars={64} height={30} />
      </span>
    </div>
  );
}

function PdfBlock({ block }: { block: Block }) {
  const api = useEditor();
  const { t } = api;
  const id = asString(block.id);
  const pages = Math.max(1, asNumber(block['page_count']) ?? 1);
  const read = Math.max(1, Math.min(pages, asNumber(block['last_read_page']) ?? 1));
  const setPage = (next: number) => {
    const clamped = Math.max(1, Math.min(pages, next));
    api.editFields(id, { last_read_page: clamped });
    api.flush(id);
  };
  return (
    <div className="block-card media-card pdf-card">
      <span className="pdf-badge" aria-hidden="true">
        PDF
      </span>
      <span className="card-main">
        <span className="card-title">{asString(block['file_name']) || t.blocks.pdf}</span>
        <span className="card-meta">
          {t.blocks.pdf} · {read}/{pages}
        </span>
      </span>
      <div className="pdf-controls">
        <button
          type="button"
          className="pill"
          disabled={api.readOnly || read <= 1}
          aria-label={t.media.prevPage}
          onClick={() => setPage(read - 1)}
        >
          −
        </button>
        <button
          type="button"
          className="pill"
          disabled={api.readOnly || read >= pages}
          aria-label={t.media.nextPage}
          onClick={() => setPage(read + 1)}
        >
          +
        </button>
      </div>
    </div>
  );
}

function BookmarkBlock({ block }: { block: Block }) {
  const api = useEditor();
  const { t } = api;
  const id = asString(block.id);
  const url = asString(block['url']);
  const domain = asString(block['domain']);
  if (url !== '') return <WebCard block={block} objectId={asString(block['object_id'])} size="wide" />;
  return (
    <div className="block-card bookmark-card">
      <div className="card-main">
        <input
          className="input bookmark-title"
          value={asString(block['title'])}
          placeholder={t.blocks.bookmark}
          aria-label={t.blocks.bookmark}
          onChange={(event) => api.editFields(id, { title: event.target.value })}
        />
        <input
          className="input bookmark-url"
          value={url}
          placeholder="https://"
          aria-label={t.editor.bookmarkOpen}
          spellCheck={false}
          onChange={(event) => api.editFields(id, { url: event.target.value })}
        />
        <span className="card-meta">{domain || asString(block['description'])}</span>
      </div>
      {url === '' ? null : (
        <a className="pill" href={safeHref(url)} target="_blank" rel="noreferrer noopener">
          {t.editor.bookmarkOpen} <Icon name="open" size={12} />
        </a>
      )}
    </div>
  );
}

const ORB_BY_TYPE: Record<string, Parameters<typeof Orb>[0]['kind']> = {
  journal: 'journal',
  project: 'project',
  task: 'project',
  book: 'book',
  web: 'web',
  person: 'person',
  audio: 'audio',
  image: 'image',
  pdf: 'pdf',
  tag: 'tag',
};

/** Desktop embed modes (`EmbedBlockView.qml`): inline/compact are small, full is the hero card. */
function webCardSize(viewMode: string): WebCardSize {
  if (viewMode === 'compact' || viewMode === 'inline') return 'compact';
  if (viewMode === 'full') return 'full';
  return 'wide';
}

function orbOfType(typeId: string) {
  return ORB_BY_TYPE[typeId] ?? 'note';
}

function CanvasBlock({ block, objectId }: { block: Block; objectId: string }) {
  const ws = useWorkspace();
  // On a whiteboard object the board view shows (and migrates) it; here it would be drawn twice.
  if (ws.get(objectId)?.type_id === 'whiteboard') return null;
  return <WhiteboardCanvas block={block} />;
}
