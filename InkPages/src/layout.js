const defaultMarginTop = 104;

export function createDefaultSettings(overrides = {}) {
  return {
    width: 1080,
    height: 1440,
    marginTop: defaultMarginTop,
    marginRight: 88,
    marginBottom: 86,
    marginLeft: 88,
    fontSize: 43,
    fontWeight: 400,
    lineHeight: 74,
    paragraphGap: 52,
    articleTitle: '从来没人说过，学AI第一步是Github',
    titleFontSize: 66,
    titleLetterSpacing: 4,
    titleLineHeight: 82,
    titleFontWeight: 800,
    titleTop: 102,
    titleUnderlineWidth: 94,
    titleUnderlineHeight: 5,
    titleUnderlineGap: 34,
    titleAuthorGap: 46,
    authorScale: 100,
    avatarSize: 124,
    authorNameFontSize: 46,
    authorDateFontSize: 34,
    authorTop: 104,
    authorOffsetY: 0,
    headerContentGap: 86,
    headingFontSize: 48,
    headingLineHeight: 66,
    headingGap: 44,
    headingBarWidth: 6,
    footerEnabled: true,
    footerHeight: 178,
    footerLineColor: '#3a332c',
    footerTextColor: '#8a8176',
    imageGap: 52,
    imageBeforeGap: 24,
    imageMinFitHeight: 180,
    imageMinFitWidth: 320,
    imageFitMode: 'fit',
    imageWidth: null,
    imageBleed: false,
    imageAlign: 'center',
    imageAspect: 'original',
    imageStyle: 'clean',
    imageRadius: 0,
    codeGap: 52,
    codePaddingX: 28,
    codePaddingY: 24,
    codeFontSize: 28,
    codeLineHeight: 42,
    codeFontFamily: 'Consolas, "Cascadia Mono", "Courier New", monospace',
    codeBackgroundColor: '#19150f',
    codeBorderColor: '#3a332c',
    codeTextColor: '#f1ece4',
    quoteColor: '#155b67',
    quoteBarWidth: 5,
    quotePaddingLeft: 28,
    quoteFontWeight: 700,
    latinFontFamily: '',
    fontFamily: 'Georgia, "New York", "Iowan Old Style", "Times New Roman", "XHS Reference Serif", "Noto Serif SC", "Source Han Serif SC", "Songti SC", serif',
    textColor: '#f1ece4',
    backgroundColor: '#0f0d0a',
    pageNumberColor: '#1f5966',
    accentColor: '#1f5966',
    firstPageHeader: false,
    titleHeaderEnabled: null,
    authorHeaderEnabled: null,
    authorHeaderHeight: 184,
    authorName: '霖贝塔',
    authorDate: '05/15',
    ...overrides,
  };
}

function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

export function resolveAuthorHeaderMetrics(rawSettings = {}) {
  const settings = createDefaultSettings(rawSettings);
  const scale = clamp(Number(settings.authorScale) || 100, 70, 130) / 100;

  return {
    avatarSize: Math.round(settings.avatarSize * scale),
    authorNameFontSize: Math.round(settings.authorNameFontSize * scale),
    authorDateFontSize: Math.round(settings.authorDateFontSize * scale),
    headerContentGap: Math.round(settings.headerContentGap * scale),
  };
}

export function resolveAuthorHeaderY(rawSettings = {}, titleBottom = null) {
  const settings = createDefaultSettings(rawSettings);
  const offset = Number(settings.authorOffsetY) || 0;
  const baseY = titleBottom === null ? settings.authorTop : titleBottom + settings.titleAuthorGap;
  return Math.round(baseY + offset);
}

function resolveAuthorHeaderFlowY(settings, titleBottom = null) {
  return resolveAuthorHeaderY(
    {
      ...settings,
      authorOffsetY: 0,
    },
    titleBottom,
  );
}

export function shouldShowTitleHeader(settings) {
  const enabled = settings.titleHeaderEnabled === true || settings.firstPageHeader === true;
  return enabled && settings.titleHeaderEnabled !== false && Boolean(String(settings.articleTitle || '').trim());
}

export function shouldShowAuthorHeader(settings) {
  const enabled = settings.authorHeaderEnabled === true || settings.firstPageHeader === true;
  return enabled && settings.authorHeaderEnabled !== false;
}

export function shouldShowFirstPageHeader(settings) {
  return shouldShowTitleHeader(settings) || shouldShowAuthorHeader(settings);
}

export function splitParagraphs(text) {
  return String(text)
    .replace(/\r\n/g, '\n')
    .split(/\n\s*\n/g)
    .map((paragraph) => paragraph.replace(/\s*\n\s*/g, '').trim())
    .filter(Boolean);
}

function isSectionMarker(text) {
  return /^\d{1,2}$/.test(text.trim());
}

