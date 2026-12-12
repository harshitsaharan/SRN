import { hdCoverUrl } from '../services/artwork';
import { Track } from '../types/music';

export type LyricCardTheme = 'vibrant' | 'obsidian' | 'sunset' | 'minimal';

interface ThemePalette {
  bgTop: string;
  bgBottom: string;
  glow: string;
  text: string;
  muted: string;
  pillBg: string;
  pillBorder: string;
  accent: string;
}

const THEMES: Record<LyricCardTheme, ThemePalette> = {
  vibrant: {
    bgTop: '#2b0f2c',
    bgBottom: '#0a0910',
    glow: 'rgba(250, 45, 72, 0.42)',
    text: '#ffffff',
    muted: 'rgba(255, 255, 255, 0.72)',
    pillBg: 'rgba(255, 255, 255, 0.12)',
    pillBorder: 'rgba(255, 255, 255, 0.2)',
    accent: '#ff375f',
  },
  obsidian: {
    bgTop: '#18181f',
    bgBottom: '#050507',
    glow: 'rgba(123, 140, 255, 0.34)',
    text: '#ffffff',
    muted: 'rgba(255, 255, 255, 0.68)',
    pillBg: 'rgba(255, 255, 255, 0.08)',
    pillBorder: 'rgba(255, 255, 255, 0.16)',
    accent: '#7b8cff',
  },
  sunset: {
    bgTop: '#4c1d24',
    bgBottom: '#160d14',
    glow: 'rgba(245, 158, 11, 0.38)',
    text: '#fff9f2',
    muted: 'rgba(255, 240, 224, 0.72)',
    pillBg: 'rgba(255, 255, 255, 0.12)',
    pillBorder: 'rgba(255, 255, 255, 0.2)',
    accent: '#f59e0b',
  },
  minimal: {
    bgTop: '#f4f4f6',
    bgBottom: '#e4e4ea',
    glow: 'rgba(236, 72, 153, 0.16)',
    text: '#111116',
    muted: 'rgba(17, 17, 22, 0.64)',
    pillBg: 'rgba(17, 17, 22, 0.06)',
    pillBorder: 'rgba(17, 17, 22, 0.12)',
    accent: '#e11d48',
  },
};

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.arcTo(x + w, y, x + w, y + h, radius);
  ctx.arcTo(x + w, y + h, x, y + h, radius);
  ctx.arcTo(x, y + h, x, y, radius);
  ctx.arcTo(x, y, x + w, y, radius);
  ctx.closePath();
}

function wrapTextLines(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number
): string[] {
  const words = text.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return [];
  const out: string[] = [];
  let line = '';
  for (const word of words) {
    const candidate = line ? `${line} ${word}` : word;
    if (ctx.measureText(candidate).width <= maxWidth) {
      line = candidate;
    } else {
      if (line) out.push(line);
      line = word;
    }
  }
  if (line) out.push(line);
  return out;
}

async function loadSafeCoverImage(coverUrl: string): Promise<HTMLImageElement | null> {
  if (!coverUrl) return null;
  // Data URL SVG can taint older browsers or fail decode; handle blob fetch with CORS safely
  try {
    let srcUrl = coverUrl;
    let revokeAfter = false;
    if (coverUrl.startsWith('http')) {
      const resp = await fetch(coverUrl, { mode: 'cors' });
      if (!resp.ok) return null;
      const blob = await resp.blob();
      srcUrl = URL.createObjectURL(blob);
      revokeAfter = true;
    }
    const img = await new Promise<HTMLImageElement | null>((resolve) => {
      const el = new Image();
      el.crossOrigin = 'anonymous';
      el.onload = () => resolve(el);
      el.onerror = () => resolve(null);
      el.src = srcUrl;
    });
    if (revokeAfter) {
      URL.revokeObjectURL(srcUrl);
    }
    return img;
  } catch {
    return null;
  }
}

