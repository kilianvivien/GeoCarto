import { useCallback, useState } from 'react';
import type { Annotation, PinAnnotation, TextAnnotation } from '@/project/cartoproj';
import { useDocumentStore } from '@/state/documentStore';
import { useToolStore } from '@/state/toolStore';

type Editable = TextAnnotation | PinAnnotation;

export function hasEditableText(annotation: Annotation | undefined): annotation is Editable {
  return annotation?.kind === 'text' || annotation?.kind === 'pin';
}

export interface TextEditing {
  draft: { id: string; value: string } | null;
  start: (annotation: Annotation) => void;
  change: (value: string) => void;
  commit: () => void;
  cancel: () => void;
}

/** Typing over the text of an annotation, right where it stands. */
export function useTextEditing(): TextEditing {
  const [draft, setDraft] = useState<TextEditing['draft']>(null);

  const start = useCallback((annotation: Annotation) => {
    if (!hasEditableText(annotation) || annotation.locked || !annotation.visible) return;
    useDocumentStore.getState().selectAnnotation(annotation.id);
    useToolStore.getState().setActiveTool('move');
    setDraft({ id: annotation.id, value: annotation.kind === 'pin' ? annotation.label : annotation.text });
  }, []);

  return {
    draft,
    start,
    change: (value) => setDraft((current) => current && { ...current, value }),
    commit: () => {
      if (!draft) return;
      const { project, updateAnnotation } = useDocumentStore.getState();
      const text = draft.value.trim() || 'Label';
      const isPin = project.annotations.find((item) => item.id === draft.id)?.kind === 'pin';
      updateAnnotation(draft.id, (isPin ? { label: text } : { text }) as Partial<Annotation>);
      setDraft(null);
    },
    cancel: () => setDraft(null),
  };
}
