import { useRef } from 'react';
import { useHeavyImport } from '@/import/heavyImport';
import { useLocale } from '@/i18n/useLocale';
import { useModalFocusTrap } from './useModalFocusTrap';

const BUTTON =
  'rounded-full px-3 py-1.5 text-[12px] font-medium transition-colors pointer-coarse:min-h-11 pointer-coarse:px-4';

/** Asks what to do with an imported layer that would make the editor slow. */
export function HeavyImportPrompt() {
  const t = useLocale((s) => s.t);
  const locale = useLocale((s) => s.locale);
  const { request, answer } = useHeavyImport();
  const dialogRef = useRef<HTMLDivElement>(null);
  useModalFocusTrap(request !== null, dialogRef, () => answer('skip'));
  if (!request) return null;

  const format = (value: number) => value.toLocaleString(locale);
  const { features, coordinates } = request.complexity;
  const primary = `${BUTTON} bg-[var(--accent)] font-semibold text-[var(--text-on-accent)] hover:brightness-105`;
  const secondary = `${BUTTON} text-[var(--text-2)] hover:bg-[var(--hover)] hover:text-[var(--text)]`;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-[var(--scrim)]">
      <div
        ref={dialogRef}
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="heavy-import-title"
        aria-describedby="heavy-import-body"
        className="glass w-[min(420px,calc(100vw-2rem))] rounded-[var(--radius-md)] bg-[var(--surface-modal)] p-5 text-[var(--text)] shadow-[0_24px_60px_rgba(0,0,0,0.45)]"
      >
        <div id="heavy-import-title" className="text-[14px] font-semibold">
          {t('import.heavyTitle', { layer: request.layer })}
        </div>
        <div id="heavy-import-body" className="mt-2 grid gap-2 text-[12px] leading-snug text-[var(--text-2)]">
          <p>{t('import.heavyBody', { features: format(features), coordinates: format(coordinates) })}</p>
          <p>{t(request.canSimplify ? 'import.heavySimplifyHint' : 'import.heavyNoSimplifyHint')}</p>
        </div>
        <div className="mt-4 flex flex-wrap justify-end gap-2">
          <button type="button" className={secondary} onClick={() => answer('skip')}>
            {t('import.heavySkip')}
          </button>
          <button type="button" className={request.canSimplify ? secondary : primary} onClick={() => answer('keep')}>
            {t('import.heavyKeep')}
          </button>
          {request.canSimplify && (
            <button type="button" className={primary} onClick={() => answer('simplify')}>
              {t('import.heavySimplify')}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