export async function generateLyricCardImage(options: {
  track: Track;
  lines: string[];
  theme: LyricCardTheme;
}): Promise<{ dataUrl: string; blob: Blob | null; filename: string }> {
  const { track, lines, theme } = options;
  const palette = THEMES[theme];
  const W = 1080;
  const H = 1350;

  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Canvas 2D context unavailable');
  }

  // Gradient Background
  const bg = ctx.createLinearGradient(0, 0, W * 0.4, H);
  bg.addColorStop(0, palette.bgTop);
  bg.addColorStop(1, palette.bgBottom);
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, W, H);

  // Ambient Radial Glow
  const glowGrad = ctx.createRadialGradient(W * 0.25, H * 0.22, 40, W * 0.25, H * 0.22, 680);
  glowGrad.addColorStop(0, palette.glow);
  glowGrad.addColorStop(1, 'transparent');
  ctx.fillStyle = glowGrad;
  ctx.fillRect(0, 0, W, H);

  // Subtle Inner Glass Frame
  ctx.save();
  drawRoundedRect(ctx, 56, 56, W - 112, H - 112, 56);
  ctx.fillStyle = theme === 'minimal' ? 'rgba(255,255,255,0.55)' : 'rgba(255,255,255,0.04)';
  ctx.fill();
  ctx.lineWidth = 2;
  ctx.strokeStyle = palette.pillBorder;
  ctx.stroke();
  ctx.restore();

  // Header: Cover Art + Title + Artist
  const coverSize = 232;
  const coverX = 112;
  const coverY = 120;
  // Ask for the big version of the cover; if it does not exist, use the normal one.
  const hdUrl = hdCoverUrl(track.coverUrl);
  const coverImg =
    (await loadSafeCoverImage(hdUrl)) ?? (hdUrl !== track.coverUrl ? await loadSafeCoverImage(track.coverUrl) : null);

  ctx.save();
  drawRoundedRect(ctx, coverX, coverY, coverSize, coverSize, 28);
  ctx.clip();
  if (coverImg) {
    // Centre-crop to a square so wide YouTube frames are not squashed.
    const side = Math.min(coverImg.naturalWidth || coverImg.width, coverImg.naturalHeight || coverImg.height);
    const sx = ((coverImg.naturalWidth || coverImg.width) - side) / 2;
    const sy = ((coverImg.naturalHeight || coverImg.height) - side) / 2;
    ctx.drawImage(coverImg, sx, sy, side, side, coverX, coverY, coverSize, coverSize);
  } else {
    const artGrad = ctx.createLinearGradient(coverX, coverY, coverX + coverSize, coverY + coverSize);
    artGrad.addColorStop(0, palette.accent);
    artGrad.addColorStop(1, palette.bgTop);
    ctx.fillStyle = artGrad;
    ctx.fillRect(coverX, coverY, coverSize, coverSize);
    ctx.fillStyle = '#ffffff';
    ctx.font = '800 56px Inter, system-ui, -apple-system, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(track.title.slice(0, 1).toUpperCase() || '♪', coverX + coverSize / 2, coverY + coverSize / 2);
  }
  ctx.restore();

  // Track Metadata beside artwork
  const metaX = coverX + coverSize + 36;
  const metaMaxW = W - metaX - 112;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';

  ctx.fillStyle = palette.text;
  ctx.font = '900 40px Inter, system-ui, -apple-system, sans-serif';
  let titleText = track.title;
  while (titleText.length > 3 && ctx.measureText(titleText).width > metaMaxW) {
    titleText = titleText.slice(0, -2) + '…';
  }
  ctx.fillText(titleText, metaX, coverY + Math.round(coverSize * 0.4));

  ctx.fillStyle = palette.muted;
  ctx.font = '600 30px Inter, system-ui, -apple-system, sans-serif';
  let artistText = track.artist;
  while (artistText.length > 3 && ctx.measureText(artistText).width > metaMaxW) {
    artistText = artistText.slice(0, -2) + '…';
  }
  ctx.fillText(artistText, metaX, coverY + Math.round(coverSize * 0.7));

  // Decorative Accent Divider
  ctx.fillStyle = palette.accent;
  drawRoundedRect(ctx, 112, coverY + coverSize + 48, 72, 8, 4);
  ctx.fill();

  // Lyric Quote Body
  const cleanQuotes = lines.map((l) => l.trim()).filter(Boolean).slice(0, 4);
  const quoteSource =
    cleanQuotes.length > 0
      ? cleanQuotes
      : [`Listening to ${track.title} by ${track.artist}`];

  const quoteMaxW = W - 224;
  const fontSize = quoteSource.join(' ').length > 140 ? 48 : 56;
  const lineHeight = Math.round(fontSize * 1.36);
  ctx.font = `800 ${fontSize}px Inter, system-ui, -apple-system, sans-serif`;
  ctx.fillStyle = palette.text;

  const renderedLines: string[] = [];
  for (const rawLine of quoteSource) {
    const wrapped = wrapTextLines(ctx, rawLine, quoteMaxW);
    renderedLines.push(...wrapped);
  }
  const cappedLines = renderedLines.slice(0, 9);
  const blockHeight = cappedLines.length * lineHeight;
  const contentTop = coverY + coverSize + 96;
  const contentBottom = H - 220;
  let y = Math.max(contentTop + fontSize, Math.round((contentTop + contentBottom - blockHeight) / 2) + fontSize);

  for (const line of cappedLines) {
    ctx.fillText(line, 112, y);
    y += lineHeight;
  }

  // Footer Brand Badge
  const footerY = H - 150;
  ctx.save();
  drawRoundedRect(ctx, 112, footerY, 210, 56, 28);
  ctx.fillStyle = palette.pillBg;
  ctx.fill();
  ctx.lineWidth = 1.5;
  ctx.strokeStyle = palette.pillBorder;
  ctx.stroke();

  ctx.fillStyle = palette.accent;
  ctx.beginPath();
  ctx.arc(146, footerY + 28, 10, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = palette.text;
  ctx.font = '800 24px Inter, system-ui, -apple-system, sans-serif';
  ctx.textBaseline = 'middle';
  ctx.fillText('SRN MUSIC', 172, footerY + 29);
  ctx.restore();

  if (track.album && track.album !== 'SRN Studio') {
    ctx.fillStyle = palette.muted;
    ctx.font = '600 22px Inter, system-ui, -apple-system, sans-serif';
    ctx.textAlign = 'right';
    ctx.textBaseline = 'middle';
    let albumLabel = track.album;
    while (albumLabel.length > 4 && ctx.measureText(albumLabel).width > 520) {
      albumLabel = albumLabel.slice(0, -2) + '…';
    }
    ctx.fillText(albumLabel, W - 112, footerY + 29);
  }

  const dataUrl = canvas.toDataURL('image/png');
  const blob = await new Promise<Blob | null>((resolve) =>
    canvas.toBlob((b) => resolve(b), 'image/png')
  );
  const safeSlug = `${track.title}-${track.artist}`
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 48);

  return {
    dataUrl,
    blob,
    filename: `srn-lyric-${safeSlug || 'card'}.png`,
  };
}
