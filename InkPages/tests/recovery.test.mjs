import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import * as layout from '../src/layout.js';
import * as actions from '../src/editorActions.js';
import * as history from '../src/editorHistory.js';
import * as viewport from '../src/editorViewport.js';
import * as controls from '../src/settingsControls.js';
import * as drafts from '../src/draftStorage.js';
import * as projects from '../src/documentStore.js';
import * as zip from '../src/zip.js';
import * as presets from '../src/presets.js';

function deferred() {
  let resolve;
  let reject;
  const promise = new Promise((yes, no) => { resolve = yes; reject = no; });
  return { promise, resolve, reject };
}

async function flush() {
  for (let i = 0; i < 12; i += 1) await Promise.resolve();
}

// Execute the real application startup and event handlers. Only the browser UI,
// image decoder and storage transport are replaced; saving decisions stay real.
async function appHarness({ project, loadError, decode } = {}) {
  const source = (await readFile(new URL('../src/app.js', import.meta.url), 'utf8'))
    .replace(/^import[\s\S]*?;[ \t]*\r?\n/gm, '');
  const ids = new Map();
  const created = [];
  const documentEvents = new Map();
  const windowEvents = new Map();
  const staged = [];
  const saved = [];
  const downloads = [];
  let timerId = 0;

  class Element {
    constructor(tagName = 'DIV') {
      this.tagName = tagName.toUpperCase();
      this.value = '';
      this.selectionStart = 0;
      this.selectionEnd = 0;
      this.dataset = {};
      this.style = {};
      this.children = [];
      this.attributes = {};
      this.events = new Map();
      this.clientWidth = 600;
      this.clientHeight = 600;
      this.classList = { toggle() {}, add() {}, remove() {} };
    }
    addEventListener(name, callback) {
      if (!this.events.has(name)) this.events.set(name, []);
      this.events.get(name).push(callback);
    }
    emit(name, event = {}) {
      for (const callback of this.events.get(name) || []) callback({ target: this, ...event });
    }
    append(...nodes) { this.children.push(...nodes); }
    replaceChildren(...nodes) { this.children = nodes; }
    setAttribute(name, value) { this.attributes[name] = String(value); }
    querySelector(selector) {
      return selector === 'canvas' ? this.children.find(child => child.tagName === 'CANVAS') || null : null;
    }
    setSelectionRange(start, end) { this.selectionStart = start; this.selectionEnd = end; }
    focus() { document.activeElement = this; }
    getContext() { return { drawImage() {} }; }
    scrollIntoView() {}
  }

  function element(id) {
    if (!ids.has(id)) ids.set(id, new Element());
    return ids.get(id);
  }
  const titleControl = element('articleTitle');
  titleControl.dataset.setting = 'articleTitle';
  titleControl.type = 'text';
  titleControl.maxLength = 80;
  const document = {
    visibilityState: 'visible',
    getElementById: element,
    createElement(tag) { const node = new Element(tag); created.push(node); return node; },
    createTextNode(text) { return { textContent: text }; },
    querySelector(selector) {
      if (selector.startsWith('[data-output=')) return null;
      return element(selector);
    },
    querySelectorAll(selector) {
      if (selector === '[data-setting]') return [titleControl];
      if (selector === '.preset') return created.filter(node => node.className === 'preset');
      return [];
    },
    addEventListener(name, callback) {
      if (!documentEvents.has(name)) documentEvents.set(name, []);
      documentEvents.get(name).push(callback);
    },
    fonts: { load: async () => {}, ready: Promise.resolve() },
  };
  const window = {
    addEventListener(name, callback) {
      if (!windowEvents.has(name)) windowEvents.set(name, []);
      windowEvents.get(name).push(callback);
    },
  };
  const dependencies = {
    ...layout, ...actions, ...history, ...viewport, ...controls,
    ...drafts, ...projects, ...zip, ...presets,
    document, window,
    loadProject: async () => { if (loadError) throw loadError; return project; },
    stageProject: snapshot => { staged.push(structuredClone(snapshot)); return true; },
    saveProject: async snapshot => { saved.push(structuredClone(snapshot)); return true; },
    downloadBlob: (blob, filename) => { downloads.push({ blob, filename }); },
    decodeImage: decode || (async () => ({ naturalWidth: 10, naturalHeight: 10 })),
    layoutArticle: () => [{ index: 0, blocks: [] }],
    drawPage: () => document.createElement('canvas'),
    makeCanvasMeasurer: () => () => 0,
    captureEditorViewport: () => ({}),
    restoreEditorViewport() {},
    ResizeObserver: class { observe() {} },
    IntersectionObserver: class { observe() {} unobserve() {} disconnect() {} },
    requestAnimationFrame() {},
    setTimeout: () => ++timerId,
    clearTimeout() {},
  };
  const launch = new Function(...Object.keys(dependencies), `return (async () => {\n${source}\n})();`);
  const initialized = launch(...Object.values(dependencies));
  await flush();
  return {
    initialized, staged, saved, downloads, element,
    pagehide() { for (const callback of windowEvents.get('pagehide') || []) callback({}); },
    hide() {
      document.visibilityState = 'hidden';
      for (const callback of documentEvents.get('visibilitychange') || []) callback({});
    },
  };
}

