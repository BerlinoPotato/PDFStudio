export type HtmlDocument = {id:string; name:string};
export type HtmlState = {documents:HtmlDocument[]; activeId:string|null};
export interface HtmlBridge {
 postMessage:(message:string)=>void;
 addEventListener:(type:'message',listener:(event:MessageEvent)=>void)=>void;
 removeEventListener:(type:'message',listener:(event:MessageEvent)=>void)=>void;
}

export function connectHtmlWorkspace(bridge:HtmlBridge, receive:(state:HtmlState)=>void, dropped?:(id:string,ids:(string|null)[])=>void) {
 const listener = (event:MessageEvent) => {
  const data = event.data;
  if(data?.type==='html-workspace-drop-result'&&typeof data.requestId==='string'&&Array.isArray(data.ids)){
   dropped?.(data.requestId,data.ids);return;
  }
  if (data?.type === 'html-workspace-state' && Array.isArray(data.documents)) {
   receive({documents:data.documents,activeId:data.activeId ?? null});
  }
 };
 bridge.addEventListener('message',listener);
 bridge.postMessage(JSON.stringify({type:'html-workspace-sync'}));
 return () => bridge.removeEventListener('message',listener);
}

export function workspaceBounds(rect:Pick<DOMRect,'left'|'right'|'top'|'bottom'>,viewportWidth:number,viewportHeight:number,hidden:boolean) {
 const x = Math.max(0,Math.round(rect.left)), y = Math.max(0,Math.round(rect.top));
 const width = hidden ? 0 : Math.max(0,Math.min(viewportWidth,Math.round(rect.right))-x);
 const height = hidden ? 0 : Math.max(0,Math.min(viewportHeight,Math.round(rect.bottom))-y);
 return {x,y,width,height,viewportWidth,viewportHeight};
}

export function htmlCommand(action:'select'|'hide'|'close', id?:string) {
 window.chrome?.webview?.postMessage(JSON.stringify({type:'html-workspace-'+action,id}));
}
export async function confirmHtmlWorkspaceQuit(bridge:HtmlBridge|undefined):Promise<boolean> {
 const failure='Could not verify unsaved HTML edits. PDF Studio will stay open.';
 if (!bridge?.postMessage) throw new Error(failure);
 const requestId=crypto.randomUUID();
 return new Promise((resolve,reject)=>{
  const cleanup=()=>{
   clearTimeout(timeout);
   bridge.removeEventListener('message',receive);
  };
  const receive=(event:MessageEvent)=>{
   const data=event.data;
   if(data?.type!=='html-workspace-quit-result'||data.requestId!==requestId)return;
   cleanup();
   if(typeof data.approved==='boolean')resolve(data.approved);
   else reject(new Error(failure));
  };
  const timeout=setTimeout(()=>{cleanup();reject(new Error(failure));},300000);
  bridge.addEventListener('message',receive);
  try { bridge.postMessage(JSON.stringify({type:'html-workspace-confirm-quit',requestId})); }
  catch { cleanup();reject(new Error(failure)); }
 });
}

export type HtmlUnsaved={id:string;key:string;name:string};
export type HtmlCloseResult={dirty:HtmlUnsaved[];closed:string[]};

export function htmlCloseBatch(bridge:HtmlBridge|undefined,action:'inspect'|'commit',ids:string[],approved:string[]=[]):Promise<HtmlCloseResult>{
 const failure='Could not verify the HTML workspace. Its files may still be open.';
 if(!bridge?.postMessage)return Promise.reject(Error(failure));
 const requestId=crypto.randomUUID();
 return new Promise((resolve,reject)=>{
  const finish=()=>{clearTimeout(timer);bridge.removeEventListener('message',receive);};
  const receive=(event:MessageEvent)=>{
   const data=event.data;
   if(data?.type!=='html-workspace-close-all-result'||data.requestId!==requestId)return;
   finish();
   if(data.error){reject(Error(String(data.error)));return;}
   if(!Array.isArray(data.dirty)||!Array.isArray(data.closed)||
      !data.dirty.every((item:HtmlUnsaved)=>item&&ids.includes(item.id)&&typeof item.key==='string'&&typeof item.name==='string')||
      !data.closed.every((id:string)=>ids.includes(id))){reject(Error(failure));return;}
   resolve({dirty:data.dirty,closed:data.closed});
  };
  const timer=setTimeout(()=>{finish();reject(Error(failure));},20000);
  bridge.addEventListener('message',receive);
  try{bridge.postMessage(JSON.stringify({type:'html-workspace-close-all-'+action,requestId,ids,approved}));}
  catch{finish();reject(Error(failure));}
 });
}
