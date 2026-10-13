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
