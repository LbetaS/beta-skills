import test from 'node:test';
import assert from 'node:assert/strict';
import {
  applyCropDrag,
  createDefaultSettings,
  fitCropToAspect,
  layoutArticle,
  normalizeCropRect,
  normalizeImageLayout,
  resolveImageLayout,
  resolveImageSourceRect,
  wrapParagraph,
  wrapRichParagraph,
} from '../src/layout.js';
import { computeCoverCrop, drawPage } from '../src/render.js';
import { validateProject } from '../src/documentStore.js';
import { presets, defaultPresetId } from '../src/presets.js';
import { resolveCanvasClickPage, resolveCanvasSwipePage } from '../src/editorViewport.js';
import {
  formatExportDate,
  formatExportFolderName,
  formatExportImageName,
  saveFilesToDirectory,
} from '../src/zip.js';

const measure = (text, style = {}) => {
  const size = style.fontSize ?? 42;
  let units = 0;
  for (const char of text) {
    if (/[A-Za-z0-9_.-]/.test(char)) units += 0.56;
    else if (/\s/.test(char)) units += 0.34;
    else units += 1;
  }
  return units * size;
};

test('imageFitMode keep preserves configured width and moves image to the next page instead of shrinking', () => {
  const settings = createDefaultSettings({
    firstPageHeader: false,
    footerEnabled: false,
    imageFitMode: 'keep',
    imageWidth: 100,
    images: {
      'img-1': { width: 1200, height: 1200 },
    },
  });
  const article = ['第一段内容', '第二段内容', '第三段内容', '第四段内容', '第五段内容', '[[图片:img-1]]'].join('\n\n');
  const pages = layoutArticle(article, settings, measure);
  const availableWidth = settings.width - settings.marginLeft - settings.marginRight;
  const imagePageIndex = pages.findIndex((page) => page.blocks.some((block) => block.type === 'image'));
  const imageBlock = pages[imagePageIndex].blocks.find((block) => block.type === 'image');

  assert.equal(imagePageIndex, 1);
  assert.equal(imageBlock.width, availableWidth);
  assert.equal(imageBlock.height, availableWidth);
});

test('per-image width percentage scales image freely and updates alignment accurately', () => {
  const base = createDefaultSettings({
    firstPageHeader: false,
    footerEnabled: false,
    imageFitMode: 'keep',
    imageWidth: 100,
  });
  const availableWidth = base.width - base.marginLeft - base.marginRight;

  const leftPages = layoutArticle('[[图片:img-1]]', {
    ...base,
    images: { 'img-1': { width: 500, height: 250, layout: { width: 60, align: 'left' } } },
  }, measure);
  const leftBlock = leftPages[0].blocks[0];
  assert.equal(leftBlock.width, Math.round(availableWidth * 0.6));
  assert.equal(leftBlock.height, Math.round(leftBlock.width * 0.5));
  assert.equal(leftBlock.x, base.marginLeft);

  const rightPages = layoutArticle('[[图片:img-1]]', {
    ...base,
    images: { 'img-1': { width: 500, height: 250, layout: { width: 60, align: 'right' } } },
  }, measure);
  const rightBlock = rightPages[0].blocks[0];
  assert.equal(rightBlock.x, base.width - base.marginRight - rightBlock.width);
});

test('full-bleed layout spans full card width and disables corner radius', () => {
  const settings = createDefaultSettings({
    firstPageHeader: false,
    footerEnabled: false,
    imageFitMode: 'keep',
    imageRadius: 20,
    images: {
      'img-1': { width: 1600, height: 900, layout: { bleed: true, aspect: '16:9', radius: 24 } },
    },
  });
  const pages = layoutArticle('[[图片:img-1]]', settings, measure);
  const imageBlock = pages[0].blocks[0];

  assert.equal(imageBlock.x, 0);
  assert.equal(imageBlock.width, settings.width);
  assert.equal(imageBlock.height, Math.round(settings.width * (9 / 16)));
  assert.equal(imageBlock.radius, 0);
});

