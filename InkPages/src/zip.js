const table = Uint32Array.from({length:256}, (_,n) => {
  let c=n;
  for (let k=0;k<8;k++) c=(c&1)?0xedb88320^(c>>>1):c>>>1;
  return c>>>0;
});
function crc32(bytes) {
  let crc=0xffffffff;
  for (const byte of bytes) crc=table[(crc^byte)&255]^(crc>>>8);
  return (crc^0xffffffff)>>>0;
}
function header(size) {
  const bytes=new Uint8Array(size);
  return {bytes,view:new DataView(bytes.buffer)};
}
export async function makeZip(files, onProgress=()=>{}) {
  const parts=[],central=[];
  let offset=0,centralSize=0;
  for (const [index,file] of files.entries()) {
    const name=new TextEncoder().encode(file.name);
    const data=new Uint8Array(await file.blob.arrayBuffer());
    const crc=crc32(data);
    const local=header(30);
    local.view.setUint32(0,0x04034b50,true);
    local.view.setUint16(4,20,true);
    local.view.setUint16(6,0x800,true);
    local.view.setUint16(12,0x21,true);
    local.view.setUint32(14,crc,true);
    local.view.setUint32(18,data.length,true);
    local.view.setUint32(22,data.length,true);
    local.view.setUint16(26,name.length,true);
    parts.push(local.bytes,name,data);
    const entry=header(46);
    entry.view.setUint32(0,0x02014b50,true);
    entry.view.setUint16(4,20,true);
    entry.view.setUint16(6,20,true);
    entry.view.setUint16(8,0x800,true);
    entry.view.setUint16(14,0x21,true);
    entry.view.setUint32(16,crc,true);
    entry.view.setUint32(20,data.length,true);
    entry.view.setUint32(24,data.length,true);
    entry.view.setUint16(28,name.length,true);
    entry.view.setUint32(42,offset,true);
    central.push(entry.bytes,name);
    offset+=30+name.length+data.length;
    centralSize+=46+name.length;
    onProgress(index+1,files.length);
  }
  const end=header(22);
  end.view.setUint32(0,0x06054b50,true);
  end.view.setUint16(8,files.length,true);
  end.view.setUint16(10,files.length,true);
  end.view.setUint32(12,centralSize,true);
  end.view.setUint32(16,offset,true);
  return new Blob([...parts,...central,end.bytes],{type:'application/zip'});
}
export function canvasBlob(canvas) {
  return new Promise((resolve,reject) => canvas.toBlob(blob=>blob?resolve(blob):reject(new Error('图片生成失败')),'image/png'));
}
export function downloadBlob(blob, filename) {
  const url=URL.createObjectURL(blob),link=document.createElement('a');
  link.href=url;link.download=filename;document.body.append(link);link.click();link.remove();
  setTimeout(()=>URL.revokeObjectURL(url),30000);
}
export function formatExportDate(date = new Date()) {
  const d = date instanceof Date && !Number.isNaN(date.getTime()) ? date : new Date();
  const y = String(d.getFullYear());
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}
export function formatExportImageName(pageIndex, date = new Date()) {
  const order = Math.max(1, Math.floor(Number(pageIndex) || 0) + 1);
  return `${formatExportDate(date)}-${order}.png`;
}
export function formatExportFolderName(date = new Date()) {
  return formatExportDate(date);
}
async function directoryHasEntries(dirHandle) {
  if (!dirHandle || typeof dirHandle.values !== 'function') return false;
  for await (const _ of dirHandle.values()) {
    return true;
  }
  return false;
}
export async function resolveUniqueFolderHandle(parentDir, baseName) {
  let candidate = baseName;
  for (let suffix = 1; suffix <= 99; suffix += 1) {
    candidate = suffix === 1 ? baseName : `${baseName}-${suffix}`;
    let existing = null;
    try {
      existing = await parentDir.getDirectoryHandle(candidate, { create: false });
    } catch {
      existing = null;
    }
    if (!existing) {
      return { name: candidate, handle: await parentDir.getDirectoryHandle(candidate, { create: true }) };
    }
    if (!(await directoryHasEntries(existing))) {
      return { name: candidate, handle: existing };
    }
  }
  const fallback = `${baseName}-${Date.now()}`;
  return { name: fallback, handle: await parentDir.getDirectoryHandle(fallback, { create: true }) };
}
export async function saveFilesToDirectory(parentDir, folderBaseName, files, onProgress = () => {}) {
  const { name: folderName, handle: targetDir } = await resolveUniqueFolderHandle(parentDir, folderBaseName);
  for (const [index, file] of files.entries()) {
    const fileHandle = await targetDir.getFileHandle(file.name, { create: true });
    const writable = await fileHandle.createWritable();
    try {
      await writable.write(file.blob);
      await writable.close();
    } catch (error) {
      try { await writable.abort(); } catch {}
      throw error;
    }
    onProgress(index + 1, files.length, folderName);
  }
  return folderName;
}
export async function downloadFilesSequentially(files, delayMs = 220, onProgress = () => {}) {
  for (const [index, file] of files.entries()) {
    downloadBlob(file.blob, file.name);
    onProgress(index + 1, files.length);
    if (index < files.length - 1 && delayMs > 0) {
      await new Promise((resolve) => setTimeout(resolve, delayMs));
    }
  }
}

