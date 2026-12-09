import type {Artifact} from './types';
let csrf='';
export function setToken(token:string){csrf=token;}
export async function api<T=any>(path:string,body?:unknown,method?:string):Promise<T>{
 if(path==='/config'&&body===undefined&&!method){
  const initial=document.getElementById('pdfstudio-bootstrap');
  if(initial){initial.remove();try{return JSON.parse(initial.textContent||'') as T;}catch{/* Fall back to the authenticated endpoint. */}}
 }
 const form=body instanceof FormData;
 const response=await fetch('/api'+path,{method:method||(body!==undefined?'POST':'GET'),headers:{...(body!==undefined&&!form?{'Content-Type':'application/json'}:{}),...(csrf?{'X-Studio-Token':csrf}:{})},body:body===undefined?undefined:form?body as FormData:JSON.stringify(body)});
 const result=await response.json();if(!response.ok)throw Error(result.error||`Operation failed (${response.status}).`);return result;
}
export async function nativeSave(artifact:Artifact,name=artifact.name){return api('/save',{id:artifact.id,name});}

export function uploadFiles(files:File[],password:string,onProgress:(percent:number)=>void,options:{forceText?:boolean;encoding?:string;textDefaults?:Record<string,string>}={}):Promise<{id:string}>{
 const keys=files.map(file=>(file as File & {nativeKey?:string}).nativeKey);
 if(keys.every(Boolean))return api('/import-paths',{keys,password,...options});
 return new Promise((resolve,reject)=>{
  const form=new FormData();files.forEach(file=>form.append('files',file));if(password)form.append('password',password);
  if(options.forceText)form.append('forceText','1');if(options.encoding)form.append('encoding',options.encoding);if(options.textDefaults)form.append('textDefaults',JSON.stringify(options.textDefaults));
  const xhr=new XMLHttpRequest();xhr.open('POST','/api/import-jobs');if(csrf)xhr.setRequestHeader('X-Studio-Token',csrf);
  xhr.upload.onprogress=e=>{if(e.lengthComputable)onProgress(Math.round(e.loaded/e.total*100));};
  xhr.onload=()=>{let result;try{result=JSON.parse(xhr.responseText);}catch{reject(Error('Upload could not finish. Try a smaller batch.'));return;}if(xhr.status>=200&&xhr.status<300)resolve(result);else reject(Error(result.error||'Upload could not finish.'));};
  xhr.onerror=()=>reject(Error('The local app connection was interrupted.'));xhr.send(form);
 });
}


export async function savePasteText(name:string,text:string):Promise<{saved:boolean}>{
 if(text.length<128*1024)return api('/text-drafts/save',{name,text});
 const response=await fetch('/api/text-drafts/save?name='+encodeURIComponent(name),{
  method:'POST',headers:{'Content-Type':'text/plain;charset=UTF-8','X-Studio-Token':csrf},body:new Blob([text]),
 });
 const result=await response.json();
 if(!response.ok)throw Error(result.error||`Save failed (${response.status}).`);
 return result;
}