test('card frame style and caption reserve height inside footer boundaries', () => {
  const settings = createDefaultSettings({
    firstPageHeader: false,
    footerEnabled: true,
    imageFitMode: 'keep',
    imageWidth: 80,
    images: {
      'img-1': {
        width: 1000,
        height: 1000,
        layout: { style: 'card', aspect: '4:3', radius: 14, caption: '图 1 · 展览画框与说明文字效果' },
      },
    },
  });
  const pages = layoutArticle('[[图片:img-1]]', settings, measure);
  const block = pages[0].blocks[0];
  const bottom = settings.height - settings.footerHeight;

  assert.equal(block.framePad, 22);
  assert.equal(block.imageX, block.x + 22);
  assert.equal(block.imageY, block.y + 22);
  assert.ok(block.height > block.imageHeight + 44);
  assert.ok(block.captionLines.length >= 1);
  assert.ok(block.captionY > block.imageY + block.imageHeight);
  assert.ok(block.y + block.height <= bottom);
});

test('computeCoverCrop centers landscape and portrait sources cleanly without distortion', () => {
  const wideToSquare = computeCoverCrop(1600, 800, 400, 400);
  assert.deepEqual(wideToSquare, { sx: 400, sy: 0, sw: 800, sh: 800 });

  const tallToWide = computeCoverCrop(600, 1200, 800, 400);
  assert.deepEqual(tallToWide, { sx: 0, sy: 450, sw: 600, sh: 300 });
});

test('normalizeImageLayout and resolveImageLayout clamp values and fall back to global defaults', () => {
  const normalized = normalizeImageLayout({
    width: 150,
    radius: -5,
    gap: 200,
    align: 'invalid',
    style: 'card',
    caption: '  多行\n图注  ',
  });
  assert.deepEqual(normalized, {
    width: 100,
    radius: 0,
    gap: 96,
    style: 'card',
    caption: '多行 图注',
  });

  const resolved = resolveImageLayout(
    { imageFitMode: 'keep', imageWidth: 75, imageAlign: 'left', imageStyle: 'shadow', imageRadius: 16 },
    { layout: { style: 'border' } },
  );
  assert.equal(resolved.fitMode, 'keep');
  assert.equal(resolved.widthPercent, 75);
  assert.equal(resolved.align, 'left');
  assert.equal(resolved.style, 'border');
  assert.equal(resolved.radius, 16);
});

test('validateProject accepts valid per-image layout metadata and rejects invalid layout payloads', () => {
  const valid = {
    version: 1,
    text: '[[图片:img-1]]',
    settings: { imageFitMode: 'keep', imageWidth: 80 },
    images: [
      {
        id: 'img-1',
        name: 'demo.png',
        dataUrl: 'data:image/png;base64,aGVsbG8=',
        layout: { width: 70, align: 'right', style: 'card', caption: '示例图' },
      },
    ],
    avatar: null,
  };
  assert.deepEqual(validateProject(structuredClone(valid)), valid);

  assert.throws(() =>
    validateProject({
      ...valid,
      images: [{ id: 'img-1', name: 'demo.png', dataUrl: 'data:image/png;base64,aGVsbG8=', layout: 'bad' }],
    }),
  );
});

test('drawPage draws cropped styled image frames and captions with clean canvas state', (t) => {
  const calls = [];
  const mockContext = {
    save() { calls.push(['save']); },
    restore() { calls.push(['restore']); },
    scale() {},
    fillRect(...args) { calls.push(['fillRect', ...args]); },
    strokeRect(...args) { calls.push(['strokeRect', ...args]); },
    beginPath() { calls.push(['beginPath']); },
    closePath() { calls.push(['closePath']); },
    rect(...args) { calls.push(['rect', ...args]); },
    moveTo(...args) { calls.push(['moveTo', ...args]); },
    arcTo(...args) { calls.push(['arcTo', ...args]); },
    clip() { calls.push(['clip']); },
    fill() { calls.push(['fill']); },
    stroke() { calls.push(['stroke']); },
    lineTo() {},
    drawImage(...args) { calls.push(['drawImage', ...args]); },
    fillText(...args) { calls.push(['fillText', ...args]); },
    measureText(text) { return { width: text.length * 20 }; },
  };
  const previousDocument = globalThis.document;
  globalThis.document = {
    createElement() {
      return { width: 0, height: 0, getContext: () => mockContext };
    },
  };
  t.after(() => {
    globalThis.document = previousDocument;
  });

  const fakeImage = { naturalWidth: 1600, naturalHeight: 900 };
  const settings = createDefaultSettings({
    firstPageHeader: false,
    footerEnabled: false,
    imageFitMode: 'keep',
    images: {
      'img-1': {
        image: fakeImage,
        width: 1600,
        height: 900,
        layout: { width: 80, aspect: '1:1', style: 'card', radius: 16, caption: '图注内容' },
      },
    },
  });
  const pages = layoutArticle('[[图片:img-1]]', settings, measure);
  drawPage(pages[0], settings, null, 1);

  const drawImageCall = calls.find((call) => call[0] === 'drawImage');
  assert.ok(drawImageCall, 'expected drawImage to be called');
  assert.equal(drawImageCall.length, 10, 'expected 9-argument cropped drawImage call');
  assert.ok(calls.some((call) => call[0] === 'clip'), 'expected rounded clip path');
  assert.ok(calls.some((call) => call[0] === 'fillText' && call[1] === '图注内容'), 'expected caption text');
});

