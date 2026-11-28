import React from 'react';
import {
  CR80_DIMENSIONS_MM,
  getPaperDimensionsMm,
  type JobType,
  type PrintSettings,
} from '../shared/types';

export interface PreviewSheetItem {
  id: string;
  slot: 'front' | 'back' | 'file';
  dataUrl: string;
  rotation: number;
  label: string;
}

interface PhysicalSheetPreviewProps {
  jobType: JobType;
  settings: PrintSettings;
  items: PreviewSheetItem[];
  activePageIndex?: number;
  zoom?: number;
  showOriginalCompare?: boolean;
  compact?: boolean;
}

export const PhysicalSheetPreview: React.FC<PhysicalSheetPreviewProps> = ({
  jobType,
  settings,
  items,
  activePageIndex = 0,
  zoom = 1,
  showOriginalCompare = false,
  compact = false,
}) => {
  const { widthMm, heightMm } = getPaperDimensionsMm(settings);
  const marginMm = Math.max(0, Math.min(30, settings.marginMm ?? 10));

  // Physical mm -> preview pixel scale factor (1.75px/mm for studio, 1.15px/mm for compact mobile preview)
  const basePxPerMm = compact ? 1.15 : 1.75;
  const pxPerMm = basePxPerMm * zoom;
  const sheetW = widthMm * pxPerMm;
  const sheetH = heightMm * pxPerMm;
  const marginPx = marginMm * pxPerMm;

  const enhancementClass = (() => {
    if (showOriginalCompare) return '';
    if (settings.enhancement === 'crisp_bw') return 'enhance-crisp-bw';
    if (settings.enhancement === 'magic_color') {
      return settings.colorMode === 'bw' ? 'grayscale contrast-125' : 'enhance-magic-color';
    }
    return settings.colorMode === 'bw' ? 'grayscale' : '';
  })();

  const renderIdCardLayout = () => {
    const front = items.find((i) => i.slot === 'front');
    const back = items.find((i) => i.slot === 'back');
    const mode = settings.idCardMode || 'front_and_back';
    const cardW = CR80_DIMENSIONS_MM.widthMm * pxPerMm;
    const cardH = CR80_DIMENSIONS_MM.heightMm * pxPerMm;
    const cornerPx = CR80_DIMENSIONS_MM.cornerRadiusMm * pxPerMm;
    const gapMm = 10;
    const gapPx = gapMm * pxPerMm;

    const slotsToRender: Array<{ slot: 'front' | 'back'; item?: PreviewSheetItem }> = [];
    if (mode === 'front_only') slotsToRender.push({ slot: 'front', item: front });
    else if (mode === 'back_only') slotsToRender.push({ slot: 'back', item: back });
    else {
      slotsToRender.push({ slot: 'front', item: front });
      slotsToRender.push({ slot: 'back', item: back });
    }

    const stackMm =
      slotsToRender.length * CR80_DIMENSIONS_MM.heightMm +
      Math.max(0, slotsToRender.length - 1) * gapMm;

    let topMm = marginMm;
    if (settings.placement === 'upper_half') {
      topMm = Math.max(marginMm, (heightMm / 2 - stackMm) / 2);
    } else if (settings.placement === 'center') {
      topMm = Math.max(marginMm, (heightMm - stackMm) / 2);
    } else if (settings.placement === 'lower_half') {
      topMm = Math.max(heightMm / 2 + 8, heightMm - marginMm - stackMm - 12);
    } else if (settings.placement === 'custom') {
      topMm = Math.min(
        heightMm - stackMm - marginMm,
        Math.max(marginMm, settings.customOffsetYMm ?? 20)
      );
    }

    return (
      <div
        className="absolute left-0 right-0 flex flex-col items-center"
        style={{ top: `${topMm * pxPerMm}px`, gap: `${gapPx}px` }}
      >
        {slotsToRender.map(({ slot, item }) => (
          <div
            key={slot}
            className="relative overflow-hidden bg-slate-50 border border-dashed border-slate-300 flex items-center justify-center"
            style={{
              width: `${cardW}px`,
              height: `${cardH}px`,
              borderRadius: `${cornerPx}px`,
            }}
          >
            {item ? (
              <img
                src={item.dataUrl}
                alt={`${slot === 'front' ? 'Front' : 'Back'} ID card preview`}
                referrerPolicy="no-referrer"
                className={`w-full h-full object-contain ${enhancementClass}`}
                style={{ transform: `rotate(${item.rotation}deg)` }}
              />
            ) : (
              <span className="text-[10px] font-medium text-slate-400 select-none">
                {slot === 'front' ? 'Front (85.6 × 54 mm)' : 'Back (85.6 × 54 mm)'}
              </span>
            )}
          </div>
        ))}
      </div>
    );
  };

  const renderDocumentLayout = () => {
    const activeItem = items[activePageIndex] || items[0];
    const innerW = (widthMm - marginMm * 2) * pxPerMm;
    const isHalf = settings.placement === 'upper_half' || settings.placement === 'lower_half';
    const boxH = isHalf
      ? ((heightMm - marginMm * 2) / 2 - 4) * pxPerMm
      : (heightMm - marginMm * 2) * pxPerMm;

    let topMm = marginMm;
    if (settings.placement === 'lower_half') {
      topMm = heightMm / 2 + 4;
    } else if (settings.placement === 'custom') {
      topMm = Math.min(heightMm - 30, Math.max(marginMm, settings.customOffsetYMm ?? marginMm));
    }

    return (
      <div
        className={`absolute overflow-hidden flex justify-center ${
          settings.placement === 'center' ? 'items-center' : 'items-start'
        }`}
        style={{
          left: `${marginPx}px`,
          top: `${topMm * pxPerMm}px`,
          width: `${innerW}px`,
          height: `${boxH}px`,
        }}
      >
        {activeItem ? (
          <img
            src={activeItem.dataUrl}
            alt={activeItem.label}
            referrerPolicy="no-referrer"
            className={`${
              settings.scaling === 'actual' ? 'max-w-none max-h-none' : 'max-w-full max-h-full object-contain'
            } ${enhancementClass}`}
            style={{ transform: `rotate(${activeItem.rotation}deg)` }}
          />
        ) : (
          <div className="w-full h-full border border-dashed border-slate-300 rounded flex flex-col items-center justify-center text-slate-400 p-4 text-center">
            <span className="text-xs font-medium">Printable Area</span>
            <span className="text-[10px] font-mono mt-1">
              {(widthMm - marginMm * 2).toFixed(0)} × {(heightMm - marginMm * 2).toFixed(0)} mm
            </span>
          </div>
        )}
      </div>
    );
  };

  return (
    <div className="flex flex-col items-center">
      {/* Paper Sheet Boundary */}
      <div
        className="relative bg-white shadow-xl ring-1 ring-slate-900/15 transition-all duration-150 shrink-0"
        style={{
          width: `${sheetW}px`,
          height: `${sheetH}px`,
        }}
      >
        {/* Subtle Printable Margin Guide */}
        <div
          className="absolute pointer-events-none border border-dashed border-blue-400/35"
          style={{
            top: `${marginPx}px`,
            right: `${marginPx}px`,
            bottom: `${marginPx}px`,
            left: `${marginPx}px`,
          }}
        />

        {/* Mid-sheet fold guide for Xerox half-page placement */}
        {(settings.placement === 'upper_half' || settings.placement === 'lower_half') && (
          <div
            className="absolute left-0 right-0 border-t border-dashed border-slate-300/80 pointer-events-none"
            style={{ top: `${sheetH / 2}px` }}
          />
        )}

        {jobType === 'id_card' ? renderIdCardLayout() : renderDocumentLayout()}
      </div>

      {/* Physical Measurement Caption */}
      <div className="mt-2.5 flex flex-wrap items-center justify-center gap-x-2 gap-y-1 text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
        <span>
          {widthMm.toFixed(1)} × {heightMm.toFixed(1)} mm
        </span>
        <span aria-hidden="true">·</span>
        <span>{settings.orientation === 'landscape' ? 'Landscape' : 'Portrait'}</span>
        <span aria-hidden="true">·</span>
        <span>{settings.colorMode === 'color' ? 'Color' : 'B&W'}</span>
        <span aria-hidden="true">·</span>
        <span>
          {settings.copies} {settings.copies === 1 ? 'copy' : 'copies'}
        </span>
        {jobType === 'id_card' && (
          <>
            <span aria-hidden="true">·</span>
            <span>CR80 (85.6 × 54 mm)</span>
          </>
        )}
      </div>
    </div>
  );
};
