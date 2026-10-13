import test from 'node:test';
import assert from 'node:assert/strict';

test('project backups keep empty content, settings and image data', async () => {
  const { validateProject } = await import('../src/documentStore.js');
  const source = {version:1,text:'',settings:{fontSize:44},images:[{id:'img-1',name:'图片.png',dataUrl:'data:image/png;base64,aGVsbG8='}],avatar:null};
  assert.deepEqual(validateProject(JSON.parse(JSON.stringify(source))),source);
});
test('project import rejects malformed and unsafe image payloads', async () => {
  const { validateProject } = await import('../src/documentStore.js');
  for (const source of [{version:99,text:''},{version:1,text:42},{version:1,text:'',images:[{id:'bad',dataUrl:'https://example.com/image'}]}]) {
    assert.throws(()=>validateProject(source));
  }
});

test('projects reject image sets that cannot fit in a restorable backup', async () => {
  const { validateProject } = await import('../src/documentStore.js');
  const dataUrl='data:image/png;base64,'+'a'.repeat(18 * 1024 * 1024);
  assert.throws(()=>validateProject({version:1,text:'保留正文',images:[1,2,3].map(id=>({id:'img-'+id,dataUrl}))}),/50 MB/);
});

test('image budget leaves room for the maximum text and normal style edits', async () => {
  const { validateProject } = await import('../src/documentStore.js');
  const dataUrl='data:image/png;base64,'+'a'.repeat(17 * 1024 * 1024);
  assert.throws(()=>validateProject({version:1,text:'',images:[1,2,3].map(id=>({id:'img-'+id,dataUrl}))}),/49 MB/);
});

test('invalid saved projects are reported for recovery rather than treated as new', async () => {
  const store = await import('../src/documentStore.js');
  const previous=globalThis.localStorage;
  globalThis.localStorage={getItem:()=>JSON.stringify({version:1,text:'保留正文',images:[{id:'bad',dataUrl:'broken'}]})};
  try { await assert.rejects(store.loadProject(),error=>error.recoveryProject?.text==='保留正文'); }
  finally { globalThis.localStorage=previous; }
});
test('ZIP packages all files with valid local entries and central directory', async () => {
  const { makeZip } = await import('../src/zip.js');
  const blob=await makeZip([{name:'page-01.png',blob:new Blob(['first'])},{name:'page-02.png',blob:new Blob(['second'])}]);
  const bytes=new Uint8Array(await blob.arrayBuffer());
  const view=new DataView(bytes.buffer);
  assert.equal(view.getUint32(0,true),0x04034b50);
  assert.equal(view.getUint32(bytes.length-22,true),0x06054b50);
  assert.equal(view.getUint16(bytes.length-12,true),2);
  assert.ok(new TextDecoder().decode(bytes).includes('page-02.png'));
});
