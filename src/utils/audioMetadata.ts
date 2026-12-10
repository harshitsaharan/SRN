export interface ParsedAudioMetadata {
  title: string;
  artist: string;
  album: string;
  genre: string;
  coverUrl?: string;
  duration: number;
  bitrateKbps: number;
  sampleRate: number;
  channels: number;
  format: string;
}

function readSyncSafeInt(bytes: Uint8Array, offset: number): number {
  return (
    ((bytes[offset] & 0x7f) << 21) |
    ((bytes[offset + 1] & 0x7f) << 14) |
    ((bytes[offset + 2] & 0x7f) << 7) |
    (bytes[offset + 3] & 0x7f)
  );
}

function readUint32BE(bytes: Uint8Array, offset: number): number {
  return (
    ((bytes[offset] << 24) |
      (bytes[offset + 1] << 16) |
      (bytes[offset + 2] << 8) |
      bytes[offset + 3]) >>>
    0
  );
}

function readUint32LE(bytes: Uint8Array, offset: number): number {
  return (
    (bytes[offset] |
      (bytes[offset + 1] << 8) |
      (bytes[offset + 2] << 16) |
      (bytes[offset + 3] << 24)) >>>
    0
  );
}

function decodeId3Text(bytes: Uint8Array): string {
  if (bytes.length === 0) return '';
  const encoding = bytes[0];
  const payload = bytes.slice(1);
  try {
    if (encoding === 0) {
      return new TextDecoder('iso-8859-1').decode(payload).replace(/\0+$/, '').trim();
    }
    if (encoding === 1 || encoding === 2) {
      return new TextDecoder(encoding === 1 ? 'utf-16' : 'utf-16be')
        .decode(payload)
        .replace(/\0+$/, '')
        .trim();
    }
    return new TextDecoder('utf-8').decode(payload).replace(/\0+$/, '').trim();
  } catch {
    return new TextDecoder('utf-8', { fatal: false }).decode(payload).replace(/\0+$/, '').trim();
  }
}

function bytesToDataUrl(mime: string, data: Uint8Array): string {
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < data.length; i += chunk) {
    binary += String.fromCharCode(...data.subarray(i, i + chunk));
  }
  return `data:${mime || 'image/jpeg'};base64,${btoa(binary)}`;
}

function parseId3v2(bytes: Uint8Array): Partial<ParsedAudioMetadata> {
  const result: Partial<ParsedAudioMetadata> = {};
  if (bytes.length < 10 || bytes[0] !== 0x49 || bytes[1] !== 0x44 || bytes[2] !== 0x33) {
    return result;
  }

  const version = bytes[3];
  const tagSize = readSyncSafeInt(bytes, 6);
  const end = Math.min(bytes.length, 10 + tagSize);
  let pos = 10;

  // Extended header skip (ID3v2.3/v2.4)
  if ((bytes[5] & 0x40) !== 0 && pos + 4 <= end) {
    const extSize = version === 4 ? readSyncSafeInt(bytes, pos) : readUint32BE(bytes, pos);
    pos += extSize + (version === 3 ? 4 : 0);
  }

  while (pos + (version === 2 ? 6 : 10) <= end) {
    if (bytes[pos] === 0) break;

    let frameId = '';
    let frameSize = 0;
    let headerLen = 10;

    if (version === 2) {
      frameId = String.fromCharCode(bytes[pos], bytes[pos + 1], bytes[pos + 2]);
      frameSize = (bytes[pos + 3] << 16) | (bytes[pos + 4] << 8) | bytes[pos + 5];
      headerLen = 6;
    } else {
      frameId = String.fromCharCode(bytes[pos], bytes[pos + 1], bytes[pos + 2], bytes[pos + 3]);
      frameSize = version === 4 ? readSyncSafeInt(bytes, pos + 4) : readUint32BE(bytes, pos + 4);
      headerLen = 10;
    }

    if (frameSize <= 0 || pos + headerLen + frameSize > end) break;
    const frameData = bytes.subarray(pos + headerLen, pos + headerLen + frameSize);

    if (frameId === 'TIT2' || frameId === 'TT2') {
      result.title = decodeId3Text(frameData) || result.title;
    } else if (frameId === 'TPE1' || frameId === 'TP1') {
      result.artist = decodeId3Text(frameData) || result.artist;
    } else if (frameId === 'TALB' || frameId === 'TAL') {
      result.album = decodeId3Text(frameData) || result.album;
    } else if (frameId === 'TCON' || frameId === 'TCO') {
      result.genre = decodeId3Text(frameData).replace(/^\(\d+\)/, '').trim() || result.genre;
    } else if ((frameId === 'APIC' || frameId === 'PIC') && !result.coverUrl) {
      if (frameId === 'APIC' && frameData.length > 4) {
        const encoding = frameData[0];
        let idx = 1;
        let mime = '';
        while (idx < frameData.length && frameData[idx] !== 0) {
          mime += String.fromCharCode(frameData[idx++]);
        }
        idx++; // skip null
        idx++; // skip picture type
        // skip description
        if (encoding === 1 || encoding === 2) {
          while (idx + 1 < frameData.length && !(frameData[idx] === 0 && frameData[idx + 1] === 0)) {
            idx += 2;
          }
          idx += 2;
        } else {
          while (idx < frameData.length && frameData[idx] !== 0) {
            idx++;
          }
          idx++;
        }
        if (idx < frameData.length) {
          const imgBytes = frameData.subarray(idx);
          if (imgBytes.length > 16) {
            result.coverUrl = bytesToDataUrl(mime.includes('/') ? mime : 'image/jpeg', imgBytes);
          }
        }
      }
    }

    pos += headerLen + frameSize;
  }

  return result;
}

