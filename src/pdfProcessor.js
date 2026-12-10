import * as mupdf from 'mupdf';
import { PDFDocument, rgb, degrees } from 'pdf-lib';

const MM_TO_PT = 72 / 25.4;
const CARD_W = 85.6 * MM_TO_PT;
const CARD_H = 54.0 * MM_TO_PT;

// Reference eAadhaar coordinates on a 612 x 792 pt (Letter) page (top-down for mupdf)
const REF_W = 612;
const REF_H = 792;
const FRONT_REF = { x0: 48.8, y0: 573.5, x1: 300.7, y1: 733.3 };
const BACK_REF = { x0: 311.8, y0: 573.5, x1: 563.7, y1: 733.3 };

function getScaledBoxes(pageWidth, pageHeight) {
  const sx = pageWidth / REF_W;
  const sy = pageHeight / REF_H;

  return {
    front: {
      left: FRONT_REF.x0 * sx,
      right: FRONT_REF.x1 * sx,
      bottom: pageHeight - FRONT_REF.y1 * sy,
      top: pageHeight - FRONT_REF.y0 * sy,
    },
    back: {
      left: BACK_REF.x0 * sx,
      right: BACK_REF.x1 * sx,
      bottom: pageHeight - BACK_REF.y1 * sy,
      top: pageHeight - BACK_REF.y0 * sy,
    },
  };
}

/**
 * Unlocks a password-protected (or plain) eAadhaar PDF in-browser,
 * returns decrypted PDF bytes (pure vector) plus 300 DPI PNG blobs for preview & image download.
 */
export async function unlockAndExtract(fileBytes, password) {
  const doc = mupdf.Document.openDocument(fileBytes, 'application/pdf');

  if (doc.needsPassword()) {
    const cleanPass = (password || '').trim().toUpperCase();
    if (!cleanPass) {
      throw new Error('PASSWORD_REQUIRED');
    }
    const authResult = doc.authenticatePassword(cleanPass);
    if (!authResult) {
      throw new Error('WRONG_PASSWORD');
    }
  }

  const pdfDoc = doc.asPDF();
  if (!pdfDoc) {
    throw new Error('INVALID_PDF');
  }

  // Strip encryption so pdf-lib can embed vector Form XObjects directly
  const decryptedBuf = pdfDoc.saveToBuffer('encrypt=none');
  const decryptedBytes = new Uint8Array(decryptedBuf.asUint8Array());

  // Render page 0 at 300 DPI to crop crisp PNG previews & PNG downloads
  const page = doc.loadPage(0);
  const bounds = page.getBounds(); // [x0, y0, x1, y1]
  const pageW = bounds[2] - bounds[0];
  const pageH = bounds[3] - bounds[1];

  const dpi = 300;
  const scale = dpi / 72;
  const pixmap = page.toPixmap(
    mupdf.Matrix.scale(scale, scale),
    mupdf.ColorSpace.DeviceRGB,
    false,
    true
  );

  const fullW = pixmap.getWidth();
  const fullH = pixmap.getHeight();
  const pixels = pixmap.getPixels(); // RGB bytes (3 bytes per pixel)

  const sx = pageW / REF_W;
  const sy = pageH / REF_H;

  const frontPngBlob = await cropRgbToPngBlob(pixels, fullW, fullH, {
    x0: Math.round(FRONT_REF.x0 * sx * scale),
    y0: Math.round(FRONT_REF.y0 * sy * scale),
    x1: Math.round(FRONT_REF.x1 * sx * scale),
    y1: Math.round(FRONT_REF.y1 * sy * scale),
  });

  const backPngBlob = await cropRgbToPngBlob(pixels, fullW, fullH, {
    x0: Math.round(BACK_REF.x0 * sx * scale),
    y0: Math.round(BACK_REF.y0 * sy * scale),
    x1: Math.round(BACK_REF.x1 * sx * scale),
    y1: Math.round(BACK_REF.y1 * sy * scale),
  });

  return {
    decryptedBytes,
    frontPngBlob,
    backPngBlob,
  };
}