test('normalizeCropRect clamps bounds and returns null for full uncropped images', () => {
  assert.equal(normalizeCropRect({ x: 0, y: 0, w: 1, h: 1 }), null);
  assert.equal(normalizeCropRect('bad'), null);
  assert.deepEqual(normalizeCropRect({ x: -0.2, y: 0.1, w: 0.5, h: 2 }), {
    x: 0,
    y: 0.1,
    w: 0.5,
    h: 0.9,
  });
});

test('resolveImageSourceRect maps normalized crop coordinates to exact source pixels', () => {
  assert.deepEqual(resolveImageSourceRect(2000, 1000, { x: 0.25, y: 0.2, w: 0.5, h: 0.5 }), {
    sx: 500,
    sy: 200,
    sw: 1000,
    sh: 500,
  });
  assert.deepEqual(resolveImageSourceRect(2000, 1000, null), {
    sx: 0,
    sy: 0,
    sw: 2000,
    sh: 1000,
  });
});

test('applyCropDrag handles pan, free resize, and aspect-locked resize strictly inside bounds', () => {
  const moved = applyCropDrag({ x: 0.1, y: 0.1, w: 0.4, h: 0.4 }, 'move', 0.9, -0.5);
  assert.deepEqual(moved, { x: 0.6, y: 0, w: 0.4, h: 0.4 });

  const freeCorner = applyCropDrag({ x: 0.1, y: 0.1, w: 0.8, h: 0.8 }, 'nw', 0.2, 0.3);
  assert.deepEqual(freeCorner, { x: 0.3, y: 0.4, w: 0.6, h: 0.5 });

  const fittedSquare = fitCropToAspect({ x: 0, y: 0, w: 1, h: 1 }, 2000, 1000, 1);
  assert.equal(Math.round((fittedSquare.w * 2000) / (fittedSquare.h * 1000) * 100), 100);

  const lockedDrag = applyCropDrag(fittedSquare, 'se', -0.2, -0.1, {
    imageWidth: 2000,
    imageHeight: 1000,
    aspectRatio: 1,
  });
  assert.ok(lockedDrag.x >= 0 && lockedDrag.y >= 0);
  assert.ok(lockedDrag.x + lockedDrag.w <= 1.0001);
  assert.ok(lockedDrag.y + lockedDrag.h <= 1.0001);
  assert.equal(Math.round((lockedDrag.w * 2000) / (lockedDrag.h * 1000) * 100), 100);
});

test('layoutArticle and drawPage use custom crop dimensions and source pixels accurately', (t) => {
  const drawCalls = [];
  const mockContext = {
    save() {},
    restore() {},
    scale() {},
    fillRect() {},
    strokeRect() {},
    beginPath() {},
    closePath() {},
    rect() {},
    moveTo() {},
    arcTo() {},
    clip() {},
    fill() {},
    stroke() {},
    lineTo() {},
    drawImage(...args) { drawCalls.push(args); },
    fillText() {},
    measureText(text) { return { width: text.length * 20 }; },
  };
  const previousDocument = globalThis.document;
  globalThis.document = {
    createElement() {
      return { width: 0, height: 0, getContext: () => mockContext };
    },
  };
  t.after(() => {
    globalThis.document = previousDocument;
  });

  // 2000x1000 screenshot cropped to a 500x500 square in the center-right.
  const fakeImage = { naturalWidth: 2000, naturalHeight: 1000 };
  const settings = createDefaultSettings({
    firstPageHeader: false,
    footerEnabled: false,
    imageFitMode: 'keep',
    imageWidth: 100,
    images: {
      'img-1': {
        image: fakeImage,
        width: 2000,
        height: 1000,
        layout: { crop: { x: 0.5, y: 0.25, w: 0.25, h: 0.5 } },
      },
    },
  });
  const pages = layoutArticle('[[图片:img-1]]', settings, measure);
  const block = pages[0].blocks[0];
  const availableWidth = settings.width - settings.marginLeft - settings.marginRight;

  // Cropped source is 500x500 (1:1), so rendered card image should be square!
  assert.equal(block.width, availableWidth);
  assert.equal(block.height, availableWidth);

  drawPage(pages[0], settings, null, 1);
  assert.equal(drawCalls.length, 1);
  const [, sx, sy, sw, sh, dx, dy, dw, dh] = drawCalls[0];
  assert.deepEqual([sx, sy, sw, sh], [1000, 250, 500, 500]);
  assert.deepEqual([dx, dy, dw, dh], [block.imageX, block.imageY, block.imageWidth, block.imageHeight]);
});