const imageData = 'data:image/png;base64,aGVsbG8=';
function imageProject() {
  return {
    version: 1, text: '原稿正文\n\n[[图片:img-1]]',
    settings: { articleTitle: '原稿标题' },
    images: [{ id: 'img-1', name: '原稿图片.png', dataUrl: imageData }],
    avatar: null,
  };
}

test('pagehide and visibilitychange cannot save an empty document while images are restoring', async () => {
  const image = deferred();
  const app = await appHarness({ project: imageProject(), decode: () => image.promise });
  assert.equal(app.element('articleText').disabled, true);
  app.pagehide();
  app.hide();
  await flush();
  assert.equal(app.staged.length, 0, 'pagehide must not replace the old local fallback');
  assert.equal(app.saved.length, 0, 'hidden tabs must not replace the IndexedDB draft');
  image.resolve({ naturalWidth: 10, naturalHeight: 10 });
  await app.initialized;
  await flush();
  assert.equal(app.element('articleText').value, imageProject().text);
});

test('a successfully restored document can save subsequent text edits normally', async () => {
  const app = await appHarness({ project: imageProject() });
  await app.initialized;
  await flush();
  const editor = app.element('articleText');
  assert.equal(editor.disabled, false);
  assert.equal(editor.value, imageProject().text);
  editor.value += '\n\n恢复后继续写作';
  editor.selectionStart = editor.value.length;
  editor.selectionEnd = editor.value.length;
  editor.emit('input', { isComposing: false });
  app.hide();
  await flush();
  assert.equal(app.staged.at(-1).text, editor.value);
  assert.equal(app.saved.at(-1).text, editor.value);
  assert.equal(app.saved.at(-1).images[0].dataUrl, imageData);
});

test('a failed image decode preserves the draft text and original image bytes', async () => {
  const app = await appHarness({ project: imageProject(), decode: async () => { throw new Error('图片解码失败'); } });
  await app.initialized;
  await flush();
  assert.equal(app.element('articleText').value, imageProject().text);
  for (const snapshot of [...app.staged, ...app.saved]) {
    assert.equal(snapshot.text, imageProject().text);
    assert.equal(snapshot.images[0].dataUrl, imageData);
  }
  app.element('backupButton').onclick();
  const backup = JSON.parse(await app.downloads.at(-1).blob.text());
  assert.equal(backup.text, imageProject().text);
  assert.equal(backup.images[0].dataUrl, imageData, 'failed image bytes must remain available for backup');
});

test('an unreadable saved project cannot be overwritten by fallback content or lifecycle saves', async () => {
  const rawProject = { ...imageProject(), version: 99 };
  const loadError = new Error('草稿项目无效');
  loadError.recoveryProject = rawProject;
  const app = await appHarness({ loadError });
  await app.initialized;
  assert.equal(app.element('articleText').disabled, true);
  app.pagehide();
  app.hide();
  await flush();
  assert.equal(app.staged.length, 0, 'recovery failure must preserve the original local draft');
  assert.equal(app.saved.length, 0, 'recovery failure must preserve the original IndexedDB draft');
  app.element('backupButton').onclick();
  assert.deepEqual(JSON.parse(await app.downloads.at(-1).blob.text()), rawProject);
});

test('typing into the code toolbar placeholder preserves the closing fence and surrounding body', async () => {
  const app = await appHarness({ project: imageProject() });
  await app.initialized;
  const editor = app.element('articleText');
  app.element('codeButton').onclick();
  const code = 'console.log("hi")';
  const changed = editor.value.slice(0, editor.selectionStart) + code + editor.value.slice(editor.selectionEnd);
  const blocks = layout.parseArticleBlocks(changed);
  assert.equal(blocks.find(block => block.type === 'code')?.code, code);
  assert.ok(blocks.some(block => block.type === 'text' && block.text === '原稿正文'));
  assert.ok(blocks.some(block => block.type === 'image' && block.id === 'img-1'));
});
