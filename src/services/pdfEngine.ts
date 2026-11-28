import * as pdfjsLib from 'pdfjs-dist';
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;

export interface PdfRenderResult {
  dataUrl: string;
  pageCount: number;
  widthPx: number;
  heightPx: number;
}

export async function inspectPdfPageCount(blob: Blob): Promise<number> {
  const buffer = await blob.arrayBuffer();
  const loadingTask = pdfjsLib.getDocument({ data: new Uint8Array(buffer) });
  try {
    const pdf = await loadingTask.promise;
    return pdf.numPages;
  } finally {
    await loadingTask.destroy();
  }
}

export async function renderPdfPageToDataUrl(
  blob: Blob,
  pageNumber: number,
  scale = 1.75
): Promise<PdfRenderResult> {
  const buffer = await blob.arrayBuffer();
  const loadingTask = pdfjsLib.getDocument({ data: new Uint8Array(buffer) });

  try {
    const pdf = await loadingTask.promise;
    const safePage = Math.max(1, Math.min(pdf.numPages, pageNumber));
    const page = await pdf.getPage(safePage);
    const viewport = page.getViewport({ scale });

    const canvas = document.createElement('canvas');
    const context = canvas.getContext('2d');
    if (!context) {
      throw new Error('Canvas 2D context unavailable for PDF rendering.');
    }

    canvas.width = Math.ceil(viewport.width);
    canvas.height = Math.ceil(viewport.height);

    await page.render({
      canvas,
      canvasContext: context,
      viewport,
    }).promise;

    const dataUrl = canvas.toDataURL('image/png');
    return {
      dataUrl,
      pageCount: pdf.numPages,
      widthPx: canvas.width,
      heightPx: canvas.height,
    };
  } finally {
    await loadingTask.destroy();
  }
}
