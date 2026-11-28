import {
  CR80_DIMENSIONS_MM,
  getPaperDimensionsMm,
  type DeviceIdentityInfo,
  type JobType,
  type PcStationConfig,
  type PrinterDevice,
  type PrintSettings,
} from '../shared/types';

export interface ElectronPrintRequest {
  htmlDocument: string;
  printerName: string;
  copies: number;
  color: boolean;
  landscape: boolean;
  widthMicrons: number;
  heightMicrons: number;
  silent: boolean;
}

export interface ElectronPrintBridge {
  isElectron: boolean;
  platform: string;
  backendUrl?: string;
  getAppConfig?: () => Promise<{
    backendUrl: string;
    tempStorageDir?: string;
    isPackaged: boolean;
    appVersion: string;
  }>;
  getHostname: () => Promise<string>;
  getDeviceIdentity?: () => Promise<DeviceIdentityInfo>;
  setBoundPcId?: (pcId: string | null) => Promise<DeviceIdentityInfo>;
  getPrinters: () => Promise<PrinterDevice[]>;
  printDocument: (req: ElectronPrintRequest) => Promise<{ ok: boolean; error?: string }>;
}

declare global {
  interface Window {
    printDeskElectron?: ElectronPrintBridge;
  }
}

export interface RenderedSheetAsset {
  slot: 'front' | 'back' | 'file';
  dataUrl: string;
  rotation: number;
  label: string;
}

export interface PrintExecutionResult {
  dispatched: boolean;
  confirmedComplete: boolean;
  mode: 'electron_windows' | 'browser_print_dialog';
  printerUsed: string;
  warnings: string[];
  error?: string;
}

export function isElectronDesktopRuntime(): boolean {
  return Boolean(typeof window !== 'undefined' && window.printDeskElectron?.isElectron);
}

export async function discoverPrinters(): Promise<{
  runtime: 'electron_windows' | 'web_browser';
  printers: PrinterDevice[];
  notice?: string;
}> {
  if (isElectronDesktopRuntime() && window.printDeskElectron) {
    try {
      const printers = await window.printDeskElectron.getPrinters();
      if (printers.length === 0) {
        return {
          runtime: 'electron_windows',
          printers: [],
          notice: 'No Windows printers were detected. Check Windows Printers & Scanners and refresh.',
        };
      }
      return { runtime: 'electron_windows', printers };
    } catch (error: unknown) {
      return {
        runtime: 'electron_windows',
        printers: [],
        notice:
          error instanceof Error
            ? error.message
            : 'Unable to query Windows Print Spooler.',
      };
    }
  }

  return {
    runtime: 'web_browser',
    printers: [],
    notice:
      'Web Browser mode: native Windows printer discovery and silent routing activate inside the PrintDesk Electron desktop app. Browser printing uses your OS print dialog with exact millimeter page sizing.',
  };
}

export function resolveTargetPrinter(
  station: PcStationConfig,
  settings: PrintSettings,
  availablePrinters: PrinterDevice[]
): { printerName: string; error?: string; warning?: string } {
  const wantsColor = settings.colorMode === 'color';
  const assigned = wantsColor
    ? station.samePrinter
      ? station.bwPrinter
      : station.colorPrinter
    : station.bwPrinter;

  if (!isElectronDesktopRuntime()) {
    return {
      printerName: assigned || 'System Print Dialog',
      warning: assigned
        ? `Web preview will open your OS print dialog. Select "${assigned}" in the print dialog.`
        : 'Web preview will open your OS print dialog with exact physical sheet dimensions.',
    };
  }

  if (!assigned) {
    return {
      printerName: '',
      error: wantsColor
        ? 'No Color printer is assigned. Select a Color printer (or enable "Same as B&W printer") before printing.'
        : 'No Black & White printer is assigned. Select a B&W printer before printing.',
    };
  }

  const matched = availablePrinters.find((p) => p.name === assigned);
  if (!matched) {
    return {
      printerName: assigned,
      error: `Assigned printer "${assigned}" is disconnected or no longer installed. Refresh printers and reassign.`,
    };
  }

  if (matched.status === 'offline' || matched.status === 'error') {
    return {
      printerName: assigned,
      error: `Printer "${matched.displayName}" is currently ${matched.status}. Check power/cable and retry.`,
    };
  }

  return { printerName: matched.name };
}

function getEnhancementCss(enhancement: PrintSettings['enhancement'], colorMode: PrintSettings['colorMode']): string {
  if (enhancement === 'crisp_bw') {
    return 'grayscale(100%) contrast(1.42) brightness(1.06)';
  }
  if (enhancement === 'magic_color') {
    return colorMode === 'bw'
      ? 'grayscale(100%) contrast(1.22) brightness(1.03)'
      : 'contrast(1.14) saturate(1.18) brightness(1.03)';
  }
  return colorMode === 'bw' ? 'grayscale(100%)' : 'none';
}

function safeImageDataUrl(url: string): string {
  return /^data:image\/(png|jpeg|jpg|webp);base64,[A-Za-z0-9+/=]+$/.test(url) ? url : '';
}

