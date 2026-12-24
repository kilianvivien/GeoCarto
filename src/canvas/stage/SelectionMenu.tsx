import { useLocale } from '@/i18n/useLocale';
import { useDocumentStore } from '@/state/documentStore';

export function SelectionMenu({ menu, onClose }: { menu: { x: number; y: number; ids: string[] }; onClose: () => void }) {
  const t = useLocale((s) => s.t);
  const annotations = useDocumentStore((s) => s.project.annotations);
  return (
    <div
      role="menu"
      aria-label={t('canvas.selectionMenu')}
      className="absolute z-40 min-w-36 rounded-[10px] border border-[var(--divider)] bg-[var(--glass-strong)] p-1 text-[12px] text-[var(--text)] shadow-[0_12px_36px_rgba(0,0,0,0.24)] backdrop-blur-xl"
      style={{ left: menu.x, top: menu.y }}
      onPointerDown={(event) => event.stopPropagation()}
    >
      <button
        type="button"
        role="menuitem"
        disabled={menu.ids.length < 2}
        onClick={() => {
          useDocumentStore.getState().setSelectedAnnotations(menu.ids);
          useDocumentStore.getState().groupSelectedAnnotations();
          onClose();
        }}
        className="flex w-full items-center rounded-[7px] px-2.5 py-1.5 text-left disabled:cursor-not-allowed disabled:text-[var(--text-3)] enabled:hover:bg-[var(--hover)] pointer-coarse:py-3"
      >
        {t('canvas.group')}
      </button>
      <button
        type="button"
        role="menuitem"
        disabled={!annotations.some((annotation) => menu.ids.includes(annotation.id) && annotation.groupId)}
        onClick={() => {
          useDocumentStore.getState().setSelectedAnnotations(menu.ids);
          useDocumentStore.getState().ungroupSelectedAnnotations();
          onClose();
        }}
        className="flex w-full items-center rounded-[7px] px-2.5 py-1.5 text-left disabled:cursor-not-allowed disabled:text-[var(--text-3)] enabled:hover:bg-[var(--hover)] pointer-coarse:py-3"
      >
        {t('canvas.ungroup')}
      </button>
    </div>
  );
}
