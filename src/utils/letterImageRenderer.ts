import { LetterDesignId, MemberLetter } from '../types';
import { CARD_FONT_FAMILY, ensureCardFontLoaded } from './photocardCache';

const CARD_W = 1080;
const MIN_CARD_H = 1350;

function wrapLines(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
): string[] {
  const paragraphs = (text || '').replace(/\r\n/g, '\n').split('\n');
  const lines: string[] = [];

  for (const para of paragraphs) {
    if (!para.trim()) {
      lines.push('');
      continue;
    }
    const words = para.split(/\s+/);
    let current = '';
    for (const word of words) {
      const test = current ? `${current} ${word}` : word;
      if (ctx.measureText(test).width <= maxWidth) {
        current = test;
      } else {
        if (current) lines.push(current);
        if (ctx.measureText(word).width > maxWidth) {
          let chunk = '';
          for (const ch of word) {
            if (ctx.measureText(chunk + ch).width <= maxWidth) {
              chunk += ch;
            } else {
              if (chunk) lines.push(chunk);
              chunk = ch;
            }
          }
          current = chunk;
        } else {
          current = word;
        }
      }
    }
    if (current) lines.push(current);
  }
  return lines;
}

function drawTornRectPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  seed = 7,
) {
  ctx.beginPath();
  const step = 28;
  ctx.moveTo(x, y);
  let i = 0;
  for (let px = x + step; px < x + w; px += step) {
    i += 1;
    const jitter = Math.sin(i * 1.9 + seed) * 3.5;
    ctx.lineTo(px, y + jitter);
  }
  ctx.lineTo(x + w, y);
  for (let py = y + step; py < y + h; py += step) {
    i += 1;
    const jitter = Math.cos(i * 2.1 + seed) * 3.5;
    ctx.lineTo(x + w + jitter, py);
  }
  ctx.lineTo(x + w, y + h);
  for (let px = x + w - step; px > x; px -= step) {
    i += 1;
    const jitter = Math.sin(i * 1.7 + seed) * 3.5;
    ctx.lineTo(px, y + h + jitter);
  }
  ctx.lineTo(x, y + h);
  for (let py = y + h - step; py > y; py -= step) {
    i += 1;
    const jitter = Math.cos(i * 2.3 + seed) * 3.5;
    ctx.lineTo(x + jitter, py);
  }
  ctx.closePath();
}

function drawTapeStrip(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  angleDeg: number,
) {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate((angleDeg * Math.PI) / 180);
  ctx.fillStyle = 'rgba(246, 238, 218, 0.72)';
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.45)';
  ctx.lineWidth = 2;
  ctx.fillRect(-88, -22, 176, 44);
  ctx.strokeRect(-88, -22, 176, 44);
  ctx.restore();
}