function parseFlac(bytes: Uint8Array): Partial<ParsedAudioMetadata> {
  const result: Partial<ParsedAudioMetadata> = { format: 'FLAC Lossless' };
  if (
    bytes.length < 8 ||
    bytes[0] !== 0x66 ||
    bytes[1] !== 0x4c ||
    bytes[2] !== 0x61 ||
    bytes[3] !== 0x43
  ) {
    return result;
  }

  let pos = 4;
  while (pos + 4 <= bytes.length) {
    const header = bytes[pos];
    const isLast = (header & 0x80) !== 0;
    const blockType = header & 0x7f;
    const length = (bytes[pos + 1] << 16) | (bytes[pos + 2] << 8) | bytes[pos + 3];
    pos += 4;
    if (pos + length > bytes.length) break;

    const block = bytes.subarray(pos, pos + length);
    if (blockType === 0 && block.length >= 18) {
      // STREAMINFO
      const sr = (block[10] << 12) | (block[11] << 4) | (block[12] >> 4);
      const ch = ((block[12] >> 1) & 0x07) + 1;
      if (sr > 0) result.sampleRate = sr;
      if (ch > 0) result.channels = ch;
    } else if (blockType === 4 && block.length >= 8) {
      // VORBIS_COMMENT
      let p = 0;
      const vendorLen = readUint32LE(block, p);
      p += 4 + vendorLen;
      if (p + 4 <= block.length) {
        const count = readUint32LE(block, p);
        p += 4;
        for (let i = 0; i < count && p + 4 <= block.length; i++) {
          const len = readUint32LE(block, p);
          p += 4;
          if (p + len > block.length) break;
          const comment = new TextDecoder('utf-8').decode(block.subarray(p, p + len));
          p += len;
          const eqIdx = comment.indexOf('=');
          if (eqIdx > 0) {
            const key = comment.slice(0, eqIdx).toUpperCase();
            const val = comment.slice(eqIdx + 1).trim();
            if (key === 'TITLE') result.title = val;
            else if (key === 'ARTIST') result.artist = val;
            else if (key === 'ALBUM') result.album = val;
            else if (key === 'GENRE') result.genre = val;
          }
        }
      }
    } else if (blockType === 6 && block.length > 32 && !result.coverUrl) {
      // PICTURE
      let p = 4;
      const mimeLen = readUint32BE(block, p);
      p += 4;
      const mime = new TextDecoder('ascii').decode(block.subarray(p, p + mimeLen));
      p += mimeLen;
      const descLen = readUint32BE(block, p);
      p += 4 + descLen + 16; // skip width, height, depth, colors
      if (p + 4 <= block.length) {
        const picLen = readUint32BE(block, p);
        p += 4;
        if (p + picLen <= block.length) {
          result.coverUrl = bytesToDataUrl(mime || 'image/jpeg', block.subarray(p, p + picLen));
        }
      }
    }

    pos += length;
    if (isLast) break;
  }

  return result;
}

function parseMp4Atoms(bytes: Uint8Array): Partial<ParsedAudioMetadata> {
  const result: Partial<ParsedAudioMetadata> = { format: 'AAC / ALAC (M4A)' };
  const textDecoder = new TextDecoder('utf-8');

  const scan = (start: number, end: number) => {
    let pos = start;
    while (pos + 8 <= end) {
      let size = readUint32BE(bytes, pos);
      const type = String.fromCharCode(bytes[pos + 4], bytes[pos + 5], bytes[pos + 6], bytes[pos + 7]);
      if (size === 0) size = end - pos;
      if (size < 8 || pos + size > end) break;

      const bodyStart = pos + 8;
      const bodyEnd = pos + size;

      if (['moov', 'udta', 'ilst', 'trak', 'mdia', 'minf', 'stbl'].includes(type)) {
        scan(bodyStart, bodyEnd);
      } else if (type === 'meta' && bodyStart + 4 < bodyEnd) {
        scan(bodyStart + 4, bodyEnd);
      } else if (type === '\xa9nam' || type === '\xa9ART' || type === '\xa9alb' || type === '\xa9gen' || type === 'covr') {
        // Look inside for 'data' atom
        let dPos = bodyStart;
        while (dPos + 8 <= bodyEnd) {
          const dSize = readUint32BE(bytes, dPos);
          const dType = String.fromCharCode(
            bytes[dPos + 4],
            bytes[dPos + 5],
            bytes[dPos + 6],
            bytes[dPos + 7]
          );
          if (dSize < 16 || dPos + dSize > bodyEnd) break;
          if (dType === 'data') {
            const payload = bytes.subarray(dPos + 16, dPos + dSize);
            if (type === '\xa9nam') result.title = textDecoder.decode(payload).trim();
            else if (type === '\xa9ART') result.artist = textDecoder.decode(payload).trim();
            else if (type === '\xa9alb') result.album = textDecoder.decode(payload).trim();
            else if (type === '\xa9gen') result.genre = textDecoder.decode(payload).trim();
            else if (type === 'covr' && !result.coverUrl && payload.length > 16) {
              const flag = bytes[dPos + 11];
              const mime = flag === 14 ? 'image/png' : 'image/jpeg';
              result.coverUrl = bytesToDataUrl(mime, payload);
            }
          }
          dPos += dSize;
        }
      }
      pos += size;
    }
  };

  scan(0, Math.min(bytes.length, 4 * 1024 * 1024));
  return result;
}