async function cropRgbToPngBlob(rgbPixels, fullW, fullH, rect) {
  const w = Math.max(1, Math.min(fullW, rect.x1) - Math.max(0, rect.x0));
  const h = Math.max(1, Math.min(fullH, rect.y1) - Math.max(0, rect.y0));
  const startX = Math.max(0, rect.x0);
  const startY = Math.max(0, rect.y0);

  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  const imgData = ctx.createImageData(w, h);
  const out = imgData.data;

  for (let row = 0; row < h; row++) {
    const srcRowOffset = ((startY + row) * fullW + startX) * 3;
    const dstRowOffset = row * w * 4;
    for (let col = 0; col < w; col++) {
      const s = srcRowOffset + col * 3;
      const d = dstRowOffset + col * 4;
      out[d] = rgbPixels[s];
      out[d + 1] = rgbPixels[s + 1];
      out[d + 2] = rgbPixels[s + 2];
      out[d + 3] = 255;
    }
  }

  ctx.putImageData(imgData, 0, 0);

  // Add crisp 1px black border around all 4 sides of the PNG
  ctx.strokeStyle = '#000000';
  ctx.lineWidth = 2;
  ctx.strokeRect(1, 1, w - 2, h - 2);

  return new Promise((resolve) => {
    canvas.toBlob((blob) => resolve(blob), 'image/png');
  });
}

async function embedCardPair(decryptedBytes, targetDoc) {
  const srcDoc = await PDFDocument.load(decryptedBytes);
  const srcPage = srcDoc.getPage(0);
  const { width, height } = srcPage.getSize();
  const boxes = getScaledBoxes(width, height);

  const frontEmbed = await targetDoc.embedPage(srcPage, boxes.front);
  const backEmbed = await targetDoc.embedPage(srcPage, boxes.back);
  return { frontEmbed, backEmbed };
}

function drawCardBorder(page, x, y, w, h) {
  page.drawRectangle({
    x,
    y,
    width: w,
    height: h,
    borderColor: rgb(0, 0, 0),
    borderWidth: 0.8,
  });
}

/**
 * Pure-vector A4 PDF: Front + Back at top of page (85.6 x 54 mm),
 * 4 mm gap + vertical dotted fold line, leaving the rest of A4 reusable.
 */
export async function buildA4Pdf(decryptedBytes) {
  const outDoc = await PDFDocument.create();
  const a4W = 210 * MM_TO_PT;
  const a4H = 297 * MM_TO_PT;
  const page = outDoc.addPage([a4W, a4H]);

  const { frontEmbed, backEmbed } = await embedCardPair(decryptedBytes, outDoc);

  const gapX = 4 * MM_TO_PT;
  const marginX = (a4W - (2 * CARD_W + gapX)) / 2;
  const topMargin = 10 * MM_TO_PT;
  const y = a4H - topMargin - CARD_H;

  const frontX = marginX;
  const backX = marginX + CARD_W + gapX;

  page.drawPage(frontEmbed, { x: frontX, y, width: CARD_W, height: CARD_H });
  page.drawPage(backEmbed, { x: backX, y, width: CARD_W, height: CARD_H });

  drawCardBorder(page, frontX, y, CARD_W, CARD_H);
  drawCardBorder(page, backX, y, CARD_W, CARD_H);

  // Vertical dotted fold line
  const foldX = marginX + CARD_W + gapX / 2;
  page.drawLine({
    start: { x: foldX, y: y - 3 * MM_TO_PT },
    end: { x: foldX, y: y + CARD_H + 3 * MM_TO_PT },
    thickness: 0.7,
    color: rgb(0.3, 0.3, 0.3),
    dashArray: [2, 2],
  });

  return outDoc.save();
}

