import React, { useEffect, useRef, useState } from 'react';
import { Check, RotateCw, X } from 'lucide-react';
import { CR80_DIMENSIONS_MM } from '../shared/types';

interface ImageCropModalProps {
  file: File;
  title: string;
  lockCr80Aspect?: boolean;
  onCancel: () => void;
  onConfirm: (croppedFile: File) => void;
}

export const ImageCropModal: React.FC<ImageCropModalProps> = ({
  file,
  title,
  lockCr80Aspect = true,
  onCancel,
  onConfirm,
}) => {
  const [imageUrl, setImageUrl] = useState<string>('');
  const [naturalSize, setNaturalSize] = useState({ w: 1, h: 1 });
  const [rotation, setRotation] = useState(0);
  const [cropX, setCropX] = useState(5); // percentage 0..80
  const [cropY, setCropY] = useState(10);
  const [cropW, setCropW] = useState(90);
  const [cropH, setCropH] = useState(80);
  const [saving, setSaving] = useState(false);
  const imgRef = useRef<HTMLImageElement | null>(null);

  useEffect(() => {
    const url = URL.createObjectURL(file);
    setImageUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [file]);

  const handleImageLoad = (e: React.SyntheticEvent<HTMLImageElement>) => {
    const img = e.currentTarget;
    const nw = img.naturalWidth || 1;
    const nh = img.naturalHeight || 1;
    setNaturalSize({ w: nw, h: nh });

    if (lockCr80Aspect) {
      const targetAspect = CR80_DIMENSIONS_MM.widthMm / CR80_DIMENSIONS_MM.heightMm;
      const imgAspect = nw / nh;
      if (imgAspect > targetAspect) {
        const wPct = Math.min(92, Math.round((targetAspect / imgAspect) * 90));
        setCropW(wPct);
        setCropH(90);
        setCropX(Math.round((100 - wPct) / 2));
        setCropY(5);
      } else {
        const hPct = Math.min(92, Math.round((imgAspect / targetAspect) * 90));
        setCropW(90);
        setCropH(hPct);
        setCropX(5);
        setCropY(Math.round((100 - hPct) / 2));
      }
    }
  };

  const applyCrop = async () => {
    if (!imgRef.current) return;
    setSaving(true);
    try {
      const img = imgRef.current;
      // Step 1: Rotate onto an offscreen canvas if needed
      const rad = (rotation * Math.PI) / 180;
      const isRightAngle = rotation % 180 !== 0;
      const rotW = isRightAngle ? naturalSize.h : naturalSize.w;
      const rotH = isRightAngle ? naturalSize.w : naturalSize.h;

      const rotatedCanvas = document.createElement('canvas');
      rotatedCanvas.width = rotW;
      rotatedCanvas.height = rotH;
      const rCtx = rotatedCanvas.getContext('2d')!;
      rCtx.translate(rotW / 2, rotH / 2);
      rCtx.rotate(rad);
      rCtx.drawImage(img, -naturalSize.w / 2, -naturalSize.h / 2);

      // Step 2: Crop selected region verbatim (no pixel synthesis/alteration)
      const sx = Math.round((cropX / 100) * rotW);
      const sy = Math.round((cropY / 100) * rotH);
      const sw = Math.max(10, Math.round((cropW / 100) * rotW));
      const sh = Math.max(10, Math.round((cropH / 100) * rotH));

      const outCanvas = document.createElement('canvas');
      outCanvas.width = sw;
      outCanvas.height = sh;
      const oCtx = outCanvas.getContext('2d')!;
      oCtx.drawImage(rotatedCanvas, sx, sy, sw, sh, 0, 0, sw, sh);

      const mime = file.type === 'image/png' ? 'image/png' : 'image/jpeg';
      const blob = await new Promise<Blob | null>((resolve) =>
        outCanvas.toBlob((b) => resolve(b), mime, 0.95)
      );
      if (!blob) throw new Error('Failed to generate cropped image.');

      const croppedFile = new File([blob], file.name, {
        type: mime,
        lastModified: Date.now(),
      });
      onConfirm(croppedFile);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/65 flex items-center justify-center p-4">
      <div className="w-full max-w-xl bg-white dark:bg-[#141B28] border border-slate-200 dark:border-[#243044] rounded-xl shadow-lg overflow-hidden flex flex-col max-h-[90vh]">
        <div className="flex items-center justify-between px-5 py-3.5 border-b border-slate-200 dark:border-slate-800">
          <div>
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">{title}</h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Frame the original document without altering any text or numbers.
            </p>
          </div>
          <button
            type="button"
            onClick={onCancel}
            className="p-2 rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
            aria-label="Close crop dialog"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 overflow-y-auto space-y-4">
          <div className="relative mx-auto bg-slate-950 rounded-lg overflow-hidden flex items-center justify-center max-h-[320px]">
            <div className="relative inline-block max-h-[320px]">
              {imageUrl && (
                <img
                  ref={imgRef}
                  src={imageUrl}
                  alt="Document crop source"
                  onLoad={handleImageLoad}
                  className="max-h-[300px] w-auto object-contain block select-none"
                  style={{ transform: `rotate(${rotation}deg)` }}
                />
              )}
              <div
                className="absolute border-2 border-blue-500 bg-blue-500/10 shadow-[0_0_0_9999px_rgba(2,6,23,0.55)] pointer-events-none"
                style={{
                  left: `${cropX}%`,
                  top: `${cropY}%`,
                  width: `${cropW}%`,
                  height: `${cropH}%`,
                }}
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3 text-xs">
            <label className="space-y-1">
              <span className="text-slate-600 dark:text-slate-300 flex justify-between">
                <span>Left Inset</span>
                <span className="font-mono tabular-nums">{cropX}%</span>
              </span>
              <input
                type="range"
                min={0}
                max={Math.max(0, 100 - cropW)}
                value={cropX}
                onChange={(e) => setCropX(Number(e.target.value))}
                className="w-full accent-blue-600"
              />
            </label>
            <label className="space-y-1">
              <span className="text-slate-600 dark:text-slate-300 flex justify-between">
                <span>Top Inset</span>
                <span className="font-mono tabular-nums">{cropY}%</span>
              </span>
              <input
                type="range"
                min={0}
                max={Math.max(0, 100 - cropH)}
                value={cropY}
                onChange={(e) => setCropY(Number(e.target.value))}
                className="w-full accent-blue-600"
              />
            </label>
            <label className="space-y-1">
              <span className="text-slate-600 dark:text-slate-300 flex justify-between">
                <span>Width</span>
                <span className="font-mono tabular-nums">{cropW}%</span>
              </span>
              <input
                type="range"
                min={20}
                max={100 - cropX}
                value={cropW}
                onChange={(e) => setCropW(Number(e.target.value))}
                className="w-full accent-blue-600"
              />
            </label>
            <label className="space-y-1">
              <span className="text-slate-600 dark:text-slate-300 flex justify-between">
                <span>Height</span>
                <span className="font-mono tabular-nums">{cropH}%</span>
              </span>
              <input
                type="range"
                min={20}
                max={100 - cropY}
                value={cropH}
                onChange={(e) => setCropH(Number(e.target.value))}
                className="w-full accent-blue-600"
              />
            </label>
          </div>
        </div>

        <div className="px-5 py-3.5 border-t border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3">
          <button
            type="button"
            onClick={() => setRotation((r) => (r + 90) % 360)}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap"
          >
            <RotateCw className="w-3.5 h-3.5" />
            Rotate 90° ({rotation}°)
          </button>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onCancel}
              className="px-4 py-2 text-xs font-medium rounded-lg text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={saving}
              onClick={applyCrop}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-lg bg-blue-600 hover:bg-blue-500 text-white disabled:opacity-50 whitespace-nowrap"
            >
              <Check className="w-3.5 h-3.5" />
              {saving ? 'Applying...' : 'Apply Crop'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
