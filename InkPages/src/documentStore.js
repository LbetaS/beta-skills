const DB_NAME = 'graphic-layout-workspace';
const FALLBACK_KEY = 'graphic-layout-project-v1';
let dbPromise;

export function validateProject(raw) {
  if (!raw || raw.version !== 1 || typeof raw.text !== 'string') throw new Error('这不是有效的图文项目文件');
  if (raw.text.length > 100000) throw new Error('正文最多支持 10 万字符');
  if (raw.settings && (typeof raw.settings !== 'object' || Array.isArray(raw.settings))) throw new Error('项目设置格式错误');
  if (raw.images && !Array.isArray(raw.images)) throw new Error('图片列表格式错误');
  if ((raw.images?.length || 0) > 100) throw new Error('项目图片过多');
  const images = raw.images || [];
  const ids = new Set();
  for (const image of images) {
    if (!image || typeof image.id !== 'string' || !/^img-[a-zA-Z0-9_-]+$/.test(image.id) || ids.has(image.id)) throw new Error('图片编号无效或重复');
    ids.add(image.id);
    validateImage(image.dataUrl);
    if (image.layout !== undefined && (!image.layout || typeof image.layout !== 'object' || Array.isArray(image.layout))) {
      throw new Error('图片排版设置格式错误');
    }
  }
  if (raw.avatar) validateImage(raw.avatar.dataUrl);
  // Keep room for the full text limit and style edits so every backup stays importable.
  if (new Blob([JSON.stringify({images,avatar:raw.avatar || null})]).size > 49 * 1024 * 1024) throw new Error('图片与头像最多占 49 MB，为 50 MB 项目保留正文空间，请压缩图片或拆分作品');
  if (new Blob([JSON.stringify(raw)]).size > 50 * 1024 * 1024) throw new Error('项目总大小不能超过 50 MB，请压缩图片或拆分作品');
  return {version:1,text:raw.text,settings:raw.settings || {},images,avatar:raw.avatar || null};
}

function validateImage(url) {
  if (typeof url !== 'string' || !/^data:image\/(png|jpeg|webp|gif);base64,/.test(url) || url.length > 25000000) throw new Error('图片格式无效，仅支持本地 PNG、JPG、WebP 或 GIF');
}

function database() {
  if (!dbPromise) dbPromise = new Promise((resolve,reject) => {
    if (!globalThis.indexedDB) return reject(new Error('浏览器存储不可用'));
    const request = indexedDB.open(DB_NAME,1);
    request.onupgradeneeded = () => request.result.createObjectStore('drafts');
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => { dbPromise = null; reject(request.error); };
    request.onblocked = () => reject(new Error('请关闭其他旧版工具标签后重试'));
  });
  return dbPromise;
}

export async function loadProject() {
  const candidates=[];
  try {
    const value=localStorage.getItem(FALLBACK_KEY);
    if(value) {
      try { candidates.push({data:JSON.parse(value),raw:value}); }
      catch { candidates.push({data:null,raw:value}); }
    }
  } catch { /* Local storage may be unavailable. */ }
  try {
    const db = await database();
    const data = await new Promise((resolve,reject) => {
      const request = db.transaction('drafts').objectStore('drafts').get('current');
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    if(data)candidates.push({data});
  } catch { /* Read the local fallback if IndexedDB is unavailable. */ }
  candidates.sort((a,b)=>(b.data?.updatedAt||0)-(a.data?.updatedAt||0));
  if(!candidates.length)return null;
  try { return validateProject(candidates[0].data); }
  catch(error) { error.recoveryProject=candidates[0].data??candidates[0].raw;throw error; }
}

export function stageProject(project) {
  try {
    validateProject(project);
    let previous=null;try { previous=JSON.parse(localStorage.getItem(FALLBACK_KEY)||'null'); } catch {}
    if((previous?.updatedAt||0)>(project.updatedAt||0))return true;
    localStorage.setItem(FALLBACK_KEY,JSON.stringify(project));return true;
  } catch { return false; }
}

export async function saveProject(project) {
  const data = {...validateProject(project),updatedAt:project.updatedAt || Date.now()};
  try {
    const db = await database();
    await new Promise((resolve,reject) => {
      const transaction = db.transaction('drafts','readwrite');
      transaction.objectStore('drafts').put(data,'current');
      transaction.oncomplete = resolve;
      transaction.onerror = () => reject(transaction.error);
      transaction.onabort = () => reject(transaction.error || new Error('保存被中断'));
    });
    return true;
  } catch {
    return stageProject(data);
  }
}

export function fileToDataUrl(file) {
  if (file.size > 15 * 1024 * 1024) return Promise.reject(new Error('图片不能超过 15 MB'));
  if (!/^image\/(png|jpeg|webp|gif)$/.test(file.type)) return Promise.reject(new Error('请选择 PNG、JPG、WebP 或 GIF 图片'));
  return new Promise((resolve,reject) => {
    const reader=new FileReader();
    reader.onload=()=>resolve(reader.result);
    reader.onerror=()=>reject(new Error('图片读取失败'));
    reader.readAsDataURL(file);
  });
}
export function decodeImage(dataUrl) {
  return new Promise((resolve,reject) => {
    const image=new Image();
    image.onload=()=>resolve(image);
    image.onerror=()=>reject(new Error('图片无法加载，请重新选择'));
    image.src=dataUrl;
  });
}