test('wrapParagraph and wrapRichParagraph keep English words intact without leading spaces on wrapped lines', () => {
  const settings = createDefaultSettings({ width: 520, marginLeft: 40, marginRight: 40, fontSize: 32 });
  const text = 'Apple typography makes English reading effortless and balanced.';
  const plainLines = wrapParagraph(text, settings, measure, { fontSize: 32 });
  const richLines = wrapRichParagraph('Apple **typography** makes English reading effortless and balanced.', settings, measure, { fontSize: 32 });

  assert.ok(plainLines.length >= 2);
  assert.ok(plainLines.every((line) => !line.startsWith(' ') && !line.endsWith(' ')));
  assert.equal(plainLines.join(' '), text);
  assert.ok(plainLines.some((line) => line.includes('typography')));
  assert.ok(plainLines.some((line) => line.includes('effortless')));
  assert.ok(richLines.every((line) => !line.text.startsWith(' ') && !line.text.endsWith(' ')));
  assert.equal(richLines.map((line) => line.text).join(' '), text);
});

test('wrapRichParagraph keeps English words intact inside mixed Chinese and English sentences', () => {
  const settings = createDefaultSettings({ width: 520, marginLeft: 40, marginRight: 40, fontSize: 36 });
  const lines = wrapRichParagraph('今天用 InkPages 排版一篇关于 GitHub 和 **Typography** 的笔记。', settings, measure, { fontSize: 36 });
  const joined = lines.map((line) => line.text).join('\n');

  assert.ok(joined.includes('InkPages'));
  assert.ok(joined.includes('GitHub'));
  assert.ok(joined.includes('Typography'));
});

test('default preset is ink (深夜黑曜) matching #111111/#f2f3ee and all presets unify #497267 decoration/quote', () => {
  assert.equal(defaultPresetId, 'ink');
  const ink = presets[0];
  assert.equal(ink.id, 'ink');
  assert.equal(ink.backgroundColor, '#111111');
  assert.equal(ink.textColor, '#f2f3ee');
  assert.equal(ink.footerTextColor, '#adb0ac');
  assert.equal(ink.footerLineColor, '#292929');
  const paper = presets.find((p) => p.id === 'paper');
  assert.ok(paper);
  assert.equal(paper.textColor, '#1d1d1f');
  for (const preset of presets) {
    assert.equal(preset.pageNumberColor, '#497267', `${preset.id} pageNumberColor`);
    assert.equal(preset.quoteColor, '#497267', `${preset.id} quoteColor`);
  }
});

test('resolveCanvasClickPage flips left on left-half click and right on right-half click', () => {
  assert.equal(resolveCanvasClickPage(0, 1, 0.2), null);
  assert.equal(resolveCanvasClickPage(0, 1, 0.8), null);
  assert.equal(resolveCanvasClickPage(0, 3, 0.25), null);
  assert.equal(resolveCanvasClickPage(0, 3, 0.75), 1);
  assert.equal(resolveCanvasClickPage(1, 3, 0.25), 0);
  assert.equal(resolveCanvasClickPage(1, 3, 0.75), 2);
  assert.equal(resolveCanvasClickPage(2, 3, 0.25), 1);
  assert.equal(resolveCanvasClickPage(2, 3, 0.75), null);
});