export function buildPhysicalPrintHtml(params: {
  jobType: JobType;
  settings: PrintSettings;
  pages: RenderedSheetAsset[];
  title: string;
}): string {
  const { widthMm, heightMm } = getPaperDimensionsMm(params.settings);
  const marginMm = Math.max(0, Math.min(30, params.settings.marginMm ?? 10));
  const filterCss = getEnhancementCss(params.settings.enhancement, params.settings.colorMode);
  const safeTitle = params.title.replace(/[<>&"']/g, '');

  const buildPageMarkup = (): string => {
    if (params.jobType === 'id_card') {
      const front = params.pages.find((p) => p.slot === 'front');
      const back = params.pages.find((p) => p.slot === 'back');
      const cardW = CR80_DIMENSIONS_MM.widthMm;
      const cardH = CR80_DIMENSIONS_MM.heightMm;
      const mode = params.settings.idCardMode || 'front_and_back';
      const cards: RenderedSheetAsset[] = [];
      if (mode === 'front_only' && front) cards.push(front);
      else if (mode === 'back_only' && back) cards.push(back);
      else {
        if (front) cards.push(front);
        if (back) cards.push(back);
      }

      const gapMm = 10;
      const stackH = cards.length * cardH + Math.max(0, cards.length - 1) * gapMm;
      let topMm = marginMm;
      if (params.settings.placement === 'upper_half') {
        topMm = Math.max(marginMm, (heightMm / 2 - stackH) / 2);
      } else if (params.settings.placement === 'center') {
        topMm = Math.max(marginMm, (heightMm - stackH) / 2);
      } else if (params.settings.placement === 'lower_half') {
        topMm = Math.max(heightMm / 2 + 8, heightMm - marginMm - stackH - 12);
      } else if (params.settings.placement === 'custom') {
        topMm = Math.min(heightMm - stackH - marginMm, Math.max(marginMm, params.settings.customOffsetYMm ?? 20));
      }

      const cardHtml = cards
        .map(
          (card) => `
            <div style="width:${cardW}mm;height:${cardH}mm;border-radius:${CR80_DIMENSIONS_MM.cornerRadiusMm}mm;overflow:hidden;border:0.2mm solid #cbd5e1;display:flex;align-items:center;justify-content:center;background:#fff;">
              <img src="${safeImageDataUrl(card.dataUrl)}" style="width:100%;height:100%;object-fit:contain;transform:rotate(${Math.round(Number(card.rotation) || 0)}deg);filter:${filterCss};" />
            </div>
          `
        )
        .join(`<div style="height:${gapMm}mm;"></div>`);

      return `
        <section class="sheet">
          <div style="position:absolute;left:0;right:0;top:${topMm.toFixed(2)}mm;display:flex;flex-direction:column;align-items:center;">
            ${cardHtml}
          </div>
        </section>
      `;
    }

    // Document / Photo sheets
    const innerW = Math.max(20, widthMm - marginMm * 2);
    const innerH = Math.max(20, heightMm - marginMm * 2);
    const isHalf = params.settings.placement === 'upper_half' || params.settings.placement === 'lower_half';
    const boxH = isHalf ? (heightMm - marginMm * 2) / 2 - 4 : innerH;

    return params.pages
      .map((page) => {
        let topOffset = marginMm;
        if (params.settings.placement === 'lower_half') {
          topOffset = heightMm / 2 + 4;
        } else if (params.settings.placement === 'custom') {
          topOffset = Math.min(heightMm - 30, Math.max(marginMm, params.settings.customOffsetYMm ?? marginMm));
        }

        const alignItems =
          params.settings.placement === 'center' ? 'center' : 'flex-start';

        const imgStyle =
          params.settings.scaling === 'actual'
            ? `max-width:none;max-height:none;transform:rotate(${Math.round(Number(page.rotation) || 0)}deg);filter:${filterCss};`
            : `max-width:100%;max-height:100%;width:auto;height:auto;object-fit:contain;transform:rotate(${Math.round(Number(page.rotation) || 0)}deg);filter:${filterCss};`;

        return `
          <section class="sheet">
            <div style="position:absolute;left:${marginMm}mm;top:${topOffset.toFixed(2)}mm;width:${innerW}mm;height:${boxH.toFixed(2)}mm;display:flex;align-items:${alignItems};justify-content:center;overflow:hidden;">
              <img src="${safeImageDataUrl(page.dataUrl)}" style="${imgStyle}" />
            </div>
          </section>
        `;
      })
      .join('');
  };

  return `<!doctype html>
<html>
  <head>
    <meta charset="utf-8" />
    <title>${safeTitle}</title>
    <style>
      @page {
        size: ${widthMm}mm ${heightMm}mm;
        margin: 0;
      }
      * { box-sizing: border-box; }
      html, body {
        margin: 0;
        padding: 0;
        background: #ffffff;
        -webkit-print-color-adjust: exact;
        print-color-adjust: exact;
      }
      .sheet {
        position: relative;
        width: ${widthMm}mm;
        height: ${heightMm}mm;
        page-break-after: always;
        break-after: page;
        overflow: hidden;
        background: #ffffff;
      }
      .sheet:last-child {
        page-break-after: auto;
        break-after: auto;
      }
    </style>
  </head>
  <body>
    ${buildPageMarkup()}
  </body>
</html>`;
}

export async function executePrintJob(params: {
  jobTitle: string;
  jobType: JobType;
  settings: PrintSettings;
  pages: RenderedSheetAsset[];
  station: PcStationConfig;
  availablePrinters: PrinterDevice[];
}): Promise<PrintExecutionResult> {
  if (params.pages.length === 0) {
    return {
      dispatched: false,
      confirmedComplete: false,
      mode: isElectronDesktopRuntime() ? 'electron_windows' : 'browser_print_dialog',
      printerUsed: '',
      warnings: [],
      error: 'No printable pages are available for this job (files may have been cleared).',
    };
  }

  const route = resolveTargetPrinter(params.station, params.settings, params.availablePrinters);
  if (route.error) {
    return {
      dispatched: false,
      confirmedComplete: false,
      mode: isElectronDesktopRuntime() ? 'electron_windows' : 'browser_print_dialog',
      printerUsed: route.printerName,
      warnings: [],
      error: route.error,
    };
  }

  const htmlDocument = buildPhysicalPrintHtml({
    jobType: params.jobType,
    settings: params.settings,
    pages: params.pages,
    title: params.jobTitle,
  });

  const { widthMm, heightMm } = getPaperDimensionsMm(params.settings);
  const warnings: string[] = route.warning ? [route.warning] : [];

  // Native Windows Electron Printing
  if (isElectronDesktopRuntime() && window.printDeskElectron) {
    const res = await window.printDeskElectron.printDocument({
      htmlDocument,
      printerName: route.printerName,
      copies: params.settings.copies,
      color: params.settings.colorMode === 'color',
      landscape: params.settings.orientation === 'landscape',
      widthMicrons: Math.round(widthMm * 1000),
      heightMicrons: Math.round(heightMm * 1000),
      silent: true,
    });

    if (!res.ok) {
      return {
        dispatched: false,
        confirmedComplete: false,
        mode: 'electron_windows',
        printerUsed: route.printerName,
        warnings,
        error: res.error || 'Windows print spooler rejected the print job.',
      };
    }

    return {
      dispatched: true,
      confirmedComplete: true,
      mode: 'electron_windows',
      printerUsed: route.printerName,
      warnings,
    };
  }

  // Real Browser Print Pipeline via isolated physical-mm iframe
  return new Promise((resolve) => {
    const iframe = document.createElement('iframe');
    iframe.style.position = 'fixed';
    iframe.style.right = '0';
    iframe.style.bottom = '0';
    iframe.style.width = '1px';
    iframe.style.height = '1px';
    iframe.style.border = '0';
    iframe.style.opacity = '0';
    iframe.setAttribute('aria-hidden', 'true');
    document.body.appendChild(iframe);

    const cleanup = () => {
      setTimeout(() => {
        if (iframe.parentNode) iframe.parentNode.removeChild(iframe);
      }, 500);
    };

    const doc = iframe.contentDocument || iframe.contentWindow?.document;
    if (!doc || !iframe.contentWindow) {
      cleanup();
      resolve({
        dispatched: false,
        confirmedComplete: false,
        mode: 'browser_print_dialog',
        printerUsed: route.printerName,
        warnings,
        error: 'Unable to open browser print frame.',
      });
      return;
    }

    doc.open();
    doc.write(htmlDocument);
    doc.close();

    const triggerPrint = () => {
      try {
        const win = iframe.contentWindow!;
        let resolved = false;
        const finish = () => {
          if (resolved) return;
          resolved = true;
          cleanup();
          // Browser print dialog cannot prove physical paper exited the printer,
          // so we mark dispatched=true and let the operator confirm completion accurately.
          resolve({
            dispatched: true,
            confirmedComplete: false,
            mode: 'browser_print_dialog',
            printerUsed: route.printerName,
            warnings: [
              ...warnings,
              `Print dialog opened (${params.settings.copies} ${params.settings.copies === 1 ? 'copy' : 'copies'}, ${widthMm}×${heightMm}mm). Confirm completion once pages finish printing.`,
            ],
          });
        };

        win.onafterprint = finish;
        win.focus();
        win.print();

        // Fallback if browser does not fire onafterprint
        setTimeout(finish, 1500);
      } catch (err: unknown) {
        cleanup();
        resolve({
          dispatched: false,
          confirmedComplete: false,
          mode: 'browser_print_dialog',
          printerUsed: route.printerName,
          warnings,
          error: err instanceof Error ? err.message : 'Browser print invocation failed.',
        });
      }
    };

    // Wait for all images inside the print frame to load before printing
    const imgs = Array.from(doc.querySelectorAll('img'));
    if (imgs.length === 0) {
      setTimeout(triggerPrint, 120);
      return;
    }

    let loaded = 0;
    const onDone = () => {
      loaded++;
      if (loaded >= imgs.length) {
        setTimeout(triggerPrint, 80);
      }
    };
    for (const img of imgs) {
      if (img.complete) onDone();
      else {
        img.onload = onDone;
        img.onerror = onDone;
      }
    }
  });
}