function drawPaperBackground(
  ctx: CanvasRenderingContext2D,
  designId: LetterDesignId,
  px: number,
  py: number,
  pw: number,
  ph: number,
  notebookLineSpacing = 54,
) {
  ctx.save();
  ctx.shadowColor = 'rgba(0, 0, 0, 0.55)';
  ctx.shadowBlur = 36;
  ctx.shadowOffsetY = 14;

  if (designId === 'taped_parchment') {
    drawTornRectPath(ctx, px, py, pw, ph, 11);
    ctx.fillStyle = '#E6D8BF';
    ctx.fill();
    ctx.restore();

    // Subtle paper specks
    ctx.save();
    for (let i = 0; i < 180; i += 1) {
      const sx = px + ((i * 137) % pw);
      const sy = py + ((i * 293) % ph);
      ctx.fillStyle = i % 2 === 0 ? 'rgba(110, 78, 40, 0.04)' : 'rgba(255, 255, 255, 0.14)';
      ctx.fillRect(sx, sy, 3, 3);
    }
    ctx.restore();

    drawTapeStrip(ctx, px + 36, py + 22, -38);
    drawTapeStrip(ctx, px + pw - 36, py + ph - 22, -38);
    return;
  }

  if (designId === 'handmade_stone') {
    drawTornRectPath(ctx, px, py, pw, ph, 23);
    ctx.fillStyle = '#DCDAD3';
    ctx.fill();
    ctx.restore();

    ctx.save();
    for (let i = 0; i < 240; i += 1) {
      const sx = px + ((i * 173) % pw);
      const sy = py + ((i * 251) % ph);
      ctx.fillStyle = i % 2 === 0 ? 'rgba(0, 0, 0, 0.04)' : 'rgba(255, 255, 255, 0.22)';
      ctx.fillRect(sx, sy, 3, 2);
    }
    ctx.restore();
    return;
  }

  if (designId === 'airmail') {
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(px, py, pw, ph);
    ctx.restore();

    // Diagonal red & blue airmail stripes border
    const border = 20;
    ctx.save();
    ctx.beginPath();
    ctx.rect(px, py, pw, ph);
    ctx.clip();
    const stripePitch = 64;
    for (let d = -ph; d < pw + ph; d += stripePitch) {
      ctx.fillStyle = '#B91C1C';
      ctx.beginPath();
      ctx.moveTo(px + d, py);
      ctx.lineTo(px + d + 20, py);
      ctx.lineTo(px + d + 20 - ph, py + ph);
      ctx.lineTo(px + d - ph, py + ph);
      ctx.closePath();
      ctx.fill();

      ctx.fillStyle = '#1E3A8A';
      ctx.beginPath();
      ctx.moveTo(px + d + 32, py);
      ctx.lineTo(px + d + 52, py);
      ctx.lineTo(px + d + 52 - ph, py + ph);
      ctx.lineTo(px + d + 32 - ph, py + ph);
      ctx.closePath();
      ctx.fill();
    }
    ctx.restore();

    // Inner bright gradient letter paper
    const ix = px + border;
    const iy = py + border;
    const iw = pw - border * 2;
    const ih = ph - border * 2;
    const grad = ctx.createLinearGradient(0, iy, 0, iy + ih);
    grad.addColorStop(0, '#E9F1FC');
    grad.addColorStop(0.5, '#F8FAFF');
    grad.addColorStop(1, '#FFFFFF');
    ctx.fillStyle = grad;
    ctx.fillRect(ix, iy, iw, ih);

    // Circular stamp top-right
    ctx.save();
    ctx.translate(ix + iw - 90, iy + 86);
    ctx.rotate(-0.2);
    ctx.strokeStyle = 'rgba(112, 133, 173, 0.65)';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.arc(0, 0, 58, 0, Math.PI * 2);
    ctx.stroke();
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(0, 0, 46, 0, Math.PI * 2);
    ctx.stroke();
    ctx.fillStyle = 'rgba(112, 133, 173, 0.78)';
    ctx.font = `bold 14px "${CARD_FONT_FAMILY}", sans-serif`;
    ctx.textAlign = 'center';
    ctx.fillText('CHIRKUMAR', 0, -14);
    ctx.fillRect(-26, -4, 52, 2);
    ctx.fillRect(-26, 4, 52, 2);
    ctx.font = `bold 15px "${CARD_FONT_FAMILY}", sans-serif`;
    ctx.fillText('চিঠি', 0, 26);
    ctx.restore();

    // Bottom-left উড়ো চিঠি label
    ctx.save();
    ctx.fillStyle = '#5D739B';
    ctx.font = `bold 22px "${CARD_FONT_FAMILY}", sans-serif`;
    ctx.fillText('✈ উড়ো চিঠি', ix + 34, iy + ih - 28);
    ctx.restore();
    return;
  }

  if (designId === 'midnight_diary') {
    ctx.fillStyle = '#161E31';
    ctx.fillRect(px, py, pw, ph);
    ctx.restore();

    ctx.save();
    ctx.strokeStyle = 'rgba(201, 168, 106, 0.5)';
    ctx.lineWidth = 2.5;
    ctx.strokeRect(px + 20, py + 20, pw - 40, ph - 40);
    ctx.restore();
    return;
  }

  // Default: 'notebook' (ruled notebook lines + left vertical margin)
  ctx.fillStyle = '#EFF1F4';
  ctx.fillRect(px, py, pw, ph);
  ctx.restore();

  ctx.save();
  ctx.strokeStyle = '#C9D2DE';
  ctx.lineWidth = 2;
  const lineSpacing = Math.max(32, notebookLineSpacing);
  for (let ly = py + 58; ly < py + ph - 20; ly += lineSpacing) {
    ctx.beginPath();
    ctx.moveTo(px, ly);
    ctx.lineTo(px + pw, ly);
    ctx.stroke();
  }
  // Vertical left margin rule
  ctx.strokeStyle = '#92BAC3';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(px + 116, py);
  ctx.lineTo(px + 116, py + ph);
  ctx.stroke();
  ctx.restore();
}

