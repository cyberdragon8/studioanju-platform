"use client";

// Reads a PDF in the browser so a designer can see its pages before uploading, choose the one with the floor plan,
// and send just that page as a sharp picture. The PDF reader loads only when a PDF is chosen.

type PdfDocument = { numPages: number; getPage: (n: number) => Promise<PdfPage>; destroy: () => Promise<void> };
type PdfPage = { getViewport: (o: { scale: number }) => { width: number; height: number }; render: (o: { canvas: HTMLCanvasElement; canvasContext: CanvasRenderingContext2D; viewport: { width: number; height: number } }) => { promise: Promise<void> } };

export type OpenPdf = {
  pages: number;
  // Draws a page into a new canvas the given number of pixels wide.
  draw: (page: number, width: number) => Promise<HTMLCanvasElement>;
  close: () => void;
};

export const MAX_PREVIEW_PAGES = 12;

export async function openPdf(file: File): Promise<OpenPdf> {
  const pdfjs = await import("pdfjs-dist");
  pdfjs.GlobalWorkerOptions.workerSrc = new URL("pdfjs-dist/build/pdf.worker.min.mjs", import.meta.url).toString();
  // A PDF is untrusted input, so the reader never compiles code from it. pdf.js 6 has no such path any more and
  // ignores the setting; it stays so an older reader could never switch it back on.
  const params = { data: new Uint8Array(await file.arrayBuffer()), isEvalSupported: false } as Parameters<typeof pdfjs.getDocument>[0];
  const doc = (await pdfjs.getDocument(params).promise) as unknown as PdfDocument;
  return {
    pages: doc.numPages,
    async draw(n, width) {
      const page = await doc.getPage(n);
      const base = page.getViewport({ scale: 1 });
      const viewport = page.getViewport({ scale: width / base.width });
      const canvas = document.createElement("canvas");
      canvas.width = Math.round(viewport.width);
      canvas.height = Math.round(viewport.height);
      const context = canvas.getContext("2d");
      if (!context) throw new Error("No canvas");
      // A white page behind the drawing, since many plans are drawn with no background.
      context.fillStyle = "#ffffff";
      context.fillRect(0, 0, canvas.width, canvas.height);
      await page.render({ canvas, canvasContext: context, viewport }).promise;
      return canvas;
    },
    close: () => void doc.destroy(),
  };
}

export const canvasToPng = (canvas: HTMLCanvasElement) => new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/png"));
