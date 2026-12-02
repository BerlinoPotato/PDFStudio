export type HtmlDocument = {id:string; name:string};
export type HtmlState = {documents:HtmlDocument[]; activeId:string|null};
export interface HtmlBridge {
 postMessage:(message:string)=>void;
 addEventListener:(type:'message',listener:(event:MessageEvent)=>void)=>void;
 removeEventListener:(type:'message',listener:(event:MessageEvent)=>void)=>void;
}

export function connectHtmlWorkspace(bridge:HtmlBridge, receive:(state:HtmlState)=>void) {
 const listener = (event:MessageEvent) => {
  const data = event.data;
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

export function shouldActivateImportedDocument(explicit:boolean,hasSelection:boolean,startedAt:number,currentSelection:number) {
 return startedAt===currentSelection && (explicit || !hasSelection);
}