async function renderLetterCanvas(
  letter: Pick<MemberLetter, 'senderName' | 'recipientName' | 'message' | 'replyText' | 'designId'>,
  recipientLetterUrl: string,
): Promise<HTMLCanvasElement> {
  await ensureCardFontLoaded();

  const designId: LetterDesignId = letter.designId || 'notebook';
  const paperX = 95;
  const paperY = 88;
  const paperW = CARD_W - paperX * 2;
  const contentLeft =
    designId === 'notebook'
      ? paperX + 148
      : designId === 'airmail'
        ? paperX + 58
        : paperX + 64;
  const contentRight = designId === 'airmail' ? paperX + paperW - 58 : paperX + paperW - 64;
  const contentMaxW = contentRight - contentLeft;

  // Measure pass using temporary canvas context
  const measureCanvas = document.createElement('canvas');
  measureCanvas.width = CARD_W;
  measureCanvas.height = MIN_CARD_H;
  const mctx = measureCanvas.getContext('2d')!;

  const combinedLen = letter.message.length + (letter.replyText ? letter.replyText.trim().length : 0);
  let bodyFontSize = 31;
  if (combinedLen > 180) bodyFontSize = 27;
  if (combinedLen > 420) bodyFontSize = 23;
  if (combinedLen > 800) bodyFontSize = 20;
  if (combinedLen > 1250) bodyFontSize = 18;
  const lineStep =
    designId === 'notebook'
      ? Math.max(34, Math.round(bodyFontSize * 1.74))
      : Math.max(30, Math.round(bodyFontSize * 1.62));

  mctx.font = `400 ${bodyFontSize}px "${CARD_FONT_FAMILY}", system-ui, sans-serif`;
  const msgLines = wrapLines(mctx, letter.message, contentMaxW);

  let replyLines: string[] = [];
  const replyFontSize = bodyFontSize;
  const replyLineStep = lineStep;
  if (letter.replyText?.trim()) {
    mctx.font = `400 ${replyFontSize}px "${CARD_FONT_FAMILY}", system-ui, sans-serif`;
    replyLines = wrapLines(mctx, letter.replyText.trim(), contentMaxW);
  }

  const greetingH = lineStep;
  const msgH = Math.max(1, msgLines.length) * lineStep;
  const sigH = 92;
  const replySectionH =
    replyLines.length > 0 ? 54 + Math.max(1, replyLines.length) * replyLineStep + 14 : 0;
  const bottomPaperPad = designId === 'airmail' ? 76 : 48;
  const computedPaperH = Math.max(
    260,
    72 + greetingH + 12 + msgH + sigH + replySectionH + bottomPaperPad,
  );
  const footerAreaH = 260;
  const canvasH = paperY + computedPaperH + footerAreaH;

  const canvas = document.createElement('canvas');
  canvas.width = CARD_W;
  canvas.height = canvasH;
  const ctx = canvas.getContext('2d')!;

  // Dark Navy Outer Stage (matches screenshot 1)
  ctx.fillStyle = '#0F1424';
  ctx.fillRect(0, 0, CARD_W, canvasH);

  drawPaperBackground(ctx, designId, paperX, paperY, paperW, computedPaperH, lineStep);

  const inkColor =
    designId === 'midnight_diary'
      ? '#F5EFE2'
      : designId === 'taped_parchment'
        ? '#3A2B1C'
        : '#1E2532';
  const mutedInk =
    designId === 'midnight_diary'
      ? '#C9A86A'
      : designId === 'taped_parchment'
        ? '#6A553D'
        : '#475569';

  // Render greeting + letter body
  ctx.fillStyle = inkColor;
  ctx.textBaseline = 'alphabetic';
  ctx.textAlign = 'left';

  let cursorY =
    designId === 'notebook'
      ? paperY + 58 + lineStep - 12
      : paperY + 96;

  ctx.font = `600 ${Math.min(31, bodyFontSize + 1)}px "${CARD_FONT_FAMILY}", system-ui, sans-serif`;
  ctx.fillText(`প্রিয় ${letter.recipientName},`, contentLeft, cursorY);
  cursorY += lineStep + (designId === 'notebook' ? 0 : 10);

  ctx.font = `400 ${bodyFontSize}px "${CARD_FONT_FAMILY}", system-ui, sans-serif`;
  for (const line of msgLines) {
    if (line) {
      ctx.fillText(line, contentLeft, cursorY);
    }
    cursorY += lineStep;
  }

  // Render Signature ("ইতি \n SenderName")
  cursorY += 28;
  ctx.textAlign = 'center';
  const sigCenterX = contentLeft + contentMaxW * 0.45;
  ctx.fillStyle = mutedInk;
  ctx.font = `600 ${Math.max(20, Math.min(27, bodyFontSize))}px "${CARD_FONT_FAMILY}", system-ui, sans-serif`;
  ctx.fillText('ইতি', sigCenterX, cursorY);
  cursorY += Math.max(30, Math.round(bodyFontSize * 1.35));
  ctx.fillStyle = inkColor;
  ctx.font = `700 ${Math.max(22, Math.min(31, bodyFontSize + 2))}px "${CARD_FONT_FAMILY}", system-ui, sans-serif`;
  ctx.fillText(letter.senderName, sigCenterX, cursorY);

  // Render Recipient's Reply directly on the same stationery paper (no separate card/box)
  if (replyLines.length > 0) {
    cursorY += 32;
    ctx.save();
    ctx.strokeStyle =
      designId === 'midnight_diary'
        ? 'rgba(201, 168, 106, 0.32)'
        : designId === 'taped_parchment'
          ? 'rgba(138, 107, 70, 0.35)'
          : 'rgba(100, 116, 139, 0.32)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(contentLeft, cursorY);
    ctx.lineTo(contentLeft + contentMaxW, cursorY);
    ctx.stroke();

    cursorY += 34;
    ctx.textAlign = 'left';
    ctx.fillStyle = mutedInk;
    ctx.font = `700 ${Math.max(19, Math.min(24, bodyFontSize - 2))}px "${CARD_FONT_FAMILY}", system-ui, sans-serif`;
    ctx.fillText(`${letter.recipientName}-এর উত্তর:`, contentLeft, cursorY);

    cursorY += Math.max(34, Math.round(replyLineStep * 0.92));
    ctx.fillStyle = inkColor;
    ctx.font = `400 ${replyFontSize}px "${CARD_FONT_FAMILY}", system-ui, sans-serif`;
    for (const rLine of replyLines) {
      if (rLine) ctx.fillText(rLine, contentLeft, cursorY);
      cursorY += replyLineStep;
    }
    ctx.restore();
  }

  // Footer on the dark navy stage below paper
  const footerTop = paperY + computedPaperH + 56;
  ctx.textAlign = 'center';
  ctx.fillStyle = '#CBD5E1';
  ctx.font = `600 26px "${CARD_FONT_FAMILY}", system-ui, sans-serif`;
  ctx.fillText('চিঠি লিখুন', CARD_W / 2, footerTop);

  ctx.fillStyle = '#93C5FD';
  ctx.font = `600 25px monospace`;
  ctx.fillText(recipientLetterUrl, CARD_W / 2, footerTop + 40);

  // Brand footer pill ("চিরকুমার চিঠি")
  const brandY = footerTop + 115;
  ctx.save();
  ctx.fillStyle = '#6366F1';
  ctx.beginPath();
  ctx.roundRect(CARD_W / 2 - 148, brandY - 34, 54, 54, 14);
  ctx.fill();

  // Simple letter glyph inside brand box
  ctx.strokeStyle = '#FFFFFF';
  ctx.lineWidth = 3;
  ctx.strokeRect(CARD_W / 2 - 134, brandY - 20, 26, 20);
  ctx.beginPath();
  ctx.moveTo(CARD_W / 2 - 134, brandY - 20);
  ctx.lineTo(CARD_W / 2 - 121, brandY - 9);
  ctx.lineTo(CARD_W / 2 - 108, brandY - 20);
  ctx.stroke();

  ctx.textAlign = 'left';
  ctx.fillStyle = '#FFFFFF';
  ctx.font = `700 28px "${CARD_FONT_FAMILY}", system-ui, sans-serif`;
  ctx.fillText('চিরকুমার চিঠি', CARD_W / 2 - 80, brandY - 8);
  ctx.fillStyle = '#94A3B8';
  ctx.font = `400 19px "${CARD_FONT_FAMILY}", system-ui, sans-serif`;
  ctx.fillText('চিরকুমার সংঘ বাংলাদেশ', CARD_W / 2 - 80, brandY + 18);
  ctx.restore();

  return canvas;
}

export async function renderLetterCardPngBlob(
  letter: Pick<MemberLetter, 'senderName' | 'recipientName' | 'message' | 'replyText' | 'designId'>,
  recipientLetterUrl: string,
): Promise<Blob> {
  const canvas = await renderLetterCanvas(letter, recipientLetterUrl);
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (blob) resolve(blob);
        else reject(new Error('PNG তৈরি করা যায়নি'));
      },
      'image/png',
      0.95,
    );
  });
}

export async function renderLetterCardOgDataUrl(
  letter: Pick<MemberLetter, 'senderName' | 'recipientName' | 'message' | 'replyText' | 'designId'>,
  recipientLetterUrl: string,
): Promise<string> {
  const canvas = await renderLetterCanvas(letter, recipientLetterUrl);
  // Scale down to <= 800px wide JPEG for fast Messenger/Facebook OG preview under ~160KB
  const targetW = 760;
  const targetH = Math.round((canvas.height / canvas.width) * targetW);
  const scaled = document.createElement('canvas');
  scaled.width = targetW;
  scaled.height = targetH;
  const sctx = scaled.getContext('2d')!;
  sctx.drawImage(canvas, 0, 0, targetW, targetH);
  return scaled.toDataURL('image/jpeg', 0.84);
}