function parseHeadingMarker(text) {
  const match = text.trim().match(/^#{1,2}\s+(.+)$/);
  return match ? match[1].trim() : null;
}

function parseImageMarker(text) {
  const match = text.trim().match(/^\[\[(?:图片|image):([A-Za-z0-9_-]+)\]\]$/);
  return match ? match[1] : null;
}

function isPageBreakLine(line) {
  return /^ {3,}$/.test(line) || line.trim() === '[[换页]]' || line.trim() === '[[pagebreak]]';
}

export function parseArticleBlocks(text) {
  const blocks = [];
  let paragraphLines = [];
  let codeLanguage = null;
  let codeLines = [];
  let blankLineRun = 0;

  const pushParagraph = () => {
    const paragraph = paragraphLines.join('\n').trim();
    paragraphLines = [];
    if (!paragraph) return;

    const imageId = parseImageMarker(paragraph);
    if (imageId) {
      blocks.push({
        type: 'image',
        id: imageId,
      });
      return;
    }

    const lines = paragraph.split('\n');
    const quoteLines = lines.map((line) => line.trimStart().replace(/^>\s?/, ''));
    const isQuote =
      lines.every((line) => /^>\s?/.test(line.trimStart())) && quoteLines.some((line) => line.trim());
    if (isQuote) {
      blocks.push({
        type: 'quote',
        text: quoteLines.join('\n'),
      });
      return;
    }

    const headingText = parseHeadingMarker(paragraph);
    if (headingText) {
      blocks.push({
        type: 'heading',
        text: headingText,
      });
      return;
    }

    blocks.push({
      type: 'text',
      text: paragraph,
    });
  };

  const pushCodeBlock = () => {
    blocks.push({
      type: 'code',
      language: codeLanguage || '',
      code: codeLines.join('\n'),
    });
    codeLanguage = null;
    codeLines = [];
  };

  for (const line of String(text).replace(/\r\n/g, '\n').split('\n')) {
    const trimmed = line.trim();

    if (codeLanguage !== null) {
      if (trimmed === '```') {
        pushCodeBlock();
      } else {
        codeLines.push(line);
      }
      continue;
    }

    if (trimmed.startsWith('```')) {
      pushParagraph();
      blankLineRun = 0;
      codeLanguage = trimmed.slice(3).trim();
      codeLines = [];
      continue;
    }

    if (isPageBreakLine(line)) {
      pushParagraph();
      blankLineRun = 0;
      blocks.push({ type: 'pageBreak' });
      continue;
    }

    const imageId = parseImageMarker(line);
    if (imageId) {
      pushParagraph();
      blankLineRun = 0;
      blocks.push({
        type: 'image',
        id: imageId,
      });
      continue;
    }

    if (!line.trim()) {
      pushParagraph();
      blankLineRun += 1;
      if (blankLineRun > 1) {
        blocks.push({ type: 'spacer' });
      }
      continue;
    }

    blankLineRun = 0;
    paragraphLines.push(line.trim());
  }

  pushParagraph();
  if (codeLanguage !== null) pushCodeBlock();
  return blocks;
}

function canBreakBefore(char) {
  return !/[，。！？；：、,.!?;:）】》」』]/.test(char);
}

function measureCandidate(measureText, text, style) {
  return measureText(text, style);
}

function mergeRuns(runs) {
  const merged = [];
  for (const run of runs) {
    if (!run.text) continue;
    const previous = merged[merged.length - 1];
    if (previous && previous.fontWeight === run.fontWeight) {
      previous.text += run.text;
    } else {
      merged.push({ ...run });
    }
  }
  return merged;
}

export function parseInlineRuns(text, style = {}) {
  const normalWeight = style.fontWeight ?? 400;
  const boldWeight = style.boldWeight ?? 700;
  const runs = [];
  let bold = false;
  let buffer = '';

  const flush = () => {
    if (!buffer) return;
    runs.push({
      text: buffer,
      fontSize: style.fontSize,
      fontFamily: style.fontFamily,
      fontWeight: bold ? boldWeight : normalWeight,
      type: style.type,
    });
    buffer = '';
  };

  for (let index = 0; index < text.length; index += 1) {
    if (text[index] === '*' && text[index + 1] === '*') {
      flush();
      bold = !bold;
      index += 1;
      continue;
    }
    buffer += text[index];
  }

  flush();
  return mergeRuns(runs);
}

function measureRuns(measureText, runs) {
  return runs.reduce((width, run) => width + measureText(run.text, run), 0);
}

function runsToItems(runs) {
  return runs.flatMap((run) =>
    Array.from(run.text).map((char) => ({
      char,
      fontSize: run.fontSize,
      fontFamily: run.fontFamily,
      fontWeight: run.fontWeight,
      type: run.type,
    })),
  );
}

function itemsToLine(items) {
  const runs = mergeRuns(
    items.map((item) => ({
      text: item.char,
      fontSize: item.fontSize,
      fontFamily: item.fontFamily,
      fontWeight: item.fontWeight,
      type: item.type,
    })),
  );

  return {
    text: runs.map((run) => run.text).join(''),
    runs,
  };
}

function isLatinWordChar(char) {
  return /[A-Za-z0-9]/.test(char);
}

function isWordJoiner(char) {
  return /['’\-_./]/.test(char);
}

function isSpaceChar(char) {
  return char === ' ' || char === '\t';
}

function tokenizeItems(items) {
  const tokens = [];
  let index = 0;

  while (index < items.length) {
    const ch = items[index].char;

    if (isSpaceChar(ch)) {
      const group = [items[index]];
      index += 1;
      while (index < items.length && isSpaceChar(items[index].char)) {
        group.push(items[index]);
        index += 1;
      }
      tokens.push({ kind: 'space', items: group });
      continue;
    }

    if (isLatinWordChar(ch)) {
      const group = [items[index]];
      index += 1;
      while (index < items.length) {
        const next = items[index].char;
        if (isLatinWordChar(next)) {
          group.push(items[index]);
          index += 1;
          continue;
        }
        if (
          isWordJoiner(next) &&
          index + 1 < items.length &&
          isLatinWordChar(items[index + 1].char)
        ) {
          group.push(items[index]);
          index += 1;
          continue;
        }
        break;
      }
      tokens.push({ kind: 'word', items: group });
      continue;
    }

    tokens.push({ kind: 'char', items: [items[index]] });
    index += 1;
  }

  return tokens;
}

function trimTrailingSpaces(tokens) {
  const trimmed = [...tokens];
  while (trimmed.length > 1 && trimmed[trimmed.length - 1].kind === 'space') {
    trimmed.pop();
  }
  return trimmed;
}

function flattenTokens(tokens) {
  return tokens.flatMap((token) => token.items);
}

export function wrapParagraph(paragraph, settings, measureText, style = {}) {
  const maxWidth = style.maxWidth ?? settings.width - settings.marginLeft - settings.marginRight;
  const items = Array.from(String(paragraph)).map((char) => ({
    char,
    fontSize: style.fontSize,
    fontFamily: style.fontFamily,
    fontWeight: style.fontWeight,
    type: style.type,
  }));
  const tokens = tokenizeItems(items);
  const lines = [];
  let current = [];

  const textOf = (tokenList) => flattenTokens(tokenList).map((item) => item.char).join('');
  const flushCurrent = () => {
    const cleaned = trimTrailingSpaces(current);
    if (cleaned.length) lines.push(textOf(cleaned));
    current = [];
  };

  for (const token of tokens) {
    if (!current.length && token.kind === 'space' && lines.length > 0) {
      continue;
    }

    const candidate = [...current, token];
    const candidateText = textOf(candidate);
    if (measureCandidate(measureText, candidateText, style) <= maxWidth) {
      current = candidate;
      continue;
    }

    if (token.kind === 'space') {
      flushCurrent();
      continue;
    }

    if (
      token.kind === 'char' &&
      !canBreakBefore(token.items[0].char) &&
      current.length > 1
    ) {
      const carried = current.pop();
      flushCurrent();
      current = carried.kind === 'space' ? [token] : [carried, token];
      continue;
    }

    if (current.length) {
      flushCurrent();
    }

    // If a single word/token still exceeds maxWidth, fall back to char-level wrapping.
    const tokenText = textOf([token]);
    if (measureCandidate(measureText, tokenText, style) <= maxWidth) {
      current = [token];
    } else {
      let chunk = '';
      for (const item of token.items) {
        const nextChunk = chunk + item.char;
        if (!chunk || measureCandidate(measureText, nextChunk, style) <= maxWidth) {
          chunk = nextChunk;
        } else {
          lines.push(chunk);
          chunk = item.char;
        }
      }
      if (chunk) {
        current = [{ kind: 'word', items: Array.from(chunk).map((char) => ({ ...token.items[0], char })) }];
      }
    }
  }

  flushCurrent();
  return lines;
}

export function wrapRichParagraph(paragraph, settings, measureText, style = {}) {
  const maxWidth = style.maxWidth ?? settings.width - settings.marginLeft - settings.marginRight;
  const items = runsToItems(parseInlineRuns(paragraph, style));
  const tokens = tokenizeItems(items);
  const lines = [];
  let current = [];

  const measureTokenList = (tokenList) => measureRuns(measureText, itemsToLine(flattenTokens(tokenList)).runs);
  const flushCurrent = () => {
    const cleaned = trimTrailingSpaces(current);
    if (cleaned.length) lines.push(itemsToLine(flattenTokens(cleaned)));
    current = [];
  };

  for (const token of tokens) {
    if (!current.length && token.kind === 'space' && lines.length > 0) {
      continue;
    }

    const candidate = [...current, token];
    if (measureTokenList(candidate) <= maxWidth) {
      current = candidate;
      continue;
    }

    if (token.kind === 'space') {
      flushCurrent();
      continue;
    }

    if (
      token.kind === 'char' &&
      !canBreakBefore(token.items[0].char) &&
      current.length > 1
    ) {
      const carried = current.pop();
      flushCurrent();
      current = carried.kind === 'space' ? [token] : [carried, token];
      continue;
    }

    if (current.length) {
      flushCurrent();
    }

    if (measureTokenList([token]) <= maxWidth) {
      current = [token];
    } else {
      let chunk = [];
      for (const item of token.items) {
        const nextChunk = [...chunk, item];
        if (!chunk.length || measureRuns(measureText, itemsToLine(nextChunk).runs) <= maxWidth) {
          chunk = nextChunk;
        } else {
          lines.push(itemsToLine(chunk));
          chunk = [item];
        }
      }
      if (chunk.length) {
        current = [{ kind: 'word', items: chunk }];
      }
    }
  }

  flushCurrent();
  return lines;
}

function wrapCodeLine(line, settings, measureText, style) {
  const maxWidth = settings.width - settings.marginLeft - settings.marginRight - settings.codePaddingX * 2;
  const chars = Array.from(line);
  const lines = [];
  let current = '';

  for (const char of chars) {
    const candidate = current + char;
    if (!current || measureCandidate(measureText, candidate, style) <= maxWidth) {
      current = candidate;
      continue;
    }

    lines.push(current);
    current = char;
  }

  lines.push(current);
  return lines;
}

function createPage(index, settings) {
  return {
    index,
    width: settings.width,
    height: settings.height,
    backgroundColor: settings.backgroundColor,
    hasAuthorHeader: index === 0 && shouldShowFirstPageHeader(settings),
    blocks: [],
  };
}

export function computeFirstPageHeaderHeight(settings, measureText) {
  const authorMetrics = resolveAuthorHeaderMetrics(settings);
  const firstPageContentGap = Math.max(0, authorMetrics.headerContentGap + settings.marginTop - defaultMarginTop);
  const showTitle = shouldShowTitleHeader(settings);
  const showAuthor = shouldShowAuthorHeader(settings);
  if (!showTitle && !showAuthor) return settings.marginTop;

  if (!showTitle) {
    const authorY = resolveAuthorHeaderFlowY(settings);
    return authorY + Math.max(settings.authorHeaderHeight, authorMetrics.avatarSize + firstPageContentGap);
  }

  const titleStyle = {
    fontSize: settings.titleFontSize,
    fontFamily: settings.fontFamily,
    fontWeight: settings.titleFontWeight,
    letterSpacing: settings.titleLetterSpacing,
  };
  const titleLines = wrapParagraph(String(settings.articleTitle || '').trim(), settings, measureText, titleStyle);
  const titleHeight = titleLines.length * settings.titleLineHeight;
  const underlineHeight = settings.titleUnderlineGap + settings.titleUnderlineHeight;
  const titleBottom = settings.titleTop + titleHeight + underlineHeight;
  if (!showAuthor) return titleBottom + firstPageContentGap;

  const authorY = resolveAuthorHeaderFlowY(settings, titleBottom);
  return authorY + authorMetrics.avatarSize + firstPageContentGap;
}

const IMAGE_FIT_MODES = new Set(['keep', 'fit']);
const IMAGE_ALIGNS = new Set(['left', 'center', 'right']);
const IMAGE_ASPECTS = new Set(['original', '16:9', '4:3', '1:1', '3:4']);
const IMAGE_STYLES = new Set(['clean', 'border', 'shadow', 'card']);
const IMAGE_ASPECT_RATIOS = {
  '16:9': 9 / 16,
  '4:3': 3 / 4,
  '1:1': 1,
  '3:4': 4 / 3,
};

const MIN_CROP_SIZE = 0.05;

function roundCropValue(value) {
  return Math.round(value * 10000) / 10000;
}

export function normalizeCropRect(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const rx = Number(raw.x);
  const ry = Number(raw.y);
  const rw = Number(raw.w);
  const rh = Number(raw.h);
  if (![rx, ry, rw, rh].every(Number.isFinite)) return null;
  const x = roundCropValue(clamp(rx, 0, 1 - MIN_CROP_SIZE));
  const y = roundCropValue(clamp(ry, 0, 1 - MIN_CROP_SIZE));
  const w = roundCropValue(clamp(rw, MIN_CROP_SIZE, 1 - x));
  const h = roundCropValue(clamp(rh, MIN_CROP_SIZE, 1 - y));
  if (x <= 0.0005 && y <= 0.0005 && w >= 0.9995 && h >= 0.9995) return null;
  return { x, y, w, h };
}

export function resolveImageSourceRect(sourceWidth, sourceHeight, crop) {
  const srcW = Math.max(1, Math.round(Number(sourceWidth) || 1));
  const srcH = Math.max(1, Math.round(Number(sourceHeight) || 1));
  const normalized = normalizeCropRect(crop);
  if (!normalized) return { sx: 0, sy: 0, sw: srcW, sh: srcH };
  const sx = clamp(Math.round(normalized.x * srcW), 0, Math.max(0, srcW - 1));
  const sy = clamp(Math.round(normalized.y * srcH), 0, Math.max(0, srcH - 1));
  const sw = Math.max(1, Math.min(srcW - sx, Math.round(normalized.w * srcW)));
  const sh = Math.max(1, Math.min(srcH - sy, Math.round(normalized.h * srcH)));
  return { sx, sy, sw, sh };
}

export function fitCropToAspect(currentCrop, imageWidth, imageHeight, targetPixelAspect) {
  const srcW = Math.max(1, Number(imageWidth) || 1);
  const srcH = Math.max(1, Number(imageHeight) || 1);
  const base = currentCrop ?? { x: 0, y: 0, w: 1, h: 1 };
  if (!targetPixelAspect || !Number.isFinite(targetPixelAspect) || targetPixelAspect <= 0) {
    return { x: base.x, y: base.y, w: base.w, h: base.h };
  }
  const normRatio = targetPixelAspect * (srcH / srcW);
  const centerX = base.x + base.w / 2;
  const centerY = base.y + base.h / 2;

  let w = base.w;
  let h = w / normRatio;
  if (h > base.h) {
    h = base.h;
    w = h * normRatio;
  }
  if (w > 1) {
    w = 1;
    h = w / normRatio;
  }
  if (h > 1) {
    h = 1;
    w = h * normRatio;
  }
  if (w < MIN_CROP_SIZE) {
    w = MIN_CROP_SIZE;
    h = Math.min(1, w / normRatio);
  }
  if (h < MIN_CROP_SIZE) {
    h = MIN_CROP_SIZE;
    w = Math.min(1, h * normRatio);
  }
  const x = clamp(centerX - w / 2, 0, Math.max(0, 1 - w));
  const y = clamp(centerY - h / 2, 0, Math.max(0, 1 - h));
  return {
    x: roundCropValue(x),
    y: roundCropValue(y),
    w: roundCropValue(w),
    h: roundCropValue(h),
  };
}

export function applyCropDrag(startCrop, handle, dx, dy, { imageWidth = 1, imageHeight = 1, aspectRatio = null, minSize = MIN_CROP_SIZE } = {}) {
  const start = startCrop ?? { x: 0, y: 0, w: 1, h: 1 };
  const left0 = start.x;
  const top0 = start.y;
  const right0 = start.x + start.w;
  const bottom0 = start.y + start.h;

  if (handle === 'move') {
    const x = clamp(left0 + dx, 0, Math.max(0, 1 - start.w));
    const y = clamp(top0 + dy, 0, Math.max(0, 1 - start.h));
    return {
      x: roundCropValue(x),
      y: roundCropValue(y),
      w: roundCropValue(start.w),
      h: roundCropValue(start.h),
    };
  }

  if (!aspectRatio || !Number.isFinite(aspectRatio) || aspectRatio <= 0) {
    let left = left0;
    let right = right0;
    let top = top0;
    let bottom = bottom0;

    if (handle.includes('w')) left = clamp(left0 + dx, 0, right0 - minSize);
    if (handle.includes('e')) right = clamp(right0 + dx, left0 + minSize, 1);
    if (handle.includes('n')) top = clamp(top0 + dy, 0, bottom0 - minSize);
    if (handle.includes('s')) bottom = clamp(bottom0 + dy, top0 + minSize, 1);

    return {
      x: roundCropValue(left),
      y: roundCropValue(top),
      w: roundCropValue(right - left),
      h: roundCropValue(bottom - top),
    };
  }

  const normRatio = aspectRatio * (Math.max(1, imageHeight) / Math.max(1, imageWidth));
  const minW = Math.max(minSize, minSize * normRatio);
  const minH = minW / normRatio;

  let w = start.w;
  let h = start.h;
  const centerX = (left0 + right0) / 2;
  const centerY = (top0 + bottom0) / 2;

  if (handle === 'e' || handle === 'w') {
    const rawW = handle === 'e' ? start.w + dx : start.w - dx;
    const maxWByX = handle === 'e' ? 1 - left0 : right0;
    const maxHByY = Math.min(centerY, 1 - centerY) * 2;
    const maxW = Math.max(minW, Math.min(maxWByX, maxHByY * normRatio));
    w = clamp(rawW, minW, maxW);
    h = w / normRatio;
    const x = handle === 'e' ? left0 : right0 - w;
    const y = clamp(centerY - h / 2, 0, Math.max(0, 1 - h));
    return { x: roundCropValue(x), y: roundCropValue(y), w: roundCropValue(w), h: roundCropValue(h) };
  }

  if (handle === 'n' || handle === 's') {
    const rawH = handle === 's' ? start.h + dy : start.h - dy;
    const maxHByY = handle === 's' ? 1 - top0 : bottom0;
    const maxWByX = Math.min(centerX, 1 - centerX) * 2;
    const maxH = Math.max(minH, Math.min(maxHByY, maxWByX / normRatio));
    h = clamp(rawH, minH, maxH);
    w = h * normRatio;
    const x = clamp(centerX - w / 2, 0, Math.max(0, 1 - w));
    const y = handle === 's' ? top0 : bottom0 - h;
    return { x: roundCropValue(x), y: roundCropValue(y), w: roundCropValue(w), h: roundCropValue(h) };
  }

  // Corner drag anchored at the opposite corner.
  const anchorX = handle.includes('w') ? right0 : left0;
  const anchorY = handle.includes('n') ? bottom0 : top0;
  const maxWByX = handle.includes('w') ? anchorX : 1 - anchorX;
  const maxHByY = handle.includes('n') ? anchorY : 1 - anchorY;
  const maxW = Math.max(minW, Math.min(maxWByX, maxHByY * normRatio));

  const candidateWFromX = handle.includes('w') ? start.w - dx : start.w + dx;
  const candidateHFromY = handle.includes('n') ? start.h - dy : start.h + dy;
  const candidateWFromY = candidateHFromY * normRatio;
  const rawW = Math.abs(candidateWFromX - start.w) >= Math.abs(candidateWFromY - start.w)
    ? candidateWFromX
    : candidateWFromY;

  w = clamp(rawW, minW, maxW);
  h = w / normRatio;
  const x = handle.includes('w') ? anchorX - w : anchorX;
  const y = handle.includes('n') ? anchorY - h : anchorY;

  return {
    x: roundCropValue(clamp(x, 0, Math.max(0, 1 - w))),
    y: roundCropValue(clamp(y, 0, Math.max(0, 1 - h))),
    w: roundCropValue(w),
    h: roundCropValue(h),
  };
}

export function normalizeImageLayout(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const next = {};
  if (IMAGE_FIT_MODES.has(raw.fitMode)) next.fitMode = raw.fitMode;
  if (raw.width !== undefined && raw.width !== null && raw.width !== '') {
    const width = Math.round(Number(raw.width));
    if (Number.isFinite(width)) next.width = clamp(width, 30, 100);
  }
  if (typeof raw.bleed === 'boolean') next.bleed = raw.bleed;
  if (IMAGE_ALIGNS.has(raw.align)) next.align = raw.align;
  if (IMAGE_ASPECTS.has(raw.aspect)) next.aspect = raw.aspect;
  if (IMAGE_STYLES.has(raw.style)) next.style = raw.style;
  if (raw.radius !== undefined && raw.radius !== null && raw.radius !== '') {
    const radius = Math.round(Number(raw.radius));
    if (Number.isFinite(radius)) next.radius = clamp(radius, 0, 36);
  }
  if (raw.gap !== undefined && raw.gap !== null && raw.gap !== '') {
    const gap = Math.round(Number(raw.gap));
    if (Number.isFinite(gap)) next.gap = clamp(gap, 12, 96);
  }
  if (typeof raw.caption === 'string') {
    const caption = raw.caption.replace(/\r?\n/g, ' ').trim().slice(0, 80);
    if (caption) next.caption = caption;
  }
  const crop = normalizeCropRect(raw.crop);
  if (crop) next.crop = crop;
  return next;
}

export function resolveImageLayout(rawSettings = {}, imageInfo = {}) {
  const settings = createDefaultSettings(rawSettings);
  const override = normalizeImageLayout(imageInfo?.layout);
  const globalWidth =
    settings.imageWidth !== null && settings.imageWidth !== undefined && Number.isFinite(Number(settings.imageWidth))
      ? clamp(Math.round(Number(settings.imageWidth)), 30, 100)
      : null;
  const bleed = override.bleed ?? Boolean(settings.imageBleed);
  const widthPercent = override.width ?? globalWidth;
  const explicitSizeOverride = override.width !== undefined || override.bleed !== undefined;
  const fitMode =
    override.fitMode ??
    (IMAGE_FIT_MODES.has(settings.imageFitMode)
      ? settings.imageFitMode
      : explicitSizeOverride
        ? 'keep'
        : 'fit');
  const align = override.align ?? (IMAGE_ALIGNS.has(settings.imageAlign) ? settings.imageAlign : 'center');
  const aspect = override.aspect ?? (IMAGE_ASPECTS.has(settings.imageAspect) ? settings.imageAspect : 'original');
  const style = override.style ?? (IMAGE_STYLES.has(settings.imageStyle) ? settings.imageStyle : 'clean');
  const rawRadius = override.radius ?? (Number.isFinite(Number(settings.imageRadius)) ? Math.round(Number(settings.imageRadius)) : 0);
  const radius = bleed ? 0 : clamp(rawRadius, 0, 36);
  const gap = override.gap ?? clamp(Math.round(Number(settings.imageGap) || 52), 12, 96);
  const caption = override.caption ?? '';
  const crop = override.crop ?? null;

  return {
    fitMode,
    bleed,
    widthPercent,
    align,
    aspect,
    style,
    radius,
    gap,
    caption,
    crop,
  };
}

function measureImageBox(sourceWidth, sourceHeight, targetOuterWidth, maxOuterHeight, layout, settings, measureText, availableWidth) {
  const ratio = IMAGE_ASPECT_RATIOS[layout.aspect] ?? sourceHeight / sourceWidth;
  const framePad = layout.style === 'card' && !layout.bleed ? 22 : 0;
  const captionFontSize = 26;
  const captionLineHeight = 38;
  const captionGap = framePad ? 18 : 16;
  const captionStyle = {
    fontSize: captionFontSize,
    fontFamily: settings.fontFamily,
    fontWeight: 400,
  };

  const wrapCaptionForWidth = (contentWidth) => {
    if (!layout.caption) return [];
    const maxCaptionWidth = Math.max(120, layout.bleed ? availableWidth : contentWidth);
    return wrapParagraph(layout.caption, settings, measureText, { ...captionStyle, maxWidth: maxCaptionWidth });
  };

  const computeExtraHeight = (captionLines) => {
    if (framePad) {
      return framePad + (captionLines.length ? captionGap + captionLines.length * captionLineHeight + 24 : 48);
    }
    return captionLines.length ? captionGap + captionLines.length * captionLineHeight : 0;
  };

  const maxImgWidth = Math.max(1, targetOuterWidth - framePad * 2);
  let captionLines = wrapCaptionForWidth(maxImgWidth);
  let extraHeight = computeExtraHeight(captionLines);
  let maxImgHeight = Math.max(1, maxOuterHeight - extraHeight);

  let imageWidth = maxImgWidth;
  let imageHeight = Math.max(1, Math.round(imageWidth * ratio));
  if (imageHeight > maxImgHeight) {
    imageHeight = Math.max(1, Math.floor(maxImgHeight));
    imageWidth = Math.max(1, Math.round(imageHeight / ratio));
  }

  if (layout.caption && !layout.bleed && imageWidth < maxImgWidth) {
    captionLines = wrapCaptionForWidth(imageWidth);
    extraHeight = computeExtraHeight(captionLines);
    maxImgHeight = Math.max(1, maxOuterHeight - extraHeight);
    if (imageHeight > maxImgHeight) {
      imageHeight = Math.max(1, Math.floor(maxImgHeight));
      imageWidth = Math.max(1, Math.round(imageHeight / ratio));
    }
  }

  return {
    width: imageWidth + framePad * 2,
    height: imageHeight + extraHeight,
    imageWidth,
    imageHeight,
    framePad,
    captionLines,
    captionGap,
    captionLineHeight,
    captionFontSize,
  };
}

export function layoutArticle(text, rawSettings = {}, measureText) {
  const settings = createDefaultSettings(rawSettings);
  if (typeof measureText !== 'function') {
    throw new TypeError('layoutArticle requires a measureText function');
  }

  const articleBlocks = parseArticleBlocks(text);
  const pages = [createPage(0, settings)];
  const bottom = settings.height - (settings.footerEnabled ? settings.footerHeight : settings.marginBottom);
  let page = pages[0];
  let y = page.hasAuthorHeader ? computeFirstPageHeaderHeight(settings, measureText) : settings.marginTop;

  const nextPage = () => {
    page = createPage(pages.length, settings);
    pages.push(page);
    y = settings.marginTop;
  };

  const pageHasOccupiedSpace = () => page.hasAuthorHeader || page.blocks.length > 0;

  for (const articleBlock of articleBlocks) {
    if (articleBlock.type === 'pageBreak') {
      if (page.blocks.length) {
        nextPage();
      }
      continue;
    }

    if (articleBlock.type === 'spacer') {
      if (pageHasOccupiedSpace() && y + settings.lineHeight > bottom) {
        nextPage();
      }
      page.blocks.push({
        type: 'spacer',
        y,
        height: settings.lineHeight,
      });
      y += settings.lineHeight;
      continue;
    }

    if (articleBlock.type === 'image') {
      const availableWidth = settings.width - settings.marginLeft - settings.marginRight;
      const imageInfo = settings.images?.[articleBlock.id] ?? {};
      const rawSourceWidth = imageInfo.width || availableWidth;
      const rawSourceHeight = imageInfo.height || Math.round(availableWidth * 0.66);
      const imgLayout = resolveImageLayout(settings, imageInfo);
      const sourceRect = resolveImageSourceRect(rawSourceWidth, rawSourceHeight, imgLayout.crop);
      const sourceWidth = sourceRect.sw;
      const sourceHeight = sourceRect.sh;
      const targetOuterWidth = imgLayout.bleed
        ? settings.width
        : imgLayout.widthPercent !== null
          ? Math.max(1, Math.round(availableWidth * (imgLayout.widthPercent / 100)))
          : Math.max(1, Math.min(sourceWidth, availableWidth));
      const fullPageHeight = Math.max(1, bottom - settings.marginTop);
      const fullBox = measureImageBox(
        sourceWidth,
        sourceHeight,
        targetOuterWidth,
        fullPageHeight,
        imgLayout,
        settings,
        measureText,
        availableWidth,
      );
      let box = fullBox;

      if (y + box.height > bottom) {
        if (imgLayout.fitMode === 'keep') {
          if (pageHasOccupiedSpace()) {
            nextPage();
            box = measureImageBox(
              sourceWidth,
              sourceHeight,
              targetOuterWidth,
              Math.max(1, bottom - y),
              imgLayout,
              settings,
              measureText,
              availableWidth,
            );
          } else {
            box = measureImageBox(
              sourceWidth,
              sourceHeight,
              targetOuterWidth,
              Math.max(1, bottom - y),
              imgLayout,
              settings,
              measureText,
              availableWidth,
            );
          }
        } else {
          const remainingHeight = bottom - y;
          const fittedBox = measureImageBox(
            sourceWidth,
            sourceHeight,
            targetOuterWidth,
            remainingHeight,
            imgLayout,
            settings,
            measureText,
            availableWidth,
          );
          const minReadableHeight = Math.min(settings.imageMinFitHeight, fullBox.imageHeight);
          const minReadableWidth = Math.min(settings.imageMinFitWidth, fullBox.imageWidth);

          if (
            fittedBox.imageHeight >= minReadableHeight &&
            fittedBox.imageWidth >= minReadableWidth &&
            fittedBox.height <= remainingHeight
          ) {
            box = fittedBox;
          } else if (page.blocks.length) {
            const compactY = Math.max(settings.marginTop, y - Math.max(0, settings.paragraphGap - settings.imageBeforeGap));
            const compactRemainingHeight = bottom - compactY;
            const compactFittedBox = measureImageBox(
              sourceWidth,
              sourceHeight,
              targetOuterWidth,
              compactRemainingHeight,
              imgLayout,
              settings,
              measureText,
              availableWidth,
            );

            if (
              compactFittedBox.imageHeight >= minReadableHeight &&
              compactFittedBox.imageWidth >= minReadableWidth &&
              compactFittedBox.height <= compactRemainingHeight
            ) {
              y = compactY;
              box = compactFittedBox;
            } else {
              nextPage();
              box = measureImageBox(
                sourceWidth,
                sourceHeight,
                targetOuterWidth,
                Math.max(1, bottom - y),
                imgLayout,
                settings,
                measureText,
                availableWidth,
              );
            }
          } else {
            nextPage();
            box = measureImageBox(
              sourceWidth,
              sourceHeight,
              targetOuterWidth,
              Math.max(1, bottom - y),
              imgLayout,
              settings,
              measureText,
              availableWidth,
            );
          }
        }
      }

      let x;
      if (imgLayout.bleed) {
        x = Math.round((settings.width - box.width) / 2);
      } else if (imgLayout.align === 'left') {
        x = settings.marginLeft;
      } else if (imgLayout.align === 'right') {
        x = settings.width - settings.marginRight - box.width;
      } else {
        x = settings.marginLeft + Math.round((availableWidth - box.width) / 2);
      }

      const imageX = x + box.framePad;
      const imageY = y + box.framePad;
      const captionY = box.captionLines.length ? imageY + box.imageHeight + box.captionGap : null;

      page.blocks.push({
        type: 'image',
        id: articleBlock.id,
        x,
        y,
        width: box.width,
        height: box.height,
        imageX,
        imageY,
        imageWidth: box.imageWidth,
        imageHeight: box.imageHeight,
        framePad: box.framePad,
        aspect: imgLayout.aspect,
        align: imgLayout.align,
        style: imgLayout.style,
        radius: imgLayout.radius,
        bleed: imgLayout.bleed,
        fitMode: imgLayout.fitMode,
        crop: imgLayout.crop,
        captionLines: box.captionLines,
        captionY,
        captionLineHeight: box.captionLineHeight,
        captionFontSize: box.captionFontSize,
      });
      y += box.height + imgLayout.gap;
      continue;
    }

    if (articleBlock.type === 'code') {
      const availableWidth = settings.width - settings.marginLeft - settings.marginRight;
      const codeStyle = {
        fontSize: settings.codeFontSize,
        fontFamily: settings.codeFontFamily,
        fontWeight: 400,
        type: 'code',
      };
      const codeLines = String(articleBlock.code)
        .split('\n')
        .flatMap((line) => wrapCodeLine(line, settings, measureText, codeStyle))
        .map((line) => ({ ...codeStyle, text: line }));

      let remaining = codeLines.length ? [...codeLines] : [{ ...codeStyle, text: '' }];

      while (remaining.length) {
        let maxLines = Math.floor((bottom - y - settings.codePaddingY * 2) / settings.codeLineHeight);
        if (maxLines < 1 && pageHasOccupiedSpace()) {
          nextPage();
          maxLines = Math.floor((bottom - y - settings.codePaddingY * 2) / settings.codeLineHeight);
        }
        maxLines = Math.max(1, maxLines);

        const lines = remaining.splice(0, maxLines);
        const height = settings.codePaddingY * 2 + lines.length * settings.codeLineHeight;

        page.blocks.push({
          type: 'code',
          language: articleBlock.language,
          x: settings.marginLeft,
          y,
          width: availableWidth,
          height,
          lines,
        });

        y += height + settings.codeGap;
        if (remaining.length) nextPage();
      }
      continue;
    }

    if (articleBlock.type === 'heading') {
      const style = {
        fontSize: settings.headingFontSize,
        fontFamily: settings.fontFamily,
        fontWeight: 800,
        type: 'heading',
        maxWidth: settings.width - settings.marginLeft - settings.marginRight - settings.headingBarWidth - 24,
      };
      const lines = wrapParagraph(articleBlock.text, settings, measureText, style);
      const requiredHeight = lines.length * settings.headingLineHeight + settings.headingGap;
      if (pageHasOccupiedSpace() && y + requiredHeight > bottom) {
        nextPage();
      }

      for (const line of lines) {
        if (y + settings.headingFontSize > bottom && pageHasOccupiedSpace()) {
          nextPage();
        }
        page.blocks.push({
          ...style,
          text: line,
          runs: [{ ...style, text: line }],
          x: settings.marginLeft + settings.headingBarWidth + 24,
          y,
        });
        y += settings.headingLineHeight;
      }

      y += settings.headingGap;
      continue;
    }

    if (articleBlock.type === 'quote') {
      const quoteIndent = settings.quoteBarWidth + settings.quotePaddingLeft;
      const style = {
        fontSize: settings.fontSize,
        fontFamily: settings.fontFamily,
        fontWeight: settings.quoteFontWeight,
        boldWeight: Math.min(900, settings.quoteFontWeight + 100),
        type: 'quote',
        maxWidth: Math.max(1, settings.width - settings.marginLeft - settings.marginRight - quoteIndent),
      };
      const lines = articleBlock.text
        .split('\n')
        .flatMap((hardLine) => {
          const wrappedLines = wrapRichParagraph(hardLine, settings, measureText, style);
          return wrappedLines.length ? wrappedLines : [{ text: '', runs: [] }];
        });

      for (const line of lines) {
        if (pageHasOccupiedSpace() && y + settings.lineHeight > bottom) {
          nextPage();
        }
        page.blocks.push({
          ...style,
          text: line.text,
          runs: line.runs,
          x: settings.marginLeft + quoteIndent,
          y,
          barX: settings.marginLeft,
          barWidth: settings.quoteBarWidth,
        });
        y += settings.lineHeight;
      }

      y += settings.paragraphGap;
      continue;
    }

    const paragraph = articleBlock.text;
    const section = isSectionMarker(paragraph);
    const style = {
      fontSize: settings.fontSize,
      fontFamily: settings.fontFamily,
      fontWeight: section ? 700 : settings.fontWeight,
      type: section ? 'section' : 'body',
    };
    const lines = paragraph.split('\n').flatMap((hardLine) =>
      section
        ? wrapParagraph(hardLine, settings, measureText, style).map((line) => ({
            text: line,
            runs: [{ ...style, text: line }],
          }))
        : wrapRichParagraph(hardLine, settings, measureText, style),
    );

    if (pageHasOccupiedSpace() && y + settings.lineHeight > bottom) {
      nextPage();
    }

    for (const line of lines) {
      if (y + settings.fontSize > bottom && pageHasOccupiedSpace()) {
        nextPage();
      }
      page.blocks.push({
        ...style,
        text: line.text,
        runs: line.runs,
        x: settings.marginLeft,
        y,
      });
      y += settings.lineHeight;
    }

    y += settings.paragraphGap;
  }

  return pages;
}