/**
 * Pure-vector 4x6 PDF: Front upright on top, Back rotated 180 deg below,
 * 4 mm gap + horizontal dotted fold line.
 */
export async function build4x6Pdf(decryptedBytes) {
  const outDoc = await PDFDocument.create();
  const pW = 4 * 72;
  const pH = 6 * 72;
  const page = outDoc.addPage([pW, pH]);

  const { frontEmbed, backEmbed } = await embedCardPair(decryptedBytes, outDoc);

  const marginX = (pW - CARD_W) / 2;
  const gapY = 4 * MM_TO_PT;
  const marginY = (pH - (2 * CARD_H + gapY)) / 2;

  const yBack = marginY;
  const yFront = marginY + CARD_H + gapY;

  // Top card: Front upright
  page.drawPage(frontEmbed, { x: marginX, y: yFront, width: CARD_W, height: CARD_H });

  // Bottom card: Back rotated 180 degrees around (marginX + CARD_W, yBack + CARD_H)
  page.drawPage(backEmbed, {
    x: marginX + CARD_W,
    y: yBack + CARD_H,
    width: CARD_W,
    height: CARD_H,
    rotate: degrees(180),
  });

  drawCardBorder(page, marginX, yFront, CARD_W, CARD_H);
  drawCardBorder(page, marginX, yBack, CARD_W, CARD_H);

  // Horizontal dotted fold line
  const foldY = marginY + CARD_H + gapY / 2;
  page.drawLine({
    start: { x: marginX - 3 * MM_TO_PT, y: foldY },
    end: { x: marginX + CARD_W + 3 * MM_TO_PT, y: foldY },
    thickness: 0.7,
    color: rgb(0.3, 0.3, 0.3),
    dashArray: [2, 2],
  });

  return outDoc.save();
}

/**
 * Pure-vector Card Area Only PDF (Front & Back side-by-side tightly cropped).
 */
export async function buildCardAreaPdf(decryptedBytes) {
  const outDoc = await PDFDocument.create();
  const gapX = 4 * MM_TO_PT;
  const pad = 4 * MM_TO_PT;
  const pageW = 2 * CARD_W + gapX + 2 * pad;
  const pageH = CARD_H + 2 * pad;
  const page = outDoc.addPage([pageW, pageH]);

  const { frontEmbed, backEmbed } = await embedCardPair(decryptedBytes, outDoc);

  const frontX = pad;
  const backX = pad + CARD_W + gapX;

  page.drawPage(frontEmbed, { x: frontX, y: pad, width: CARD_W, height: CARD_H });
  page.drawPage(backEmbed, { x: backX, y: pad, width: CARD_W, height: CARD_H });

  drawCardBorder(page, frontX, pad, CARD_W, CARD_H);
  drawCardBorder(page, backX, pad, CARD_W, CARD_H);

  const foldX = pad + CARD_W + gapX / 2;
  page.drawLine({
    start: { x: foldX, y: pad - 2 * MM_TO_PT },
    end: { x: foldX, y: pad + CARD_H + 2 * MM_TO_PT },
    thickness: 0.7,
    color: rgb(0.3, 0.3, 0.3),
    dashArray: [2, 2],
  });

  return outDoc.save();
}

/**
 * Pure-vector Single Card PDF (Front or Back, 85.6 x 54 mm).
 */
export async function buildSingleCardPdf(decryptedBytes, side) {
  const outDoc = await PDFDocument.create();
  const page = outDoc.addPage([CARD_W, CARD_H]);

  const { frontEmbed, backEmbed } = await embedCardPair(decryptedBytes, outDoc);
  const embed = side === 'front' ? frontEmbed : backEmbed;

  page.drawPage(embed, { x: 0, y: 0, width: CARD_W, height: CARD_H });
  drawCardBorder(page, 0, 0, CARD_W, CARD_H);

  return outDoc.save();
}
