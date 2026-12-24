import { useEffect, useState } from 'react';
import { useLocale } from '@/i18n/useLocale';
import type { Annotation, CommentAnnotation } from '@/project/cartoproj';
import { annotationOrigin } from '@/render/annotations';
import { useDocumentStore } from '@/state/documentStore';
import { useMapInstance } from '../mapInstance';

export function CommentPopover({ editorId, onClose }: { editorId: string; onClose: () => void }) {
  const t = useLocale((s) => s.t);
  const annotation = useDocumentStore((s) =>
    s.project.annotations.find((item): item is CommentAnnotation => item.id === editorId && item.kind === 'comment'),
  );
  const projection = useMapInstance((s) => s.projection);
  const [draft, setDraft] = useState(annotation?.text ?? '');
  useEffect(() => setDraft(annotation?.text ?? ''), [annotation?.text]);
  if (!annotation) return null;
  const pos = annotationOrigin(annotation, projection);
  const commit = () => {
    useDocumentStore.getState().updateAnnotation(editorId, { text: draft } as Partial<Annotation>);
    onClose();
  };
  return (
    <div
      role="dialog"
      aria-label={t('comment.edit')}
      className="absolute z-30 flex w-56 flex-col gap-1.5 rounded-[10px] border border-[var(--divider)] bg-[var(--glass-strong)] p-2 shadow-[0_12px_36px_rgba(0,0,0,0.32)] backdrop-blur-xl"
      style={{ left: pos.x + 20, top: pos.y - 10 }}
      onPointerDown={(event) => event.stopPropagation()}
    >
      <textarea
        autoFocus
        value={draft}
        placeholder={t('comment.placeholder')}
        onChange={(event) => setDraft(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === 'Escape') {
            event.preventDefault();
            onClose();
          }
          if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) {
            event.preventDefault();
            commit();
          }
        }}
        className="h-20 resize-none rounded-[7px] border border-[var(--divider)] bg-[var(--glass-thin)] px-2 py-1.5 text-[12px] text-[var(--text)] outline-none focus:border-[var(--accent-ring)]"
      />
      <div className="flex justify-end gap-1.5">
        <button
          type="button"
          onClick={onClose}
          className="rounded-[6px] px-2 py-1 text-[11px] text-[var(--text-2)] hover:bg-[var(--hover)]"
        >
          {t('comment.cancel')}
        </button>
        <button
          type="button"
          onClick={commit}
          className="rounded-[6px] bg-[var(--accent)] px-2 py-1 text-[11px] font-semibold text-[var(--text-on-accent)]"
        >
          {t('comment.save')}
        </button>
      </div>
    </div>
  );
}
