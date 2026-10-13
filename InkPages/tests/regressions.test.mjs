import test from 'node:test';
import assert from 'node:assert/strict';
import { readDraft } from '../src/draftStorage.js';
import { createEditorHistory } from '../src/editorHistory.js';
import { layoutArticle, createDefaultSettings } from '../src/layout.js';

test('an intentionally empty draft stays empty after reload', () => {
  assert.equal(readDraft({ getItem: () => '' }, 'draft', '示例'), '');
});
test('undo and redo restore edits and a new edit clears the redo branch', () => {
  const history = createEditorHistory({value:'A'});
  history.record({value:'AB'});
  history.record({value:'ABC'});
  assert.equal(history.undo().value, 'AB');
  assert.equal(history.redo?.().value, 'ABC');
  history.undo();
  history.record({value:'ABD'});
  assert.equal(history.canRedo?.(), false);
});
test('heading lines reserve the accent bar and inset inside the card', () => {
  const settings = createDefaultSettings({width:500,marginLeft:50,marginRight:50,headingFontSize:40});
  const measure = (text,style) => Array.from(text).length * style.fontSize;
  const pages = layoutArticle('# 十个字符刚好触碰边界啊', settings, measure);
  for (const block of pages.flatMap(p=>p.blocks)) {
    assert.ok(block.x + measure(block.text,block) <= settings.width-settings.marginRight);
  }
});
test('the heading toolbar creates a heading beside adjacent body lines', async () => {
  const { toggleHeadingSelection } = await import('../src/editorActions.js');
  const { parseArticleBlocks } = await import('../src/layout.js');
  const result=toggleHeadingSelection('小标题\n这是一段正文',1,1);
  assert.equal(parseArticleBlocks(result.value)[0].type,'heading');
  assert.equal(parseArticleBlocks(result.value)[1].type,'text');
  assert.equal(toggleHeadingSelection(result.value,1,1).value,'小标题\n\n这是一段正文');
});