function parseWavHeader(bytes: Uint8Array): Partial<ParsedAudioMetadata> {
  if (
    bytes.length < 44 ||
    String.fromCharCode(...bytes.subarray(0, 4)) !== 'RIFF' ||
    String.fromCharCode(...bytes.subarray(8, 12)) !== 'WAVE'
  ) {
    return {};
  }
  const channels = bytes[22] | (bytes[23] << 8);
  const sampleRate = readUint32LE(bytes, 24);
  const bitsPerSample = bytes[34] | (bytes[35] << 8);
  return {
    channels: channels || 2,
    sampleRate: sampleRate || 44100,
    format: `WAV ${bitsPerSample || 16}-bit PCM`,
  };
}

function probeDurationFromUrl(audioUrl: string): Promise<number> {
  return new Promise((resolve) => {
    const audio = new Audio();
    audio.preload = 'metadata';
    const cleanup = () => {
      audio.onloadedmetadata = null;
      audio.onerror = null;
      audio.src = '';
    };
    audio.onloadedmetadata = () => {
      const dur = Number.isFinite(audio.duration) ? audio.duration : 0;
      cleanup();
      resolve(dur);
    };
    audio.onerror = () => {
      cleanup();
      resolve(0);
    };
    audio.src = audioUrl;
  });
}

export async function parseLocalAudioFile(file: File, audioUrl: string): Promise<ParsedAudioMetadata> {
  const ext = file.name.split('.').pop()?.toLowerCase() || '';
  const cleanBaseName = file.name.replace(/\.[^/.]+$/, '').replace(/[_]+/g, ' ').trim();

  // Attempt smart filename split: "Artist - Title"
  let fallbackTitle = cleanBaseName;
  let fallbackArtist = 'Local Library';
  if (cleanBaseName.includes(' - ')) {
    const [a, ...rest] = cleanBaseName.split(' - ');
    if (a.trim() && rest.join(' - ').trim()) {
      fallbackArtist = a.trim();
      fallbackTitle = rest.join(' - ').trim();
    }
  }

  // Read first 2.5MB for metadata tags & embedded artwork
  const slice = file.slice(0, Math.min(file.size, 2.5 * 1024 * 1024));
  const buffer = await slice.arrayBuffer();
  const bytes = new Uint8Array(buffer);

  let parsed: Partial<ParsedAudioMetadata> = {};
  if (ext === 'mp3' || (bytes[0] === 0x49 && bytes[1] === 0x44 && bytes[2] === 0x33)) {
    parsed = { format: 'MP3 MPEG Audio', ...parseId3v2(bytes) };
  } else if (ext === 'flac' || (bytes[0] === 0x66 && bytes[1] === 0x4c)) {
    parsed = parseFlac(bytes);
  } else if (ext === 'm4a' || ext === 'mp4' || ext === 'aac') {
    parsed = parseMp4Atoms(bytes);
  } else if (ext === 'wav') {
    parsed = parseWavHeader(bytes);
  } else if (ext === 'ogg' || ext === 'opus') {
    parsed = { format: 'OGG Vorbis / Opus' };
  } else {
    parsed = { format: ext.toUpperCase() || 'Audio' };
  }

  const duration = await probeDurationFromUrl(audioUrl);
  const safeDuration = duration > 0 ? duration : Math.max(1, file.size / 24000);
  const bitrateKbps = Math.round((file.size * 8) / safeDuration / 1000);

  return {
    title: parsed.title || fallbackTitle,
    artist: parsed.artist || fallbackArtist,
    album: parsed.album || 'Imported Collection',
    genre: parsed.genre || 'Local Audio',
    coverUrl: parsed.coverUrl,
    duration: safeDuration,
    bitrateKbps,
    sampleRate: parsed.sampleRate || 44100,
    channels: parsed.channels || 2,
    format: parsed.format || ext.toUpperCase(),
  };
}
