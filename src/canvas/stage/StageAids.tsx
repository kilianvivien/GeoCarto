import { Arrow, Circle, Line, Rect } from 'react-konva';
import type { AnnotationStyle } from '@/project/cartoproj';
import type { Guides } from './smartGuides';
import type { FreehandDraft } from './useBrush';
import type { ShapeDraft } from './useDrawing';
import type { Marquee } from './useMarquee';

type Size = { width: number; height: number };

/** The snapping grid, beneath the annotations. */
export function Grid({ size, spacing }: { size: Size; spacing: number }) {
  const line = (key: string, points: number[]) => (
    <Line key={key} points={points} stroke="rgba(0,122,255,0.12)" strokeWidth={1} listening={false} />
  );
  return (
    <>
      {Array.from({ length: Math.ceil(size.width / spacing) + 1 }, (_, index) =>
        line(`x-${index}`, [index * spacing, 0, index * spacing, size.height]),
      )}
      {Array.from({ length: Math.ceil(size.height / spacing) + 1 }, (_, index) =>
        line(`y-${index}`, [0, index * spacing, size.width, index * spacing]),
      )}
    </>
  );
}

/** The lines a dragged object has snapped to. */
export function SmartGuides({ guides, size }: { guides: Guides; size: Size }) {
  const line = (points: number[]) => <Line points={points} stroke="#ff2d55" strokeWidth={1} dash={[6, 4]} listening={false} />;
  return (
    <>
      {guides?.x !== undefined && line([guides.x, 0, guides.x, size.height])}
      {guides?.y !== undefined && line([0, guides.y, size.width, guides.y])}
    </>
  );
}

export function MarqueeBox({ box }: { box: Marquee['box'] }) {
  return box && <Rect {...box} fill="rgba(0,122,255,0.12)" stroke="#007aff" dash={[4, 4]} listening={false} />;
}

/** A shape being drawn click by click, up to where the pointer is. */
export function ShapeDraftPreview({ draft, style }: { draft: ShapeDraft; style: AnnotationStyle }) {
  const { x, y } = draft.position;
  const points = draft.preview ? [...draft.points, draft.preview.x - x, draft.preview.y - y] : draft.points;
  const line = { x, y, points, stroke: style.strokeColor, strokeWidth: style.strokeWidth, listening: false };
  return (
    <>
      {draft.kind === 'polygon' && (
        <Line {...line} fill={style.fillColor} opacity={0.55} closed={draft.points.length >= 6} dash={[5, 5]} />
      )}
      {draft.kind === 'measurement' && <Line {...line} dash={[6, 5]} />}
      {draft.kind === 'arrow' && points.length >= 4 && (
        <Arrow {...line} fill={style.strokeColor} pointerLength={12} pointerWidth={12} opacity={0.75} lineCap="round" lineJoin="round" />
      )}
      <Circle x={x} y={y} radius={Math.max(4, style.strokeWidth + 2)} fill={style.strokeColor} opacity={0.75} listening={false} />
    </>
  );
}

export function BrushPreview({ draft, style }: { draft: FreehandDraft; style: AnnotationStyle }) {
  return (
    <Line
      x={draft.position.x}
      y={draft.position.y}
      points={draft.points}
      stroke={style.strokeColor}
      strokeWidth={style.strokeWidth}
      opacity={0.8}
      lineCap="round"
      lineJoin="round"
      tension={draft.points.length > 4 ? 0.35 : 0}
      listening={false}
    />
  );
}
