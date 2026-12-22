// Leer solamente una imagen verificada. Nunca seguir redirecciones ni descargar
// HTML/SVG ejecutable como si fuera un QR. No suministrar cookies o credenciales.
const IMAGE_TYPES:Record<string,string>={'image/png':'png','image/jpeg':'jpg','image/webp':'webp','image/gif':'gif'};
const MAX_IMAGE_BYTES=10*1024*1024;
export async function readQrImage(url:string,read:typeof fetch=fetch,signal?:AbortSignal) {
  if(!/^https:\/\//i.test(url)&&!/^data:image\/(?:png|jpeg|webp|gif);base64,/i.test(url))throw new Error('Formato de QR no admitido.');
  const response=await read(url,{cache:'no-store',credentials:'omit',redirect:'error',signal});
  if(!response.ok)throw new Error('No se pudo descargar el QR.');
  const type=(response.headers.get('content-type')??'').split(';')[0].toLowerCase();
  const extension=IMAGE_TYPES[type];
  if(!extension||Number(response.headers.get('content-length')??0)>MAX_IMAGE_BYTES)throw new Error('Imagen de QR no válida.');
  const blob=await response.blob();
  if(blob.type!==type||!blob.size||blob.size>MAX_IMAGE_BYTES)throw new Error('Imagen de QR no válida.');
  return {blob,extension};
}
export function saveQrImage(blob:Blob,extension:string,reference?:string) {
  const safe=(reference??'pedido').replace(/[^a-z0-9-]/gi,'').slice(0,40)||'pedido';
  const url=URL.createObjectURL(blob);
  const anchor=document.createElement('a');
  anchor.href=url;anchor.download='QR-'+safe+'.'+extension;anchor.style.display='none';
  document.body.appendChild(anchor);anchor.click();anchor.remove();
  window.setTimeout(()=>URL.revokeObjectURL(url),10000);
}
