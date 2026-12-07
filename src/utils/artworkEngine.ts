import type { InkPalette, ThemeMode } from '../types/music';

function hashString(str: string): number {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

export interface ProceduralArtTheme {
  bgStart: string;
  bgEnd: string;
  orbA: string;
  orbB: string;
  accent: string;
  label: string;
  motif: 'rings' | 'waves' | 'prism' | 'eclipse';
}

export function generateProceduralCover(
  title: string,
  artist: string,
  customTheme?: Partial<ProceduralArtTheme>
): string {
  const size = 400;
  const scale = size / 600;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) return '';
  ctx.save();
  ctx.scale(scale, scale);
  const vSize = 600;

  const seed = hashString(`${title}::${artist}`);
  const hue1 = seed % 360;
  const hue2 = (hue1 + 52 + (seed % 70)) % 360;
  const hue3 = (hue1 + 175) % 360;

  const motifs: ProceduralArtTheme['motif'][] = ['rings', 'waves', 'prism', 'eclipse'];
  const motif = customTheme?.motif ?? motifs[seed % motifs.length];

  const bgStart = customTheme?.bgStart ?? `hsl(${hue1}, 58%, 12%)`;
  const bgEnd = customTheme?.bgEnd ?? `hsl(${hue2}, 66%, 22%)`;
  const orbA = customTheme?.orbA ?? `hsla(${hue1}, 88%, 58%, 0.72)`;
  const orbB = customTheme?.orbB ?? `hsla(${hue2}, 90%, 64%, 0.65)`;
  const accent = customTheme?.accent ?? `hsl(${hue3}, 92%, 72%)`;

  // Rich base diagonal gradient
  const grad = ctx.createLinearGradient(0, 0, vSize, vSize);
  grad.addColorStop(0, bgStart);
  grad.addColorStop(1, bgEnd);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, vSize, vSize);

  // Soft ambient glowing orbs
  const drawGlow = (x: number, y: number, r: number, color: string) => {
    const g = ctx.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, color);
    g.addColorStop(1, 'transparent');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  };

  drawGlow(vSize * 0.28, vSize * 0.3, vSize * 0.65, orbA);
  drawGlow(vSize * 0.78, vSize * 0.72, vSize * 0.62, orbB);

  // Geometric audiophile motif
  ctx.save();
  if (motif === 'rings') {
    ctx.strokeStyle = accent;
    for (let i = 1; i <= 7; i++) {
      ctx.globalAlpha = 0.14 + (7 - i) * 0.08;
      ctx.lineWidth = i === 3 ? 3 : 1.5;
      ctx.beginPath();
      ctx.arc(vSize / 2, vSize * 0.45, 38 * i, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.globalAlpha = 0.92;
    ctx.fillStyle = accent;
    ctx.beginPath();
    ctx.arc(vSize / 2, vSize * 0.45, 22, 0, Math.PI * 2);
    ctx.fill();
  } else if (motif === 'waves') {
    for (let layer = 0; layer < 8; layer++) {
      ctx.beginPath();
      ctx.strokeStyle = layer % 2 === 0 ? accent : '#ffffff';
      ctx.globalAlpha = 0.16 + layer * 0.07;
      ctx.lineWidth = 2.2;
      const baseY = vSize * 0.25 + layer * 34;
      for (let x = 0; x <= vSize; x += 8) {
        const y =
          baseY +
          Math.sin((x / vSize) * Math.PI * 3 + layer * 0.7) * 28 +
          Math.cos((x / vSize) * Math.PI * 6 - layer) * 10;
        if (x === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.stroke();
    }
  } else if (motif === 'prism') {
    ctx.translate(vSize / 2, vSize * 0.44);
    for (let i = 0; i < 6; i++) {
      ctx.rotate(Math.PI / 6);
      ctx.globalAlpha = 0.22 + i * 0.08;
      ctx.strokeStyle = i % 2 === 0 ? accent : '#ffffff';
      ctx.lineWidth = 2.5;
      const r = 135 - i * 14;
      ctx.beginPath();
      ctx.moveTo(0, -r);
      ctx.lineTo(r * 0.866, r * 0.5);
      ctx.lineTo(-r * 0.866, r * 0.5);
      ctx.closePath();
      ctx.stroke();
    }
  } else {
    ctx.globalAlpha = 0.95;
    const ringGrad = ctx.createRadialGradient(vSize / 2, vSize * 0.43, 85, vSize / 2, vSize * 0.43, 180);
    ringGrad.addColorStop(0, 'rgba(0,0,0,0)');
    ringGrad.addColorStop(0.55, accent);
    ringGrad.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = ringGrad;
    ctx.beginPath();
    ctx.arc(vSize / 2, vSize * 0.43, 180, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = bgStart;
    ctx.beginPath();
    ctx.arc(vSize / 2, vSize * 0.43, 98, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();

  // Subtle film grain overlay
  ctx.fillStyle = 'rgba(255,255,255,0.03)';
  for (let i = 0; i < 500; i++) {
    const gx = (((seed * (i + 1) * 73) % 997) / 997) * vSize;
    const gy = (((seed * (i + 1) * 137) % 991) / 991) * vSize;
    ctx.fillRect(gx, gy, 1.5, 1.5);
  }

  // Bottom vignette & subtle typography
  const vig = ctx.createLinearGradient(0, vSize * 0.62, 0, vSize);
  vig.addColorStop(0, 'rgba(0,0,0,0)');
  vig.addColorStop(1, 'rgba(0,0,0,0.68)');
  ctx.fillStyle = vig;
  ctx.fillRect(0, vSize * 0.62, vSize, vSize * 0.38);

  ctx.fillStyle = 'rgba(255,255,255,0.94)';
  ctx.font = '700 32px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
  ctx.fillText(title.slice(0, 26), 36, vSize - 68);

  ctx.fillStyle = 'rgba(255,255,255,0.68)';
  ctx.font = '500 20px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
  ctx.fillText(artist.slice(0, 34), 36, vSize - 34);

  if (customTheme?.label) {
    ctx.fillStyle = 'rgba(255,255,255,0.14)';
    ctx.beginPath();
    if (typeof ctx.roundRect === 'function') {
      ctx.roundRect(36, 32, 138, 28, 14);
    } else {
      ctx.rect(36, 32, 138, 28);
    }
    ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,0.9)';
    ctx.font = '600 12px ui-monospace, SFMono-Regular, monospace';
    ctx.fillText(customTheme.label, 50, 50);
  }
  ctx.restore();

  return canvas.toDataURL('image/png');
}

// --- WCAG 2.1 Relative Luminance & Automatic Ink Color Engine ---

function srgbToLinear(c: number): number {
  const s = c / 255;
  return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
}

export function relativeLuminance(r: number, g: number, b: number): number {
  return 0.2126 * srgbToLinear(r) + 0.7152 * srgbToLinear(g) + 0.0722 * srgbToLinear(b);
}

export function contrastRatio(l1: number, l2: number): number {
  const lighter = Math.max(l1, l2);
  const darker = Math.min(l1, l2);
  return (lighter + 0.05) / (darker + 0.05);
}

function rgbToHsl(r: number, g: number, b: number): [number, number, number] {
  r /= 255;
  g /= 255;
  b /= 255;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  let h = 0;
  let s = 0;
  const l = (max + min) / 2;
  if (max !== min) {
    const d = max - min;
    s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
    switch (max) {
      case r:
        h = (g - b) / d + (g < b ? 6 : 0);
        break;
      case g:
        h = (b - r) / d + 2;
        break;
      case b:
        h = (r - g) / d + 4;
        break;
    }
    h /= 6;
  }
  return [h * 360, s, l];
}

function hslToRgb(h: number, s: number, l: number): [number, number, number] {
  h = ((h % 360) + 360) % 360 / 360;
  if (s === 0) {
    const v = Math.round(l * 255);
    return [v, v, v];
  }
  const hue2rgb = (p: number, q: number, t: number) => {
    if (t < 0) t += 1;
    if (t > 1) t -= 1;
    if (t < 1 / 6) return p + (q - p) * 6 * t;
    if (t < 1 / 2) return q;
    if (t < 2 / 3) return p + (q - p) * (2 / 3 - t) * 6;
    return p;
  };
  const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
  const p = 2 * l - q;
  return [
    Math.round(hue2rgb(p, q, h + 1 / 3) * 255),
    Math.round(hue2rgb(p, q, h) * 255),
    Math.round(hue2rgb(p, q, h - 1 / 3) * 255),
  ];
}

function rgbToHex(r: number, g: number, b: number): string {
  return (
    '#' +
    [r, g, b]
      .map((x) => Math.max(0, Math.min(255, Math.round(x))).toString(16).padStart(2, '0'))
      .join('')
  );
}

/**
 * Adjusts color lightness until it meets a target WCAG contrast ratio against background luminance.
 */
function ensureWcagContrast(
  rgb: [number, number, number],
  bgLum: number,
  targetRatio: number,
  preferLight: boolean
): [number, number, number] {
  let [h, s, l] = rgbToHsl(rgb[0], rgb[1], rgb[2]);
  s = Math.max(0.48, Math.min(0.95, s));
  for (let i = 0; i < 24; i++) {
    const candidate = hslToRgb(h, s, l);
    const lum = relativeLuminance(candidate[0], candidate[1], candidate[2]);
    if (contrastRatio(lum, bgLum) >= targetRatio) {
      return candidate;
    }
    l = preferLight ? Math.min(0.94, l + 0.04) : Math.max(0.18, l - 0.04);
  }
  return hslToRgb(h, s, l);
}

export async function extractInkPaletteFromCover(
  coverUrl: string,
  theme: ThemeMode
): Promise<InkPalette> {
  const fallback: InkPalette = {
    primary: theme === 'light' ? '#d92659' : '#ff4d79',
    secondary: theme === 'light' ? '#5842c3' : '#7b8cff',
    bg: theme === 'light' ? '#eef0f6' : theme === 'oled' ? '#000000' : '#12131a',
    lyrics: theme === 'light' ? '#c81e4f' : '#ff85a3',
    glow: 'rgba(255, 77, 121, 0.35)',
    onPrimary: '#ffffff',
  };

  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.crossOrigin = 'anonymous';
      el.onload = () => resolve(el);
      el.onerror = reject;
      el.src = coverUrl;
    });

    const sampleSize = 64;
    const canvas = document.createElement('canvas');
    canvas.width = sampleSize;
    canvas.height = sampleSize;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) return fallback;

    ctx.drawImage(img, 0, 0, sampleSize, sampleSize);
    const { data } = ctx.getImageData(0, 0, sampleSize, sampleSize);

    // Quantize pixels into 24-degree hue buckets to find dominant & vibrant colors
    const buckets = new Map<
      number,
      { count: number; rSum: number; gSum: number; bSum: number; satSum: number }
    >();

    let avgR = 0;
    let avgG = 0;
    let avgB = 0;
    let pixelCount = 0;

    for (let i = 0; i < data.length; i += 4) {
      const a = data[i + 3];
      if (a < 128) continue;
      const r = data[i];
      const g = data[i + 1];
      const b = data[i + 2];
      avgR += r;
      avgG += g;
      avgB += b;
      pixelCount++;

      const [h, s, l] = rgbToHsl(r, g, b);
      // Skip near-black / near-white neutrals for accent extraction
      if (l < 0.08 || l > 0.94 || s < 0.14) continue;

      const bucketKey = Math.floor(h / 20);
      const existing = buckets.get(bucketKey) ?? {
        count: 0,
        rSum: 0,
        gSum: 0,
        bSum: 0,
        satSum: 0,
      };
      existing.count += 1;
      existing.rSum += r;
      existing.gSum += g;
      existing.bSum += b;
      existing.satSum += s;
      buckets.set(bucketKey, existing);
    }

    if (pixelCount === 0) return fallback;
    avgR /= pixelCount;
    avgG /= pixelCount;
    avgB /= pixelCount;

    const sortedBuckets = Array.from(buckets.values()).sort((a, b) => {
      const scoreA = a.count * (0.4 + a.satSum / a.count);
      const scoreB = b.count * (0.4 + b.satSum / b.count);
      return scoreB - scoreA;
    });

    const primaryRaw: [number, number, number] =
      sortedBuckets.length > 0
        ? [
            sortedBuckets[0].rSum / sortedBuckets[0].count,
            sortedBuckets[0].gSum / sortedBuckets[0].count,
            sortedBuckets[0].bSum / sortedBuckets[0].count,
          ]
        : [avgR, avgG, avgB];

    const secondaryRaw: [number, number, number] =
      sortedBuckets.length > 1
        ? [
            sortedBuckets[1].rSum / sortedBuckets[1].count,
            sortedBuckets[1].gSum / sortedBuckets[1].count,
            sortedBuckets[1].bSum / sortedBuckets[1].count,
          ]
        : [primaryRaw[0] * 0.8 + 40, primaryRaw[1] * 0.8 + 30, primaryRaw[2] * 0.8 + 50];

    const isLight = theme === 'light';
    const bgLum = isLight
      ? relativeLuminance(245, 246, 250)
      : theme === 'oled'
      ? 0
      : relativeLuminance(14, 15, 20);

    const primaryRgb = ensureWcagContrast(primaryRaw, bgLum, 4.5, !isLight);
    const secondaryRgb = ensureWcagContrast(secondaryRaw, bgLum, 3.5, !isLight);
    const lyricsRgb = ensureWcagContrast(primaryRaw, bgLum, 5.8, !isLight);

    // Subtle tinted background derived from dominant pixel
    const [pH, pS] = rgbToHsl(primaryRaw[0], primaryRaw[1], primaryRaw[2]);
    const bgRgb =
      theme === 'oled'
        ? ([0, 0, 0] as [number, number, number])
        : isLight
        ? hslToRgb(pH, Math.min(0.28, pS * 0.4), 0.96)
        : hslToRgb(pH, Math.min(0.32, pS * 0.45), 0.08);

    const primaryLum = relativeLuminance(primaryRgb[0], primaryRgb[1], primaryRgb[2]);
    const onPrimary = contrastRatio(primaryLum, 1) >= contrastRatio(primaryLum, 0) ? '#ffffff' : '#090a0f';

    return {
      primary: rgbToHex(primaryRgb[0], primaryRgb[1], primaryRgb[2]),
      secondary: rgbToHex(secondaryRgb[0], secondaryRgb[1], secondaryRgb[2]),
      bg: rgbToHex(bgRgb[0], bgRgb[1], bgRgb[2]),
      lyrics: rgbToHex(lyricsRgb[0], lyricsRgb[1], lyricsRgb[2]),
      glow: `rgba(${primaryRgb[0]}, ${primaryRgb[1]}, ${primaryRgb[2]}, 0.36)`,
      onPrimary,
    };
  } catch {
    return fallback;
  }
}

export function upgradeArtworkUrl(rawUrl: string): string {
  if (!rawUrl || typeof rawUrl !== 'string') return '';
  const trimmed = rawUrl.trim();
  if (!trimmed) return '';
  if (/(?:default[-_]?artist|artist[-_]?default|placeholder|no[-_]?image)/i.test(trimmed)) {
    return '';
  }
  if (trimmed.startsWith('data:') || trimmed.startsWith('blob:')) {
    return trimmed;
  }

  let upgraded = trimmed
    .replace(/^http:\/\//i, 'https://')
    .replace(/([_-])(?:50x50|150x150)(\.(?:jpg|jpeg|png|webp))/i, '$1500x500$2');

  if (/mzstatic\.com/i.test(upgraded)) {
    upgraded = upgraded.replace(/\/\d+x\d+(?:bb)?\./i, '/1200x1200bb.');
  } else if (/(?:googleusercontent\.com|ggpht\.com)/i.test(upgraded)) {
    upgraded = upgraded
      .replace(/=w\d+-h\d+[^/?#\s]*/i, '=w1200-h1200-l90-rj')
      .replace(/=s\d+[^/?#\s]*/i, '=s1200');
  }

  return upgraded;
}

export function getArtworkFallbackUrls(rawUrl?: string, fallbackTitle = '', fallbackArtist = ''): string[] {
  const urls: string[] = [];
  const pushUnique = (u?: string) => {
    if (u && !urls.includes(u)) urls.push(u);
  };

  const upgraded = rawUrl ? upgradeArtworkUrl(rawUrl) : '';
  const ytMatch = upgraded.match(
    /^https?:\/\/i\.ytimg\.com\/vi(?:_webp)?\/([a-zA-Z0-9_-]{11})\/([a-z0-9]+)\.(jpg|webp)/i
  );

  if (ytMatch) {
    const vid = ytMatch[1];
    pushUnique(`https://i.ytimg.com/vi/${vid}/maxresdefault.jpg`);
    pushUnique(`https://i.ytimg.com/vi/${vid}/hq720.jpg`);
    pushUnique(`https://i.ytimg.com/vi/${vid}/sddefault.jpg`);
    pushUnique(`https://i.ytimg.com/vi/${vid}/hqdefault.jpg`);
  } else if (upgraded) {
    pushUnique(upgraded);
    if (rawUrl && rawUrl.trim() && rawUrl.trim() !== upgraded) {
      pushUnique(rawUrl.trim());
    }
    // Audius nodes occasionally lack 1000x1000 and serve 480x480
    if (/\/1000x1000(?:\.|$)/i.test(upgraded)) {
      pushUnique(upgraded.replace(/\/1000x1000(\.|$)/i, '/480x480$1'));
    }
  }

  if (fallbackTitle || fallbackArtist) {
    pushUnique(generateProceduralCover(fallbackTitle || 'SRN', fallbackArtist || 'Studio'));
  }

  return urls;
}
