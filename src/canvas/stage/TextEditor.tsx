import { useEffect, useRef } from 'react';
import { useLocale } from '@/i18n/useLocale';
import { annotationOrigin } from '@/render/annotations';
import { useDocumentStore } from '@/state/documentStore';
import type { CanvasProjection } from '../canvasProjection';
import { hasEditableText, type TextEditing } from './useTextEditing';

export function TextEditor({ editing, projection }: { editing: TextEditing; projection: CanvasProjection | null }) {
  const t = useLocale((s) => s.t);
  const ref = useRef<HTMLTextAreaElement>(null);
  const id = editing.draft?.id;
  const annotation = useDocumentStore((s) =>
    id === undefined ? undefined : s.project.annotations.find((item) => item.id === id),
  );

  useEffect(() => {
    if (id === undefined) return;
    requestAnimationFrame(() => {
      ref.current?.focus();
      ref.current?.select();
    });
  }, [id]);

  if (!editing.draft || !hasEditableText(annotation) || !annotation.visible || annotation.locked) return null;
  const { style } = annotation;
  const origin = annotationOrigin(annotation, projection);
  const box =
    annotation.kind === 'pin'
      ? {
          left: origin.x + annotation.size * 0.65,
          top: origin.y - annotation.size / 2,
          width: Math.max(120, annotation.label.length * style.textSize * 0.62),
        }
      : { left: origin.x, top: origin.y, width: annotation.width };

  return (
    <textarea
      ref={ref}
      aria-label={t('canvas.editText')}
      value={editing.draft.value}
      onChange={(event) => editing.change(event.target.value)}
      onBlur={editing.commit}
      onKeyDown={(event) => {
        if (event.key === 'Escape') {
          event.preventDefault();
          editing.cancel();
        }
        if (event.key === 'Enter' && !event.shiftKey) {
          event.preventDefault();
          editing.commit();
        }
      }}
      className="absolute z-30 resize-none rounded-[6px] border border-[var(--accent)] bg-[var(--glass)] px-2 py-1 text-[var(--text)] outline-none shadow-[0_8px_24px_rgba(0,0,0,0.24)]"
      style={{
        ...box,
        minHeight: style.textSize + 18,
        fontFamily: style.fontFamily,
        fontSize: style.textSize,
        color: style.textColor,
        lineHeight: 1.2,
        transform: `rotate(${annotation.rotation}deg)`,
        transformOrigin: 'top left',
      }}
    />
  );
}
