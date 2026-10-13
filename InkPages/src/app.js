import { createDefaultSettings, layoutArticle } from './layout.js';
import { drawPage, makeCanvasMeasurer } from './render.js';
import { presets, sampleText } from './presets.js';
import { readDraft } from './draftStorage.js';
import { loadProject, saveProject, stageProject, validateProject, fileToDataUrl, decodeImage } from './documentStore.js';
import { createEditorHistory } from './editorHistory.js';
import { captureEditorViewport, restoreEditorViewport } from './editorViewport.js';
import { wrapBoldSelection, applyBulletList, toggleQuoteSelection, toggleHeadingSelection, insertImageReference, extractReferencedImageIds, removeImageReference } from './editorActions.js';
import { readSettingControlValue } from './settingsControls.js';
import { makeZip, canvasBlob, downloadBlob } from './zip.js';

const $ = id => document.getElementById(id);
const editor=$('articleText'), panel=document.querySelector('.editor-panel');
const controls=[...document.querySelectorAll('[data-setting]')];
const defaults=createDefaultSettings({
  ...presets[0],articleTitle:'把想法写下来，让内容生长',
  fontFamily:'"XHS Reference Serif", "Noto Serif SC", SimSun, serif',
  titleHeaderEnabled:true,authorHeaderEnabled:false,
  authorName:'你的名字',authorDate:new Date().toLocaleDateString('zh-CN',{month:'2-digit',day:'2-digit'}),
  titleLetterSpacing:1,titleFontSize:64,titleLineHeight:82,
  fontSize:43,lineHeight:72,paragraphGap:44,outputScale:1,presetId:'paper',
});
const state={settings:{...defaults},images:{},avatar:null,pages:[],page:0,history:null,zoom:null,renderTimer:null,saveTimer:null,saveQueue:Promise.resolve(),generation:0,typingTimer:null,typingGroup:null,composing:false,exporting:false,pendingProject:null,observer:null,toastTimer:null,documentEpoch:0,ready:false,saveBlocked:false,recoveryProject:null};
function toast(message,error=false) {
  clearTimeout(state.toastTimer);
  $('toast').textContent=message;$('toast').hidden=false;$('toast').classList.toggle('error',error);
  state.toastTimer=setTimeout(()=>$('toast').hidden=true,error?6000:3500);
}
function saveLabel(message,error=false) {
  $('saveState').replaceChildren();
  const dot=document.createElement('span');dot.className='save-dot';
  $('saveState').append(dot,document.createTextNode(message));$('saveState').classList.toggle('error',error);
}
function cleanSettings(raw={}) {
  const next={...defaults};
  for (const control of controls) {
    const key=control.dataset.setting;
    if (raw[key]===undefined) continue;
    if (control.type==='range') {
      const n=Number(raw[key]);
      if (Number.isFinite(n)) next[key]=Math.min(Number(control.max),Math.max(Number(control.min),n));
    } else if (control.type==='checkbox') next[key]=raw[key]===true;
    else if (control.type==='color') {
      if (/^#[0-9a-f]{6}$/i.test(raw[key])) next[key]=raw[key];
    } else if (control.tagName==='SELECT') {
      if ([...control.options].some(o=>o.value===raw[key])) next[key]=raw[key];
    } else if (typeof raw[key]==='string') next[key]=raw[key].slice(0,Number(control.maxLength)>0?control.maxLength:80);
  }
  for (const key of ['footerLineColor','footerTextColor','codeBackgroundColor','codeBorderColor','codeTextColor']) {
    if (/^#[0-9a-f]{6}$/i.test(raw[key])) next[key]=raw[key];
  }
  next.presetId=presets.some(p=>p.id===raw.presetId)?raw.presetId:null;
  next.outputScale=Number(raw.outputScale)>1?4/3:1;
  return next;
}
function syncControls() {
  for (const control of controls) {
    const value=state.settings[control.dataset.setting];
    if (control.type==='checkbox') control.checked=Boolean(value);else control.value=value;
    const output=document.querySelector('[data-output="'+control.dataset.setting+'"]');
    if (output) output.textContent=value;
  }
  $('sizePreset').value=state.settings.outputScale>1?'1440':'1080';
  $('backgroundHex').textContent=state.settings.backgroundColor.toUpperCase();
  $('textHex').textContent=state.settings.textColor.toUpperCase();
  for(const button of document.querySelectorAll('.preset')) button.setAttribute('aria-pressed',String(button.dataset.preset===state.settings.presetId));
  $('avatarRemoveButton').hidden=!state.avatar;
  $('avatarSelectButton').textContent=state.avatar?'更换头像':'选择头像';
  $('avatarStatus').textContent=state.avatar?state.avatar.name:'未上传，使用默认头像';
  $('avatarPreview').replaceChildren();
  if(state.avatar){const img=document.createElement('img');img.src=state.avatar.dataUrl;img.alt='作者头像';$('avatarPreview').append(img);}
  else $('avatarPreview').textContent=(state.settings.authorName || '文').slice(0,1);
}
function projectSnapshot() {
  return {version:1,updatedAt:Date.now(),text:editor.value,settings:{...state.settings},
    images:extractReferencedImageIds(editor.value).map(id=>state.images[id]).filter(Boolean).map(({id,name,dataUrl})=>({id,name,dataUrl})),
    avatar:state.avatar?{name:state.avatar.name,dataUrl:state.avatar.dataUrl}:null};
}
function queueSave() {
  if(!state.ready || state.saveBlocked)return state.saveQueue;
  clearTimeout(state.saveTimer);
  const generation=++state.generation;
  const project=projectSnapshot();
  state.saveQueue=state.saveQueue.then(async()=>{
    const ok=await saveProject(project);
    if(generation===state.generation) saveLabel(ok?'草稿已保存':'保存失败，请下载项目备份',!ok);
  }).catch(()=>saveLabel('保存失败，请下载项目备份',true));
  return state.saveQueue;
}
function changed() {
  if(!state.ready || state.saveBlocked)return;
  stageProject(projectSnapshot());
  saveLabel('正在保存…');clearTimeout(state.saveTimer);
  state.saveTimer=setTimeout(queueSave,250);
  clearTimeout(state.renderTimer);state.renderTimer=setTimeout(render,140);
}
function effectiveSettings(outputScale=1) {
  return {...state.settings,outputScale,width:1080,height:1440,accentColor:state.settings.pageNumberColor,
    marginBottom:state.settings.footerHeight,
    titleLineHeight:Math.round(state.settings.titleFontSize*1.3),
    lineHeight:Math.max(state.settings.fontSize+10,state.settings.lineHeight),
    images:state.images};
}
function syncHistory() {
  $('undoButton').disabled=!state.history?.canUndo();$('redoButton').disabled=!state.history?.canRedo();
}
function record(group=null) {state.history.record({value:editor.value,selectionStart:editor.selectionStart,selectionEnd:editor.selectionEnd},{group});syncHistory();}
function endGroup() {clearTimeout(state.typingTimer);state.typingGroup=null;}
function typingGroup() {if(!state.typingGroup)state.typingGroup='typing-'+Date.now();clearTimeout(state.typingTimer);state.typingTimer=setTimeout(endGroup,650);return state.typingGroup;}
function applyEdit(result) {
  if(result.value.length>100000)return toast('正文最多支持 10 万字符',true);
  const viewport=captureEditorViewport(editor,panel);
  endGroup();editor.value=result.value;editor.focus({preventScroll:true});editor.setSelectionRange(result.selectionStart,result.selectionEnd);
  record();changed();
  restoreEditorViewport(editor,panel,{...viewport,active:true,selectionStart:result.selectionStart,selectionEnd:result.selectionEnd});
}
function historyMove(direction) {
  endGroup();const snapshot=state.history[direction]();if(!snapshot)return;
  const viewport=captureEditorViewport(editor,panel);editor.value=snapshot.value;
  restoreEditorViewport(editor,panel,{...viewport,...snapshot,active:true});syncHistory();changed();
}
function resizePreview() {
  const stage=$('canvasStage');
  if(!stage.clientWidth || !stage.clientHeight)return;
  const fit=Math.max(60,Math.min(stage.clientWidth-56,(stage.clientHeight-34)*.75));
  const width=state.zoom===null?fit:1080*state.zoom;
  $('preview').style.width=width+'px';
  $('zoomFit').textContent=state.zoom===null?'自适应':Math.round(state.zoom*100)+'%';
}
function showPage(page,scroll=false) {
  if(!state.pages.length)return;
  state.page=Math.max(0,Math.min(page,state.pages.length-1));
  const canvas=drawPage(state.pages[state.page],effectiveSettings(),state.avatar?.image,state.pages.length);
  canvas.setAttribute('aria-label','第 '+(state.page+1)+' 张图文卡片');canvas.setAttribute('role','img');
  const previous=$('preview').querySelector('canvas');
  $('preview').replaceChildren(canvas);
  if(previous)previous.width=0;
  $('pageIndicator').textContent='第 '+(state.page+1)+' 页 / 共 '+state.pages.length+' 页';
  $('prevPage').disabled=state.page===0;$('nextPage').disabled=state.page===state.pages.length-1;
  for(const button of $('filmstrip').children)button.setAttribute('aria-current',Number(button.dataset.page)===state.page?'page':'false');
  if(scroll)$('filmstrip').children[state.page]?.scrollIntoView({block:'nearest',inline:'nearest'});
  resizePreview();
}
function render() {
  clearTimeout(state.renderTimer);
  const settings=effectiveSettings();
  state.pages=layoutArticle(editor.value,settings,makeCanvasMeasurer(settings));
  $('wordCount').textContent=Array.from(editor.value.replace(/\[\[(?:图片|image):[^\]]+\]\]/g,'').replace(/[\s#>*`]/g,'')).length+' 字';
  $('pageCount').textContent=state.pages.length+' 张卡片';
  const width=Math.round(1080*state.settings.outputScale);
  $('canvasDimensions').textContent=width+' × '+Math.round(width*4/3)+' px';
  state.observer?.disconnect();$('filmstrip').replaceChildren();
  state.observer=new IntersectionObserver(entries=>{
    for(const entry of entries){
      if(!entry.isIntersecting)continue;
      const button=entry.target;state.observer.unobserve(button);
      const i=Number(button.dataset.page),thumb=button.querySelector('canvas');
      const source=drawPage(state.pages[i],settings,state.avatar?.image,state.pages.length);
      thumb.getContext('2d').drawImage(source,0,0,thumb.width,thumb.height);source.width=0;
    }
  },{root:$('filmstrip'),rootMargin:'100px'});
  for(const [i] of state.pages.entries()){
    const button=document.createElement('button');button.className='page-thumb';button.dataset.page=i;
    button.setAttribute('aria-label','预览第 '+(i+1)+' 页');
    const canvas=document.createElement('canvas');canvas.width=112;canvas.height=149;canvas.setAttribute('aria-hidden','true');
    const label=document.createElement('span');label.textContent=String(i+1).padStart(2,'0');
    button.append(canvas,label);button.addEventListener('click',()=>showPage(i));
    $('filmstrip').append(button);state.observer.observe(button);
  }
  showPage(state.page);
  renderImages();
  syncHistory();
}
function renderImages() {
  $('imageList').replaceChildren();
  for(const id of extractReferencedImageIds(editor.value)){
    const info=state.images[id],item=document.createElement('div');item.className='image-item';
    if(info?.image){const img=document.createElement('img');img.src=info.dataUrl;img.alt=info.name;img.className='image-thumb';item.append(img);}
    const detail=document.createElement('div');detail.className='image-info';
    const name=document.createElement('div');name.className='image-name';name.textContent=info?.name||'图片缺失：'+id;
    const meta=document.createElement('div');meta.className='image-meta';meta.textContent=info?.image?info.width+' × '+info.height:'图片无法读取，原数据已保留，请备份后重新插入';
    detail.append(name,meta);item.append(detail);
    const remove=document.createElement('button');remove.className='image-delete';remove.textContent='×';remove.setAttribute('aria-label','删除 '+(info?.name||id));
    remove.disabled=!state.ready || state.saveBlocked;
    remove.addEventListener('click',()=>{const value=removeImageReference(editor.value,id);const selection=Math.min(editor.selectionStart,value.length);applyEdit({value,selectionStart:selection,selectionEnd:selection});toast('图片已移除，可撤销恢复');});
    item.append(remove);$('imageList').append(item);
  }
}
function insertText(marker,selectedStart=marker.length,selectedEnd=selectedStart) {
  const start=editor.selectionStart,end=editor.selectionEnd;
  applyEdit({value:editor.value.slice(0,start)+marker+editor.value.slice(end),selectionStart:start+selectedStart,selectionEnd:start+selectedEnd});
}
async function hydrateProject(project,tolerant=false) {
  const images={};let missing=0;
  for(const info of project.images||[]){
    try { const image=await decodeImage(info.dataUrl);images[info.id]={...info,image,width:image.naturalWidth,height:image.naturalHeight}; }
    catch(error) { if(!tolerant)throw error;missing+=1;images[info.id]={...info,image:null,width:0,height:0}; }
  }
  let avatar=null;
  if(project.avatar) {
    try { avatar={...project.avatar,image:await decodeImage(project.avatar.dataUrl)}; }
    catch(error) { if(!tolerant)throw error;missing+=1;avatar={...project.avatar,image:null}; }
  }
  return {project,images,avatar,missing};
}
function enableEditing(enabled) {
  editor.disabled=!enabled;
  for(const control of controls)control.disabled=!enabled;
  for(const control of document.querySelectorAll('.text-tools button,.preset'))control.disabled=!enabled;
  for(const id of ['sizePreset','avatarSelectButton','avatarRemoveButton','resetLayout'])$(id).disabled=!enabled;
}
function applyProject({project,images,avatar,missing=0}) {
  state.ready=true;state.saveBlocked=false;state.recoveryProject=null;enableEditing(true);
  state.documentEpoch+=1;state.images=images;state.avatar=avatar;
  state.settings=cleanSettings(project.settings);editor.value=project.text;state.page=0;state.zoom=null;
  editor.setSelectionRange(0,0);state.history=createEditorHistory({value:editor.value});
  endGroup();syncControls();render();stageProject(projectSnapshot());queueSave();
  if(missing)toast('有 '+missing+' 张图片无法读取，正文和原始图片数据已保留。请先备份，再重新插图。',true);
}
function backup() {
  const source=state.recoveryProject??projectSnapshot();
  const content=typeof source==='string'?source:JSON.stringify(source,null,2);
  downloadBlob(new Blob([content],{type:'application/json'}),filename()+'-'+(state.recoveryProject?'原始草稿':'项目')+'.json');
  toast('项目备份已开始下载，包含正文、样式和图片');
}
function filename() {return (state.settings.articleTitle||'我的图文').replace(/[\\/:*?"<>|\r\n]/g,'').trim().slice(0,36)||'我的图文';}
function requestReplace(project,title) {
  state.pendingProject=project;$('replaceTitle').textContent=title;$('replaceMessage').textContent='此操作会替换当前作品。建议先下载项目备份，保留正文、图片和样式。';
  $('confirmReplace').textContent='确认'+title;$('replaceDialog').showModal();
}
function openExport() {
  render();$('exportSummary').textContent=state.pages.length+' 张卡片 · '+$('canvasDimensions').textContent+' · 高清 PNG';
  $('exportCurrentLabel').textContent='保存第 '+(state.page+1)+' 张卡片';$('exportProgress').textContent='';$('exportDialog').showModal();
}
async function exportImages(all) {
  if(state.exporting)return;
  state.exporting=true;$('exportAll').disabled=true;$('exportCurrent').disabled=true;
  try{
    await document.fonts.load('400 43px "XHS Reference Serif"');
    await document.fonts.load('800 64px "XHS Reference Serif"');
    await document.fonts.ready;
    render();
    const settings=effectiveSettings(state.settings.outputScale),pages=[...state.pages],avatar=state.avatar?.image,prefix=filename();
    if(all && pages.length>200)throw new Error('超过 200 张卡片，请分成多个作品后导出');
    const selected=all?pages:[pages[state.page]],files=[];
    for(const [i,page] of selected.entries()){
      $('exportProgress').textContent='正在生成 '+(i+1)+' / '+selected.length+' 张图片…';
      await new Promise(resolve=>requestAnimationFrame(resolve));
      const canvas=drawPage(page,settings,avatar,pages.length);
      const blob=await canvasBlob(canvas);canvas.width=0;
      files.push({name:prefix+'-'+String(page.index+1).padStart(2,'0')+'.png',blob});
    }
    if(all){$('exportProgress').textContent='正在打包 ZIP…';downloadBlob(await makeZip(files),prefix+'-全部卡片.zip');}
    else downloadBlob(files[0].blob,files[0].name);
    $('exportProgress').textContent='已发起下载：'+selected.length+' 张卡片。请在浏览器下载列表查看。';toast(all?'全部卡片已打包，开始下载 ZIP':'当前卡片 PNG 已开始下载');
  }catch(error){$('exportProgress').textContent=error.message||'导出失败，请重试';toast(error.message||'导出失败，请重试',true);}
  finally{state.exporting=false;$('exportAll').disabled=false;$('exportCurrent').disabled=false;}
}
for(const preset of presets){
  const button=document.createElement('button');button.className='preset';button.dataset.preset=preset.id;button.setAttribute('aria-label',preset.name);button.title=preset.description;
  const sample=document.createElement('div');sample.className='preset-sample';sample.style.background=preset.backgroundColor;sample.style.color=preset.textColor;
  const text=document.createElement('strong');text.textContent='字里';sample.append(text);
  for(let i=0;i<2;i++){const line=document.createElement('div');line.className='preset-line'+(i?' short':'');sample.append(line);}
  const label=document.createElement('span');label.className='preset-name';label.textContent=preset.name;
  const selected=document.createElement('span');selected.className='preset-selected';selected.textContent='✓';
  button.append(sample,label,selected);$('presetGrid').append(button);
  button.addEventListener('click',()=>{
    const {id,name,description,...colors}=preset;Object.assign(state.settings,colors,{presetId:id});syncControls();changed();
  });
}
for(const control of controls){
  control.addEventListener('input',()=>{
    const key=control.dataset.setting;state.settings[key]=readSettingControlValue(state.settings[key],control);
    if(control.type==='color')state.settings.presetId=null;
    syncControls();changed();
  });
}
editor.addEventListener('compositionstart',()=>{state.composing=true;});
editor.addEventListener('compositionend',()=>{state.composing=false;record(typingGroup());changed();});
editor.addEventListener('input',event=>{if(!event.isComposing && !state.composing){record(typingGroup());changed();}});
for(const button of document.querySelectorAll('.text-tools button'))button.addEventListener('mousedown',e=>e.preventDefault());
$('undoButton').onclick=()=>historyMove('undo');$('redoButton').onclick=()=>historyMove('redo');
$('boldButton').onclick=()=>applyEdit(wrapBoldSelection(editor.value,editor.selectionStart,editor.selectionEnd));
$('bulletButton').onclick=()=>applyEdit(applyBulletList(editor.value,editor.selectionStart,editor.selectionEnd));
$('quoteButton').onclick=()=>applyEdit(toggleQuoteSelection(editor.value,editor.selectionStart,editor.selectionEnd));
$('headingButton').onclick=()=>applyEdit(toggleHeadingSelection(editor.value,editor.selectionStart,editor.selectionEnd));
$('pageBreakButton').onclick=()=>insertText('\n\n[[换页]]\n\n');
$('codeButton').onclick=()=>{
  const prefix='\n\n```js\n',placeholder='// 在这里写代码';
  insertText(prefix+placeholder+'\n```\n\n',prefix.length,prefix.length+placeholder.length);
};
let uploadSelection=null;
$('imageButton').onclick=()=>{if(extractReferencedImageIds(editor.value).length>=100)return toast('每个项目最多 100 张图片，请拆分作品',true);uploadSelection={start:editor.selectionStart,end:editor.selectionEnd,value:editor.value,epoch:state.documentEpoch};$('inlineImageInput').click();};
$('inlineImageInput').onchange=async()=>{
  const file=$('inlineImageInput').files?.[0];if(!file)return;
  const selection=uploadSelection;const epoch=state.documentEpoch;$('imageButton').disabled=true;
  try{
    const dataUrl=await fileToDataUrl(file),image=await decodeImage(dataUrl);
    if(epoch!==state.documentEpoch)return;
    const id='img-'+Date.now().toString(36)+'-'+Math.random().toString(36).slice(2,7);
    const start=selection?.value===editor.value?selection.start:editor.selectionStart,end=selection?.value===editor.value?selection.end:editor.selectionEnd;
    const result=insertImageReference(editor.value,id,start,end),info={id,name:file.name,dataUrl,image,width:image.naturalWidth,height:image.naturalHeight};
    const candidate=projectSnapshot();candidate.text=result.value;candidate.images.push({id,name:file.name,dataUrl});validateProject(candidate);
    state.images[id]=info;applyEdit(result);toast('图片已插入，正在保存草稿');
  }catch(error){toast(error.message,true);}finally{$('inlineImageInput').value='';$('imageButton').disabled=false;}
};
$('avatarSelectButton').onclick=()=>$('avatarInput').click();
$('avatarInput').onchange=async()=>{
  const file=$('avatarInput').files?.[0];if(!file)return;const epoch=state.documentEpoch;$('avatarSelectButton').disabled=true;
  try{const dataUrl=await fileToDataUrl(file),image=await decodeImage(dataUrl);if(epoch!==state.documentEpoch)return;const candidate=projectSnapshot();candidate.avatar={name:file.name,dataUrl};validateProject(candidate);state.avatar={name:file.name,dataUrl,image};syncControls();changed();toast('头像已更新');}
  catch(error){toast(error.message,true);}finally{$('avatarInput').value='';$('avatarSelectButton').disabled=false;}
};
$('avatarRemoveButton').onclick=()=>{state.avatar=null;syncControls();changed();toast('头像已移除');};
$('importButton').onclick=()=>$('importInput').click();
$('importInput').onchange=async()=>{
  const file=$('importInput').files?.[0];if(!file)return;
  try{
    if(file.size>60*1024*1024)throw new Error('项目文件过大，请选择小于 60 MB 的文件');
    const content=await file.text();
    if(file.name.toLowerCase().endsWith('.json')){const project=validateProject(JSON.parse(content));requestReplace(await hydrateProject(project),'导入项目');}
    else {if(content.length>100000)throw new Error('正文最多支持 10 万字符');requestReplace(await hydrateProject({version:1,text:content,settings:{...state.settings,articleTitle:file.name.replace(/\.(txt|md)$/i,'')},images:[],avatar:state.avatar?{name:state.avatar.name,dataUrl:state.avatar.dataUrl}:null}),'导入正文');}
  }catch(error){toast(error instanceof SyntaxError?'文件内容不是有效的项目 JSON':error.message,true);}
  finally{$('importInput').value='';}
};
$('newButton').onclick=()=>requestReplace({project:{version:1,text:'',settings:{...defaults,articleTitle:'',authorName:state.settings.authorName,authorDate:state.settings.authorDate},images:[],avatar:null},images:{},avatar:null},'新建图文');
$('confirmReplace').onclick=()=>{const project=state.pendingProject;if(!project)return;applyProject(project);state.pendingProject=null;$('replaceDialog').close();toast('作品已更新');};
$('backupBeforeReplace').onclick=backup;$('backupButton').onclick=backup;
$('prevPage').onclick=()=>showPage(state.page-1,true);$('nextPage').onclick=()=>showPage(state.page+1,true);
$('zoomOut').onclick=()=>{state.zoom=Math.max(.1,(state.zoom??$('preview').clientWidth/1080)-.05);resizePreview();};
$('zoomIn').onclick=()=>{state.zoom=Math.min(1.5,(state.zoom??$('preview').clientWidth/1080)+.05);resizePreview();};
$('zoomFit').onclick=()=>{state.zoom=null;resizePreview();};
$('sizePreset').onchange=()=>{state.settings.outputScale=Number($('sizePreset').value)/1080;changed();};
$('resetLayout').onclick=()=>{for(const key of ['fontSize','fontWeight','lineHeight','paragraphGap','titleFontSize','titleLetterSpacing','marginTop','marginLeft','marginRight'])state.settings[key]=defaults[key];syncControls();changed();toast('已恢复默认字号、间距和留白');};
for(const button of document.querySelectorAll('[data-tab]')){
  button.onclick=()=>{
    for(const tab of document.querySelectorAll('[data-tab]')){const active=tab===button;tab.setAttribute('aria-selected',String(active));$('tab-'+tab.dataset.tab).hidden=!active;}
    document.querySelector('.settings-scroll').scrollTop=0;
  };
}
for(const button of document.querySelectorAll('[data-mobile]'))button.onclick=()=>{document.querySelector('.app').dataset.mobileView=button.dataset.mobile;for(const tab of document.querySelectorAll('[data-mobile]'))tab.classList.toggle('active',tab===button);requestAnimationFrame(resizePreview);};
$('helpButton').onclick=()=>$('helpDialog').showModal();$('exportButton').onclick=openExport;
$('exportAll').onclick=()=>exportImages(true);$('exportCurrent').onclick=()=>exportImages(false);
for(const button of document.querySelectorAll('[data-close]'))button.onclick=()=>$(button.dataset.close).close();
for(const dialog of document.querySelectorAll('dialog'))dialog.addEventListener('click',e=>{if(e.target!==dialog)return;const r=dialog.getBoundingClientRect();if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)dialog.close();});
document.addEventListener('keydown',event=>{
  if(!(event.ctrlKey||event.metaKey)||event.isComposing)return;
  const key=event.key.toLowerCase();
  if(key==='s'){event.preventDefault();if(!$('exportDialog').open)openExport();return;}
  if(event.target!==editor)return;
  if(key==='z'){event.preventDefault();historyMove(event.shiftKey?'redo':'undo');}
  if(key==='y'){event.preventDefault();historyMove('redo');}
  if(key==='b'){event.preventDefault();$('boldButton').click();}
});
new ResizeObserver(resizePreview).observe($('canvasStage'));
document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='hidden')queueSave();});
window.addEventListener('pagehide',()=>{if(!state.ready || state.saveBlocked)return;stageProject(projectSnapshot());queueSave();});
enableEditing(false);
for(const id of ['newButton','importButton','backupButton','exportButton'])$(id).disabled=true;
try{
  const restored=await loadProject();
  if(restored){applyProject(await hydrateProject(restored,true));}
  else{
    let storage=null;try{storage=localStorage;}catch{}
    const text=readDraft(storage,'graphic-layout-article-draft',sampleText);
    applyProject({project:{version:1,text,settings:defaults,images:[],avatar:null},images:{},avatar:null});
    if(text!==sampleText)toast('已恢复旧版正文；原版未保存的图片需要重新插入');
  }
}catch(error){
  state.saveBlocked=true;state.recoveryProject=error.recoveryProject??null;
  editor.value=typeof error.recoveryProject?.text==='string'?error.recoveryProject.text:'';
  state.history=createEditorHistory({value:editor.value});syncControls();render();
  saveLabel('恢复失败，已暂停保存',true);toast('草稿无法恢复，原记录未被覆盖。请先下载原始备份，再新建或导入项目。',true);
}
finally{for(const id of ['newButton','importButton','backupButton','exportButton'])$(id).disabled=false;}
document.fonts.load('400 43px "XHS Reference Serif"').then(()=>document.fonts.load('800 64px "XHS Reference Serif"')).then(render).catch(()=>toast('内置字体暂时未加载，将使用系统字体',true));
