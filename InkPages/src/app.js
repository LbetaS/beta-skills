import { createDefaultSettings, layoutArticle, normalizeImageLayout, resolveImageLayout, normalizeCropRect, resolveImageSourceRect, fitCropToAspect, applyCropDrag } from './layout.js';
import { drawPage, makeCanvasMeasurer } from './render.js';
import { presets, defaultPresetId, sampleText } from './presets.js';
import { readDraft } from './draftStorage.js';
import { loadProject, saveProject, stageProject, validateProject, fileToDataUrl, decodeImage } from './documentStore.js';
import { createEditorHistory } from './editorHistory.js';
import { captureEditorViewport, restoreEditorViewport, resolveCanvasClickPage, resolveCanvasSwipePage } from './editorViewport.js';
import { wrapBoldSelection, applyBulletList, toggleQuoteSelection, toggleHeadingSelection, insertImageReference, extractReferencedImageIds, removeImageReference } from './editorActions.js';
import { readSettingControlValue } from './settingsControls.js';
import { canvasBlob, downloadBlob, formatExportImageName, formatExportFolderName, saveFilesToDirectory, downloadFilesSequentially } from './zip.js';

const $ = id => document.getElementById(id);
const editor=$('articleText'), panel=document.querySelector('.editor-panel');
const controls=[...document.querySelectorAll('[data-setting]')];
const SERIF_FONT_STACK='"XHS Reference Serif", "Noto Serif SC", "Source Han Serif SC", "Songti SC", SimSun, serif';
const SANS_FONT_STACK='-apple-system, BlinkMacSystemFont, "SF Pro Text", "Helvetica Neue", "Segoe UI", "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", sans-serif';
const KAITI_FONT_STACK='Baskerville, Georgia, "New York", KaiTi, STKaiti, "Kaiti SC", serif';
const defaultPreset=presets.find(p=>p.id===defaultPresetId)||presets[0];
const defaults=createDefaultSettings({
  ...defaultPreset,articleTitle:'把想法写下来，让内容生长',
  fontFamily:SERIF_FONT_STACK,latinFontFamily:'',
  titleHeaderEnabled:true,authorHeaderEnabled:false,
  authorName:'你的名字',authorDate:new Date().toLocaleDateString('zh-CN',{month:'2-digit',day:'2-digit'}),
  titleLetterSpacing:0,titleFontSize:64,titleLineHeight:82,
  fontSize:43,lineHeight:72,paragraphGap:44,outputScale:2,presetId:defaultPreset.id,
  imageFitMode:'keep',imageWidth:100,imageBleed:false,imageAlign:'center',
  imageAspect:'original',imageStyle:'clean',imageRadius:12,imageGap:44,
});
const state={settings:{...defaults},images:{},avatar:null,pages:[],page:0,selectedImageId:null,history:null,zoom:null,renderTimer:null,saveTimer:null,saveQueue:Promise.resolve(),generation:0,typingTimer:null,typingGroup:null,composing:false,exporting:false,pendingProject:null,observer:null,toastTimer:null,documentEpoch:0,ready:false,saveBlocked:false,recoveryProject:null};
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
function migrateFontFamily(value) {
  if (typeof value!=='string') return value;
  if (value.includes('Microsoft YaHei') && !value.includes('SF Pro')) return SANS_FONT_STACK;
  if (value.includes('KaiTi') && !value.includes('Baskerville')) return KAITI_FONT_STACK;
  if (value.includes('XHS Reference Serif')) return SERIF_FONT_STACK;
  return value;
}
function cleanSettings(raw={}) {
  const next={...defaults};
  for (const control of controls) {
    const key=control.dataset.setting;
    if (raw[key]===undefined) continue;
    const rawValue=key==='fontFamily'?migrateFontFamily(raw[key]):raw[key];
    if (control.type==='range') {
      const n=Number(rawValue);
      if (Number.isFinite(n)) next[key]=Math.min(Number(control.max),Math.max(Number(control.min),n));
    } else if (control.type==='checkbox') next[key]=rawValue===true;
    else if (control.type==='color') {
      if (/^#[0-9a-f]{6}$/i.test(rawValue)) next[key]=rawValue;
    } else if (control.tagName==='SELECT') {
      if ([...control.options].some(o=>o.value===rawValue)) next[key]=rawValue;
    } else if (typeof rawValue==='string') next[key]=rawValue.slice(0,Number(control.maxLength)>0?control.maxLength:80);
  }
  for (const key of ['footerLineColor','footerTextColor','codeBackgroundColor','codeBorderColor','codeTextColor']) {
    if (/^#[0-9a-f]{6}$/i.test(raw[key])) next[key]=raw[key];
  }
  if (raw.imageFitMode==='keep' || raw.imageFitMode==='fit') next.imageFitMode=raw.imageFitMode;
  if (raw.imageWidth!==undefined && Number.isFinite(Number(raw.imageWidth))) next.imageWidth=Math.min(100,Math.max(30,Math.round(Number(raw.imageWidth))));
  if (typeof raw.imageBleed==='boolean') next.imageBleed=raw.imageBleed;
  if (['left','center','right'].includes(raw.imageAlign)) next.imageAlign=raw.imageAlign;
  if (['original','16:9','4:3','1:1','3:4'].includes(raw.imageAspect)) next.imageAspect=raw.imageAspect;
  if (['clean','border','shadow','card'].includes(raw.imageStyle)) next.imageStyle=raw.imageStyle;
  if (raw.imageRadius!==undefined && Number.isFinite(Number(raw.imageRadius))) next.imageRadius=Math.min(36,Math.max(0,Math.round(Number(raw.imageRadius))));
  if (raw.imageGap!==undefined && Number.isFinite(Number(raw.imageGap))) next.imageGap=Math.min(96,Math.max(12,Math.round(Number(raw.imageGap))));
  next.presetId=presets.some(p=>p.id===raw.presetId)?raw.presetId:null;
  if(next.presetId==='ink' && (
    (next.backgroundColor.toLowerCase()==='#161618' && next.textColor.toLowerCase()==='#f5f5f7') ||
    (next.backgroundColor.toLowerCase()==='#111111' && next.pageNumberColor.toLowerCase()==='#c4cec5' && next.quoteColor.toLowerCase()==='#c4cec5')
  )){
    const {id,name,description,...inkColors}=defaultPreset;
    Object.assign(next,inkColors);
  }
  const rawScale=Number(raw.outputScale);
  next.outputScale=raw.outputScale===undefined || !Number.isFinite(rawScale)?defaults.outputScale:rawScale>=1.8?2:rawScale>1.1?4/3:1;
  return next;
}
function syncControls() {
  for (const control of controls) {
    const key=control.dataset.setting;
    const value=state.settings[key];
    if (control.type==='checkbox') control.checked=Boolean(value);else control.value=value;
    const output=document.querySelector('[data-output="'+key+'"]');
    if (output) {
      if (key==='lineHeight') {
        const ratio=(Math.max(state.settings.fontSize+4,Number(value))/Math.max(1,state.settings.fontSize)).toFixed(2);
        output.textContent=ratio+'× · '+value+'px';
      } else {
        output.textContent=value;
      }
    }
  }
  const currentRatio=state.settings.lineHeight/Math.max(1,state.settings.fontSize);
  for(const button of document.querySelectorAll('[data-line-spacing]')) {
    const target=Number(button.dataset.lineSpacing);
    button.setAttribute('aria-pressed',String(Math.abs(currentRatio-target)<0.12));
  }
  $('sizePreset').value=state.settings.outputScale>=1.8?'2160':state.settings.outputScale>1.1?'1440':'1080';
  $('backgroundHex').textContent=state.settings.backgroundColor.toUpperCase();
  $('textHex').textContent=state.settings.textColor.toUpperCase();
  for(const button of document.querySelectorAll('.preset')) button.setAttribute('aria-pressed',String(button.dataset.preset===state.settings.presetId));
  $('avatarRemoveButton').hidden=!state.avatar;
  $('avatarSelectButton').textContent=state.avatar?'更换头像':'选择头像';
  $('avatarStatus').textContent=state.avatar?state.avatar.name:'未上传，使用默认头像';
  $('avatarPreview').replaceChildren();
  if(state.avatar){const img=document.createElement('img');img.src=state.avatar.dataUrl;img.alt='作者头像';$('avatarPreview').append(img);}
  else $('avatarPreview').textContent=(state.settings.authorName || '文').slice(0,1);
  syncImageControls();
}
function projectSnapshot() {
  return {version:1,updatedAt:Date.now(),text:editor.value,settings:{...state.settings},
    images:extractReferencedImageIds(editor.value).map(id=>state.images[id]).filter(Boolean).map(info=>{
      const layout=normalizeImageLayout(info.layout);
      return Object.keys(layout).length?{id:info.id,name:info.name,dataUrl:info.dataUrl,layout}:{id:info.id,name:info.name,dataUrl:info.dataUrl};
    }),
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
  const composedFont=state.settings.latinFontFamily
    ? state.settings.latinFontFamily+', '+state.settings.fontFamily
    : state.settings.fontFamily;
  return {...state.settings,fontFamily:composedFont,outputScale,width:1080,height:1440,accentColor:state.settings.pageNumberColor,
    marginBottom:state.settings.footerHeight,
    titleLineHeight:Math.max(state.settings.titleFontSize+6,state.settings.titleLineHeight),
    lineHeight:Math.max(state.settings.fontSize+4,state.settings.lineHeight),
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
const alignLabels={left:'左对齐',center:'居中',right:'右对齐'};
const styleLabels={clean:'极简',border:'描边',shadow:'投影',card:'画框'};
function switchSettingsTab(tabName) {
  for(const tab of document.querySelectorAll('[data-tab]')){
    const active=tab.dataset.tab===tabName;
    tab.setAttribute('aria-selected',String(active));
    $('tab-'+tab.dataset.tab).hidden=!active;
  }
  document.querySelector('.settings-scroll').scrollTop=0;
}
function findImagePage(imageId) {
  if(!imageId)return -1;
  return state.pages.findIndex(page=>page.blocks.some(block=>block.type==='image' && block.id===imageId));
}
function formatImageSummary(layout) {
  const parts=[];
  parts.push(layout.bleed?'通栏':(layout.widthPercent??100)+'%');
  if(!layout.bleed && layout.align && layout.align!=='center')parts.push(alignLabels[layout.align]);
  if(layout.crop)parts.push('已裁剪');
  if(layout.aspect && layout.aspect!=='original')parts.push(layout.aspect);
  if(layout.style && layout.style!=='clean')parts.push(styleLabels[layout.style]);
  if(layout.fitMode==='fit')parts.push('自适应');
  return parts.join(' · ');
}
function syncImageControls() {
  const referencedIds=extractReferencedImageIds(editor.value);
  if(state.selectedImageId && (!state.images[state.selectedImageId] || !referencedIds.includes(state.selectedImageId))) {
    state.selectedImageId=null;
  }
  const selectedId=state.selectedImageId;
  const info=selectedId?state.images[selectedId]:null;
  const layout=resolveImageLayout(state.settings,info||{});
  const scopePreview=$('imageScopePreview');
  scopePreview.replaceChildren();
  if(info){
    if(info.image){const img=document.createElement('img');img.src=info.dataUrl;img.alt=info.name;scopePreview.append(img);}
    else scopePreview.textContent='图';
    const pageIndex=findImagePage(selectedId);
    const croppedRect=info.image && layout.crop?resolveImageSourceRect(info.width,info.height,layout.crop):null;
    const sizeText=!info.image?'图片未加载':croppedRect?croppedRect.sw+'×'+croppedRect.sh:info.width+'×'+info.height;
    $('imageScopeTitle').textContent=info.name||'已选图片';
    $('imageScopeSub').textContent=sizeText+(pageIndex>=0?' · P'+(pageIndex+1):'');
    $('imageBackGlobal').hidden=false;
    $('imageCropBar').hidden=!info.image;
    $('imageCropBtnLabel').textContent=layout.crop?'重新裁剪':'裁剪图片';
    $('imageClearCropBtn').hidden=!layout.crop;
    $('imageScopeActions').hidden=false;
    $('imageCaptionGroup').hidden=false;
    $('resetImageDefaults').hidden=true;
    if(document.activeElement!==$('imageCaptionInput'))$('imageCaptionInput').value=layout.caption||'';
  } else {
    scopePreview.innerHTML='<svg class="icon"><use href="#i-image"/></svg>';
    $('imageScopeTitle').textContent='全局图片样式';
    $('imageScopeSub').textContent=referencedIds.length?'应用于未单独调节的图片，点击画布或下方缩略图可单独精调':'应用于后续插入的图片，默认保持尺寸不自动缩减';
    $('imageBackGlobal').hidden=true;
    $('imageCropBar').hidden=true;
    $('imageScopeActions').hidden=true;
    $('imageCaptionGroup').hidden=true;
    $('resetImageDefaults').hidden=false;
  }
  const strip=$('imageChipStrip');
  strip.replaceChildren();
  for(const [index,id] of referencedIds.entries()){
    const itemInfo=state.images[id];
    const chip=document.createElement('button');
    chip.type='button';chip.className='image-chip';
    chip.setAttribute('aria-pressed',String(id===selectedId));
    if(itemInfo?.image){const img=document.createElement('img');img.src=itemInfo.dataUrl;img.alt='';chip.append(img);}
    const span=document.createElement('span');span.textContent=itemInfo?.name||('图 '+(index+1));
    chip.append(span);
    chip.addEventListener('click',()=>selectImage(id===selectedId?null:id,{jumpToPage:true,openTab:true}));
    strip.append(chip);
  }
  $('imageEmptyAction').hidden=referencedIds.length>0;
  for(const button of document.querySelectorAll('[data-image-fit]'))button.setAttribute('aria-pressed',String(button.dataset.imageFit===layout.fitMode));
  $('imageFitHint').textContent=layout.fitMode==='keep'?'放不下自动换页，不强行压缩':'剩余空间足够时自动缩小塞入当页';
  const activeSize=layout.bleed?'bleed':String(layout.widthPercent??100);
  for(const button of document.querySelectorAll('[data-image-size]'))button.setAttribute('aria-pressed',String(button.dataset.imageSize===activeSize));
  $('imageWidthInput').value=String(layout.widthPercent??100);
  $('imageWidthOutput').textContent=layout.bleed?'通栏':(layout.widthPercent??100)+'%';
  for(const button of document.querySelectorAll('[data-image-aspect]'))button.setAttribute('aria-pressed',String(button.dataset.imageAspect===layout.aspect));
  for(const button of document.querySelectorAll('[data-image-align]'))button.setAttribute('aria-pressed',String(button.dataset.imageAlign===layout.align));
  for(const button of document.querySelectorAll('[data-image-style]'))button.setAttribute('aria-pressed',String(button.dataset.imageStyle===layout.style));
  $('imageRadiusInput').value=String(layout.radius);
  $('imageRadiusInput').disabled=!state.ready || state.saveBlocked || layout.bleed;
  $('imageRadiusOutput').textContent=layout.bleed?'通栏无圆角':layout.radius+' px';
  $('imageGapInput').value=String(layout.gap);
  $('imageGapOutput').textContent=layout.gap+' px';
}
function updateImageLayout(patch,{immediate=true,followPage=true}={}) {
  if(!state.ready || state.saveBlocked)return;
  if(state.selectedImageId && state.images[state.selectedImageId]){
    const target=state.images[state.selectedImageId];
    const merged={...(target.layout||{}),...patch};
    if(patch.caption===''){delete merged.caption;}
    if(patch.crop===null){delete merged.crop;}
    const cleaned=normalizeImageLayout(merged);
    if(Object.keys(cleaned).length)target.layout=cleaned;else delete target.layout;
  } else {
    if(patch.fitMode!==undefined)state.settings.imageFitMode=patch.fitMode;
    if(patch.width!==undefined)state.settings.imageWidth=patch.width;
    if(patch.bleed!==undefined)state.settings.imageBleed=patch.bleed;
    if(patch.align!==undefined)state.settings.imageAlign=patch.align;
    if(patch.aspect!==undefined)state.settings.imageAspect=patch.aspect;
    if(patch.style!==undefined)state.settings.imageStyle=patch.style;
    if(patch.radius!==undefined)state.settings.imageRadius=patch.radius;
    if(patch.gap!==undefined)state.settings.imageGap=patch.gap;
  }
  syncImageControls();
  changed();
  if(immediate){
    render();
    if(followPage && state.selectedImageId){
      const nextPage=findImagePage(state.selectedImageId);
      if(nextPage!==-1 && nextPage!==state.page)showPage(nextPage,true);
    }
  }
}
const cropRatioMap={'16:9':16/9,'4:3':4/3,'1:1':1,'3:4':3/4};
const cropModalState={imageId:null,rect:{x:0,y:0,w:1,h:1},ratio:'free'};
function resolveCropModalAspect(info) {
  if(cropModalState.ratio==='free')return null;
  if(cropModalState.ratio==='original')return (info.width||1)/(info.height||1);
  return cropRatioMap[cropModalState.ratio]??null;
}
function syncCropSelectionUI() {
  const info=cropModalState.imageId?state.images[cropModalState.imageId]:null;
  const sel=$('cropSelection');
  const r=cropModalState.rect;
  sel.style.left=(r.x*100)+'%';
  sel.style.top=(r.y*100)+'%';
  sel.style.width=(r.w*100)+'%';
  sel.style.height=(r.h*100)+'%';
  for(const button of document.querySelectorAll('[data-crop-ratio]'))button.setAttribute('aria-pressed',String(button.dataset.cropRatio===cropModalState.ratio));
  if(info){
    const px=resolveImageSourceRect(info.width,info.height,r);
    $('cropDimensions').textContent='原图 '+info.width+' × '+info.height+' px · 裁剪区域 '+px.sw+' × '+px.sh+' px';
  }
}
function openCropDialog(imageId) {
  if(!state.ready || state.saveBlocked)return;
  const info=state.images[imageId];
  if(!info?.image)return;
  cropModalState.imageId=imageId;
  cropModalState.rect=info.layout?.crop?{...info.layout.crop}:{x:0,y:0,w:1,h:1};
  cropModalState.ratio='free';
  $('cropSourceImg').src=info.dataUrl;
  syncCropSelectionUI();
  $('cropDialog').showModal();
}
function selectImage(imageId,{jumpToPage=true,openTab=true,mobileSettings=false}={}) {
  state.selectedImageId=imageId && state.images[imageId]?imageId:null;
  if(state.selectedImageId && openTab){
    switchSettingsTab('image');
    if(mobileSettings){
      document.querySelector('.app').dataset.mobileView='settings';
      for(const tab of document.querySelectorAll('[data-mobile]'))tab.classList.toggle('active',tab.dataset.mobile==='settings');
    }
  }
  if(state.selectedImageId && jumpToPage){
    const targetPage=findImagePage(state.selectedImageId);
    if(targetPage!==-1 && targetPage!==state.page){showPage(targetPage,true);}
    else renderCanvasOverlay();
  } else {
    renderCanvasOverlay();
  }
  syncImageControls();
  renderImages();
}
function startImageDragResize(event,block,side,box) {
  if(!state.ready || state.saveBlocked)return;
  event.preventDefault();event.stopPropagation();
  const previewEl=$('preview');
  const previewWidth=previewEl.clientWidth || 360;
  const scale=1080/previewWidth;
  const availableWidth=Math.max(1,1080-state.settings.marginLeft-state.settings.marginRight);
  const startX=event.clientX;
  const startWidth=block.width;
  const align=block.align||'center';
  const multiplier=align==='center'?2:1;
  box.classList.add('resizing');
  let rafId=0,latestWidth=null;
  const applyWidth=()=>{
    rafId=0;
    if(latestWidth===null)return;
    updateImageLayout({bleed:false,width:latestWidth},{immediate:true,followPage:true});
  };
  const onMove=moveEvent=>{
    const dx=(moveEvent.clientX-startX)*scale;
    const delta=side==='right'?dx*multiplier:-dx*multiplier;
    const nextPercent=Math.min(100,Math.max(30,Math.round(((startWidth+delta)/availableWidth)*100)));
    if(nextPercent!==latestWidth){
      latestWidth=nextPercent;
      if(!rafId)rafId=requestAnimationFrame(applyWidth);
    }
  };
  const onUp=()=>{
    box.classList.remove('resizing');
    window.removeEventListener?.('pointermove',onMove);
    window.removeEventListener?.('pointerup',onUp);
    window.removeEventListener?.('pointercancel',onUp);
    if(rafId){cancelAnimationFrame(rafId);applyWidth();}
  };
  window.addEventListener('pointermove',onMove);
  window.addEventListener('pointerup',onUp);
  window.addEventListener('pointercancel',onUp);
}
let suppressPreviewClickUntil=0;
function renderCanvasOverlay() {
  const previewEl=$('preview');
  const canvas=previewEl.querySelector('canvas');
  if(!canvas || !state.pages[state.page])return;
  const overlay=document.createElement('div');
  overlay.className='canvas-image-overlay';
  const totalPages=state.pages.length;
  if(totalPages>1){
    for(const dir of ['prev','next']){
      const isPrev=dir==='prev';
      const targetPage=resolveCanvasClickPage(state.page,totalPages,isPrev?0.25:0.75);
      const nav=document.createElement('button');
      nav.type='button';
      nav.className='canvas-nav-edge '+dir;
      nav.disabled=targetPage===null;
      nav.setAttribute('aria-label',isPrev?'点击翻到上一页':'点击翻到下一页');
      if(targetPage!==null)nav.setAttribute('title',isPrev?'点击上一页 · 向左划上一页':'点击下一页 · 向右划下一页');
      const chevron=document.createElement('span');
      chevron.className='canvas-nav-chevron';
      chevron.innerHTML='<svg class="icon"><use href="#i-'+(isPrev?'left':'right')+'"/></svg>';
      nav.append(chevron);
      nav.addEventListener('click',e=>{
        e.stopPropagation();
        if(Date.now()<suppressPreviewClickUntil)return;
        if(targetPage!==null){
          if(state.selectedImageId)state.selectedImageId=null;
          showPage(targetPage,true);
          syncImageControls();
          renderImages();
        }
      });
      overlay.append(nav);
    }
  }
  const page=state.pages[state.page];
  for(const block of page.blocks){
    if(block.type!=='image')continue;
    const box=document.createElement('div');
    const selected=block.id===state.selectedImageId;
    box.className='canvas-image-box'+(selected?' selected':'');
    box.dataset.imageId=block.id;
    box.style.left=(block.x/1080*100)+'%';
    box.style.top=(block.y/1440*100)+'%';
    box.style.width=(block.width/1080*100)+'%';
    box.style.height=(block.height/1440*100)+'%';
    box.setAttribute('role','button');
    box.setAttribute('aria-label','调节图片 '+(state.images[block.id]?.name||block.id));
    const pill=document.createElement('span');
    pill.className='canvas-image-pill';
    const layout=resolveImageLayout(state.settings,state.images[block.id]||{});
    pill.textContent=selected?formatImageSummary(layout):'点击调节 · '+formatImageSummary(layout);
    box.append(pill);
    box.addEventListener('click',e=>{
      e.stopPropagation();
      if(Date.now()<suppressPreviewClickUntil)return;
      selectImage(block.id,{jumpToPage:false,openTab:true});
    });
    if(selected){
      if(state.images[block.id]?.image){
        const cropBtn=document.createElement('button');
        cropBtn.type='button';cropBtn.className='canvas-crop-btn';
        cropBtn.innerHTML='<svg class="icon"><use href="#i-crop"/></svg><span>裁剪</span>';
        cropBtn.setAttribute('aria-label','裁剪当前图片');
        cropBtn.addEventListener('click',e=>{e.stopPropagation();openCropDialog(block.id);});
        box.append(cropBtn);
      }
      for(const side of ['left','right']){
        const handle=document.createElement('div');
        handle.className='canvas-resize-handle '+side;
        handle.setAttribute('title','左右拖动自由调整图片宽度');
        handle.addEventListener('pointerdown',e=>startImageDragResize(e,block,side,box));
        handle.addEventListener('click',e=>e.stopPropagation());
        box.append(handle);
      }
    }
    overlay.append(box);
  }
  previewEl.replaceChildren(canvas,overlay);
}
function showPage(page,scroll=false) {
  if(!state.pages.length)return;
  state.page=Math.max(0,Math.min(page,state.pages.length-1));
  const canvas=drawPage(state.pages[state.page],effectiveSettings(),state.avatar?.image,state.pages.length);
  canvas.setAttribute('aria-label','第 '+(state.page+1)+' 张图文卡片');canvas.setAttribute('role','img');
  const previous=$('preview').querySelector('canvas');
  $('preview').replaceChildren(canvas);
  if(previous)previous.width=0;
  renderCanvasOverlay();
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
  syncImageControls();
  syncHistory();
}
function renderImages() {
  $('imageList').replaceChildren();
  for(const id of extractReferencedImageIds(editor.value)){
    const info=state.images[id],item=document.createElement('div');
    item.className='image-item'+(id===state.selectedImageId?' selected':'');
    if(info?.image){const img=document.createElement('img');img.src=info.dataUrl;img.alt=info.name;img.className='image-thumb';item.append(img);}
    const detail=document.createElement('div');detail.className='image-info';
    const name=document.createElement('div');name.className='image-name';name.textContent=info?.name||'图片缺失：'+id;
    const layout=resolveImageLayout(state.settings,info||{});
    const meta=document.createElement('div');meta.className='image-meta';
    meta.textContent=info?.image?info.width+' × '+info.height+' · '+formatImageSummary(layout):'图片无法读取，原数据已保留，请备份后重新插入';
    detail.append(name,meta);item.append(detail);
    if(info?.image){
      const editBtn=document.createElement('button');editBtn.type='button';editBtn.className='image-edit-btn';
      editBtn.textContent=id===state.selectedImageId?'调节中':'调节';
      editBtn.disabled=!state.ready || state.saveBlocked;
      editBtn.addEventListener('click',e=>{e.stopPropagation();selectImage(id,{jumpToPage:true,openTab:true,mobileSettings:true});});
      item.append(editBtn);
    }
    const remove=document.createElement('button');remove.className='image-delete';remove.textContent='×';remove.setAttribute('aria-label','删除 '+(info?.name||id));
    remove.disabled=!state.ready || state.saveBlocked;
    remove.addEventListener('click',e=>{e.stopPropagation();if(state.selectedImageId===id)state.selectedImageId=null;const value=removeImageReference(editor.value,id);const selection=Math.min(editor.selectionStart,value.length);applyEdit({value,selectionStart:selection,selectionEnd:selection});toast('图片已移除，可撤销恢复');});
    item.addEventListener('click',()=>{if(info?.image)selectImage(id,{jumpToPage:true,openTab:true});});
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
    const layout=normalizeImageLayout(info.layout);
    const base=Object.keys(layout).length?{...info,layout}:{...info};
    try { const image=await decodeImage(info.dataUrl);images[info.id]={...base,image,width:image.naturalWidth,height:image.naturalHeight}; }
    catch(error) { if(!tolerant)throw error;missing+=1;images[info.id]={...base,image:null,width:0,height:0}; }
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
  for(const control of document.querySelectorAll('.text-tools button,.preset,[data-line-spacing],#tab-image button,#tab-image input'))control.disabled=!enabled;
  for(const id of ['sizePreset','avatarSelectButton','avatarRemoveButton','resetLayout','resetImageDefaults','imageWidthInput','imageRadiusInput','imageGapInput','imageCaptionInput'])$(id).disabled=!enabled;
}
function applyProject({project,images,avatar,missing=0}) {
  state.ready=true;state.saveBlocked=false;state.recoveryProject=null;enableEditing(true);
  state.documentEpoch+=1;state.images=images;state.avatar=avatar;state.selectedImageId=null;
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
  render();
  const now=new Date(),folder=formatExportFolderName(now),currentName=formatExportImageName(state.page,now);
  $('exportSummary').textContent=state.pages.length+' 张图片 · '+$('canvasDimensions').textContent+' · 高清 PNG';
  $('exportAllLabel').textContent='创建文件夹 '+folder+'/，按 '+folder+'-1.png、2.png… 顺序保存';
  $('exportCurrentLabel').textContent='保存第 '+(state.page+1)+' 张（'+currentName+'）';
  $('exportProgress').textContent='';
  $('exportDialog').showModal();
}
async function exportImages(all) {
  if(state.exporting)return;
  state.exporting=true;$('exportAll').disabled=true;$('exportCurrent').disabled=true;
  try{
    let parentDir=null;
    if(all && typeof window.showDirectoryPicker==='function'){
      try{
        parentDir=await window.showDirectoryPicker({id:'inkpages-export',mode:'readwrite',startIn:'downloads'});
      }catch(pickerError){
        if(pickerError?.name==='AbortError'){
          $('exportProgress').textContent='已取消导出';
          return;
        }
        parentDir=null;
      }
    }
    try{
      await Promise.allSettled([
        document.fonts.load('400 43px "XHS Reference Serif"'),
        document.fonts.load('700 43px "XHS Reference Serif"'),
        document.fonts.load('800 64px "XHS Reference Serif"'),
      ]);
      await document.fonts.ready;
    }catch{}
    render();
    const settings=effectiveSettings(state.settings.outputScale),pages=[...state.pages],avatar=state.avatar?.image;
    if(all && pages.length>200)throw new Error('超过 200 张图片，请分成多个作品后导出');
    const selected=all?pages:[pages[state.page]],files=[],exportDate=new Date();
    for(const [i,page] of selected.entries()){
      $('exportProgress').textContent='正在生成 '+(i+1)+' / '+selected.length+' 张图片…';
      await new Promise(resolve=>requestAnimationFrame(resolve));
      const canvas=drawPage(page,settings,avatar,pages.length);
      const blob=await canvasBlob(canvas);canvas.width=0;
      files.push({name:formatExportImageName(page.index,exportDate),blob});
    }
    if(!all){
      downloadBlob(files[0].blob,files[0].name);
      $('exportProgress').textContent='已发起下载：'+files[0].name;
      toast('当前图片已开始下载：'+files[0].name);
    } else if(parentDir){
      const folderName=await saveFilesToDirectory(parentDir,formatExportFolderName(exportDate),files,(done,total,name)=>{
        $('exportProgress').textContent='正在写入文件夹 '+name+'/（'+done+' / '+total+'）…';
      });
      $('exportProgress').textContent='已保存 '+files.length+' 张图片到文件夹「'+folderName+'」（'+files[0].name+' …）';
      toast('全部图片已保存到文件夹「'+folderName+'」');
    } else {
      await downloadFilesSequentially(files,220,(done,total)=>{
        $('exportProgress').textContent='正在按顺序下载 '+done+' / '+total+' 张图片…';
      });
      $('exportProgress').textContent='当前浏览器不支持直接写入文件夹，已按顺序发起下载 '+files.length+' 张 PNG（'+files[0].name+' …）';
      toast('已按顺序下载全部 '+files.length+' 张图片');
    }
  }catch(error){$('exportProgress').textContent=error.message||'导出失败，请重试';toast(error.message||'导出失败，请重试',true);}
  finally{state.exporting=false;$('exportAll').disabled=false;$('exportCurrent').disabled=false;}
}
for(const preset of presets){
  const button=document.createElement('button');button.className='preset';button.dataset.preset=preset.id;button.setAttribute('aria-label',preset.name);button.title=preset.description;
  const sample=document.createElement('div');sample.className='preset-sample';sample.style.background=preset.backgroundColor;sample.style.color=preset.textColor;
  const text=document.createElement('strong');text.textContent='Aa';sample.append(text);
  const dot=document.createElement('span');dot.className='preset-accent';dot.style.background=preset.pageNumberColor;sample.append(dot);
  const label=document.createElement('span');label.className='preset-name';label.textContent=preset.name;
  button.append(sample,label);$('presetGrid').append(button);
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
    state.images[id]=info;applyEdit(result);
    state.selectedImageId=id;render();
    const targetPage=findImagePage(id);
    if(targetPage!==-1 && targetPage!==state.page)showPage(targetPage,true);
    switchSettingsTab('image');
    toast('图片已插入，可直接拖动边缘或用右侧面板自由调节');
  }catch(error){toast(error.message,true);}finally{$('inlineImageInput').value='';$('imageButton').disabled=false;}
};
$('imageTabInsert').onclick=()=>$('imageButton').click();
$('imageBackGlobal').onclick=()=>selectImage(null,{jumpToPage:false,openTab:false});
$('imageCropBtn').onclick=()=>{if(state.selectedImageId)openCropDialog(state.selectedImageId);};
$('imageClearCropBtn').onclick=()=>{
  if(!state.selectedImageId)return;
  updateImageLayout({crop:null},{immediate:true,followPage:true});
  toast('已还原为完整原图');
};
$('cropResetBtn').onclick=()=>{
  cropModalState.rect={x:0,y:0,w:1,h:1};
  cropModalState.ratio='free';
  syncCropSelectionUI();
};
$('cropApplyBtn').onclick=()=>{
  const id=cropModalState.imageId;
  if(!id || !state.images[id])return;
  const normalized=normalizeCropRect(cropModalState.rect);
  state.selectedImageId=id;
  if(normalized){
    updateImageLayout({crop:normalized,aspect:'original'},{immediate:true,followPage:true});
    toast('图片裁剪已应用，原图已保留可随时重裁');
  } else {
    updateImageLayout({crop:null},{immediate:true,followPage:true});
    toast('已恢复完整原图');
  }
  $('cropDialog').close();
};
for(const button of document.querySelectorAll('[data-crop-ratio]')){
  button.addEventListener('click',()=>{
    const info=cropModalState.imageId?state.images[cropModalState.imageId]:null;
    cropModalState.ratio=button.dataset.cropRatio;
    if(info){
      const aspect=resolveCropModalAspect(info);
      if(aspect)cropModalState.rect=fitCropToAspect(cropModalState.rect,info.width,info.height,aspect);
    }
    syncCropSelectionUI();
  });
}
$('cropSelection').addEventListener('pointerdown',event=>{
  const info=cropModalState.imageId?state.images[cropModalState.imageId]:null;
  if(!info)return;
  const wrap=$('cropStageWrap');
  const stageW=wrap.clientWidth || 1;
  const stageH=wrap.clientHeight || 1;
  const handle=event.target?.dataset?.cropHandle || 'move';
  event.preventDefault();
  event.stopPropagation();
  const startX=event.clientX;
  const startY=event.clientY;
  const startRect={...cropModalState.rect};
  const aspectRatio=resolveCropModalAspect(info);
  const onMove=moveEvent=>{
    const dx=(moveEvent.clientX-startX)/stageW;
    const dy=(moveEvent.clientY-startY)/stageH;
    cropModalState.rect=applyCropDrag(startRect,handle,dx,dy,{
      imageWidth:info.width,
      imageHeight:info.height,
      aspectRatio,
    });
    syncCropSelectionUI();
  };
  const onUp=()=>{
    window.removeEventListener?.('pointermove',onMove);
    window.removeEventListener?.('pointerup',onUp);
    window.removeEventListener?.('pointercancel',onUp);
  };
  window.addEventListener('pointermove',onMove);
  window.addEventListener('pointerup',onUp);
  window.addEventListener('pointercancel',onUp);
});
$('imageResetSingle').onclick=()=>{
  const target=state.selectedImageId?state.images[state.selectedImageId]:null;
  if(!target)return;
  const preserved={};
  if(target.layout?.caption)preserved.caption=target.layout.caption;
  if(target.layout?.crop)preserved.crop=target.layout.crop;
  if(Object.keys(preserved).length)target.layout=preserved;else delete target.layout;
  syncImageControls();render();changed();toast('当前图片已恢复跟随全局样式');
};
$('imageApplyAll').onclick=()=>{
  const target=state.selectedImageId?state.images[state.selectedImageId]:null;
  if(!target)return;
  const resolved=resolveImageLayout(state.settings,target);
  Object.assign(state.settings,{
    imageFitMode:resolved.fitMode,
    imageWidth:resolved.widthPercent??100,
    imageBleed:resolved.bleed,
    imageAlign:resolved.align,
    imageAspect:resolved.aspect,
    imageStyle:resolved.style,
    imageRadius:resolved.bleed?state.settings.imageRadius:resolved.radius,
    imageGap:resolved.gap,
  });
  for(const info of Object.values(state.images)){
    const preserved={};
    if(info.layout?.caption)preserved.caption=info.layout.caption;
    if(info.layout?.crop)preserved.crop=info.layout.crop;
    if(Object.keys(preserved).length)info.layout=preserved;else delete info.layout;
  }
  syncImageControls();render();changed();toast('已将当前图片大小与排版样式应用到全部图片');
};
$('resetImageDefaults').onclick=()=>{
  for(const key of ['imageFitMode','imageWidth','imageBleed','imageAlign','imageAspect','imageStyle','imageRadius','imageGap'])state.settings[key]=defaults[key];
  syncImageControls();render();changed();toast('已恢复默认图片样式');
};
for(const button of document.querySelectorAll('[data-image-fit]')){
  button.addEventListener('click',()=>updateImageLayout({fitMode:button.dataset.imageFit}));
}
for(const button of document.querySelectorAll('[data-image-size]')){
  button.addEventListener('click',()=>{
    const value=button.dataset.imageSize;
    if(value==='bleed')updateImageLayout({bleed:true});
    else updateImageLayout({bleed:false,width:Number(value)});
  });
}
$('imageWidthInput').addEventListener('input',()=>{
  updateImageLayout({bleed:false,width:Number($('imageWidthInput').value)},{immediate:true,followPage:true});
});
for(const button of document.querySelectorAll('[data-image-aspect]')){
  button.addEventListener('click',()=>updateImageLayout({aspect:button.dataset.imageAspect}));
}
for(const button of document.querySelectorAll('[data-image-align]')){
  button.addEventListener('click',()=>updateImageLayout({align:button.dataset.imageAlign}));
}
for(const button of document.querySelectorAll('[data-image-style]')){
  button.addEventListener('click',()=>updateImageLayout({style:button.dataset.imageStyle}));
}
$('imageRadiusInput').addEventListener('input',()=>{
  updateImageLayout({radius:Number($('imageRadiusInput').value)},{immediate:true,followPage:false});
});
$('imageGapInput').addEventListener('input',()=>{
  updateImageLayout({gap:Number($('imageGapInput').value)},{immediate:true,followPage:true});
});
$('imageCaptionInput').addEventListener('input',()=>{
  updateImageLayout({caption:$('imageCaptionInput').value},{immediate:false,followPage:false});
});
$('preview').addEventListener('pointerdown',event=>{
  if(event.button>0 || state.pages.length<=1)return;
  const previewEl=$('preview');
  let node=event.target;
  while(node && node!==previewEl){
    const cls=typeof node.className==='string'?node.className:String(node.className?.baseVal||'');
    if(cls.includes('canvas-resize-handle') || cls.includes('canvas-crop-btn'))return;
    node=node.parentElement;
  }
  const startX=event.clientX,startY=event.clientY;
  let lastDx=0,lastDy=0,swiping=false;
  const onMove=moveEvent=>{
    lastDx=moveEvent.clientX-startX;
    lastDy=moveEvent.clientY-startY;
    if(!swiping && Math.abs(lastDx)>10 && Math.abs(lastDx)>Math.abs(lastDy)*1.1){
      swiping=true;
      previewEl.classList.add('swiping');
    }
    if(swiping){
      const offset=Math.max(-22,Math.min(22,lastDx*0.18));
      previewEl.style.transform='translateX('+offset.toFixed(1)+'px)';
    }
  };
  const onUp=()=>{
    window.removeEventListener?.('pointermove',onMove);
    window.removeEventListener?.('pointerup',onUp);
    window.removeEventListener?.('pointercancel',onUp);
    previewEl.classList.remove('swiping');
    previewEl.style.transform='';
    const nextPage=resolveCanvasSwipePage(state.page,state.pages.length,lastDx,lastDy);
    if(nextPage!==null){
      suppressPreviewClickUntil=Date.now()+280;
      if(state.selectedImageId)state.selectedImageId=null;
      showPage(nextPage,true);
      syncImageControls();
      renderImages();
    } else if(swiping){
      suppressPreviewClickUntil=Date.now()+200;
    }
  };
  window.addEventListener('pointermove',onMove);
  window.addEventListener('pointerup',onUp);
  window.addEventListener('pointercancel',onUp);
});
let wheelNavCooldown=0;
$('canvasStage').addEventListener('wheel',event=>{
  if(state.pages.length<=1)return;
  const stage=$('canvasStage');
  if(stage.scrollWidth>stage.clientWidth+2)return;
  if(Math.abs(event.deltaX)<=Math.abs(event.deltaY)*1.2 || Math.abs(event.deltaX)<24)return;
  if(Date.now()<wheelNavCooldown)return;
  const nextPage=resolveCanvasSwipePage(state.page,state.pages.length,event.deltaX,0,24);
  if(nextPage!==null){
    event.preventDefault();
    wheelNavCooldown=Date.now()+340;
    showPage(nextPage,true);
  }
},{passive:false});
$('canvasStage').addEventListener('click',()=>{
  if(Date.now()<suppressPreviewClickUntil)return;
  if(state.selectedImageId)selectImage(null,{jumpToPage:false,openTab:false});
});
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
for(const button of document.querySelectorAll('[data-line-spacing]')){
  button.addEventListener('click',()=>{
    const target=Math.round((state.settings.fontSize*Number(button.dataset.lineSpacing))/2)*2;
    state.settings.lineHeight=Math.min(128,Math.max(48,target));
    syncControls();changed();render();
  });
}
$('resetLayout').onclick=()=>{for(const key of ['fontSize','fontWeight','lineHeight','paragraphGap','titleFontSize','titleLineHeight','titleLetterSpacing','marginTop','marginLeft','marginRight'])state.settings[key]=defaults[key];syncControls();changed();toast('已恢复默认字号、行间距和留白');};
for(const button of document.querySelectorAll('[data-tab]')){
  button.onclick=()=>switchSettingsTab(button.dataset.tab);
}
for(const button of document.querySelectorAll('[data-mobile]'))button.onclick=()=>{document.querySelector('.app').dataset.mobileView=button.dataset.mobile;for(const tab of document.querySelectorAll('[data-mobile]'))tab.classList.toggle('active',tab===button);requestAnimationFrame(resizePreview);};
$('helpButton').onclick=()=>$('helpDialog').showModal();$('exportButton').onclick=openExport;
$('exportAll').onclick=()=>exportImages(true);$('exportCurrent').onclick=()=>exportImages(false);
for(const button of document.querySelectorAll('[data-close]'))button.onclick=()=>$(button.dataset.close).close();
for(const dialog of document.querySelectorAll('dialog'))dialog.addEventListener('click',e=>{if(e.target!==dialog)return;const r=dialog.getBoundingClientRect();if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)dialog.close();});
document.addEventListener('keydown',event=>{
  if($('cropDialog').open){
    if(event.key==='Enter' && event.target?.tagName!=='BUTTON' && !event.isComposing){event.preventDefault();$('cropApplyBtn').click();}
    return;
  }
  if(event.key==='Escape' && state.selectedImageId && !event.isComposing){
    selectImage(null,{jumpToPage:false,openTab:false});return;
  }
  const tag=event.target?.tagName;
  const inField=tag==='INPUT'||tag==='TEXTAREA'||tag==='SELECT';
  if(!inField && !event.ctrlKey && !event.metaKey && !event.altKey && !event.isComposing && !$('exportDialog').open && !$('helpDialog').open && !$('replaceDialog').open){
    if(event.key==='ArrowLeft' && state.page>0){event.preventDefault();showPage(state.page-1,true);return;}
    if(event.key==='ArrowRight' && state.page<state.pages.length-1){event.preventDefault();showPage(state.page+1,true);return;}
  }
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
document.fonts.load('400 43px "XHS Reference Serif"').then(()=>Promise.all([document.fonts.load('700 43px "XHS Reference Serif"'),document.fonts.load('800 64px "XHS Reference Serif"')])).then(render).catch(()=>toast('内置字体暂时未加载，将使用系统字体',true));
