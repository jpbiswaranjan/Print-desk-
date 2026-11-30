import React from 'react';

export const PRINTDESK_OFFICIAL_LOGO_PATH =
  '/assets/aistudio/WhatsApp_Image_2026-11-28_at_3.20.57_PM_d30de5a4.jpeg';

export const CREATOR_PORTRAIT_PATH = '/assets/aistudio/image_fee29187.png';

// Easy-to-replace portrait asset path for Developer 2 (Nihar Ranjan Das)
export const CO_DEVELOPER_PORTRAIT_PATH =
  '/assets/aistudio/photo_2026-11-30_21-41-12_3f359eaa.jpg';

/**
 * Resolves static assets copied from public/ into dist/ so they load reliably
 * on HTTP/HTTPS routes (including nested /upload/:pcId/:uploadCode) AND in
 * packaged Windows Electron builds loading dist/index.html over file://.
 */
export function resolvePublicAssetUrl(absolutePublicPath: string): string {
  const normalized = absolutePublicPath.startsWith('/')
    ? absolutePublicPath
    : `/${absolutePublicPath}`;
  if (typeof window !== 'undefined' && window.location.protocol === 'file:') {
    return `.${normalized}`;
  }
  return normalized;
}

interface PrintDeskLogoProps {
  size?: 'sm' | 'md' | 'lg';
  className?: string;
}

const SIZE_CLASSES: Record<'sm' | 'md' | 'lg', string> = {
  sm: 'w-8 h-8 rounded-lg',
  md: 'w-11 h-11 rounded-xl',
  lg: 'w-20 h-20 sm:w-24 sm:h-24 rounded-2xl',
};

export const PrintDeskLogo: React.FC<PrintDeskLogoProps> = ({ size = 'sm', className = '' }) => {
  return (
    <div
      className={`${SIZE_CLASSES[size]} overflow-hidden border border-slate-200 dark:border-[#243044] shrink-0 bg-[#0B122B] ${className}`}
    >
      <img
        src={resolvePublicAssetUrl(PRINTDESK_OFFICIAL_LOGO_PATH)}
        alt="PrintDesk"
        className="w-full h-full object-contain block"
        loading="eager"
        decoding="async"
      />
    </div>
  );
};
