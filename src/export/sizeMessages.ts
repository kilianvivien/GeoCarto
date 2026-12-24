import { translate } from '@/i18n/useLocale';
import type { ExportSizeProblem } from './limits';

/** Why an export of this size is refused, in the user's language. */
export function sizeProblemMessage(problem: ExportSizeProblem): string {
  switch (problem.code) {
    case 'invalid':
      return translate('errors.invalidDimensions');
    case 'side':
      return translate('errors.exportTooWide', { limit: problem.limit });
    case 'pixels':
      return translate('errors.exportTooManyPixels', { limit: Math.round(problem.limit / 1_000_000) });
    case 'pdfPage':
      return translate('errors.pdfPageTooLarge', { limit: problem.limit / 72 });
  }
}