test('resolveCanvasSwipePage flips next on rightward swipe and prev on leftward swipe with threshold and axis guard', () => {
  assert.equal(resolveCanvasSwipePage(0, 1, 80, 0), null);
  assert.equal(resolveCanvasSwipePage(0, 3, 60, 5), 1);
  assert.equal(resolveCanvasSwipePage(1, 3, 60, 5), 2);
  assert.equal(resolveCanvasSwipePage(2, 3, 60, 5), null);
  assert.equal(resolveCanvasSwipePage(2, 3, -60, 5), 1);
  assert.equal(resolveCanvasSwipePage(1, 3, -60, 5), 0);
  assert.equal(resolveCanvasSwipePage(0, 3, -60, 5), null);
  assert.equal(resolveCanvasSwipePage(1, 3, 25, 0), null);
  assert.equal(resolveCanvasSwipePage(1, 3, 50, 60), null);
});

test('export image and folder names use MM-DD and 1, 2, 3 page order', () => {
  const sampleDate = new Date(2026, 11, 22, 16, 8, 0);
  assert.equal(formatExportDate(sampleDate), '12-22');
  assert.equal(formatExportFolderName(sampleDate), '12-22');
  assert.equal(formatExportImageName(0, sampleDate), '12-22-1.png');
  assert.equal(formatExportImageName(1, sampleDate), '12-22-2.png');
  assert.equal(formatExportImageName(2, sampleDate), '12-22-3.png');
  assert.equal(formatExportImageName(9, sampleDate), '12-22-10.png');
});

test('saveFilesToDirectory writes dated PNGs into a folder and picks a unique suffix when existing folder is non-empty', async () => {
  const dirs = new Map();
  const makeDirHandle = (name) => {
    const files = new Map();
    const handle = {
      name,
      files,
      async *values() {
        for (const key of files.keys()) yield key;
      },
      async getFileHandle(fileName) {
        return {
          async createWritable() {
            let written = null;
            return {
              async write(blob) { written = blob; },
              async close() { files.set(fileName, written); },
              async abort() {},
            };
          },
        };
      },
    };
    return handle;
  };
  const rootDir = {
    async getDirectoryHandle(name, opts = {}) {
      if (dirs.has(name)) return dirs.get(name);
      if (!opts.create) throw Object.assign(new Error('NotFound'), { name: 'NotFoundError' });
      const created = makeDirHandle(name);
      dirs.set(name, created);
      return created;
    },
  };

  const batch = [
    { name: '12-22-1.png', blob: new Blob(['p1']) },
    { name: '12-22-2.png', blob: new Blob(['p2']) },
    { name: '12-22-3.png', blob: new Blob(['p3']) },
  ];
  const progress = [];
  const firstFolder = await saveFilesToDirectory(rootDir, '12-22', batch, (done, total, folder) => {
    progress.push([done, total, folder]);
  });
  assert.equal(firstFolder, '12-22');
  assert.deepEqual([...dirs.get('12-22').files.keys()], ['12-22-1.png', '12-22-2.png', '12-22-3.png']);
  assert.deepEqual(progress, [[1, 3, '12-22'], [2, 3, '12-22'], [3, 3, '12-22']]);

  const secondFolder = await saveFilesToDirectory(rootDir, '12-22', batch);
  assert.equal(secondFolder, '12-22-2');
  assert.deepEqual([...dirs.get('12-22-2').files.keys()], ['12-22-1.png', '12-22-2.png', '12-22-3.png']);
});

test('drawPage renders 2K resolution (2160 × 2880 px) when outputScale is 2', (t) => {
  const mockContext = {
    save() {}, restore() {}, scale() {}, fillRect() {}, strokeRect() {},
    beginPath() {}, closePath() {}, rect() {}, moveTo() {}, lineTo() {},
    arcTo() {}, clip() {}, fill() {}, stroke() {}, drawImage() {}, fillText() {},
    measureText(text) { return { width: text.length * 20 }; },
  };
  const previousDocument = globalThis.document;
  globalThis.document = {
    createElement() {
      return { width: 0, height: 0, getContext: () => mockContext };
    },
  };
  t.after(() => { globalThis.document = previousDocument; });

  const settings = createDefaultSettings({ outputScale: 2, firstPageHeader: false, footerEnabled: false });
  const pages = layoutArticle('测试 2K 导出分辨率', settings, measure);
  const canvas = drawPage(pages[0], settings, null, 1);
  assert.equal(canvas.width, 2160);
  assert.equal(canvas.height, 2880);
});





