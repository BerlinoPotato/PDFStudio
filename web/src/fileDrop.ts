// Content validation belongs to the local importer, shared by drops and the picker.
export function importDropFiles<T extends {name:string}>(files:T[], openHtml?:(files:T[])=>void){
  const accepted:T[] = [];
  const html:T[] = [];
  for(const file of files){
    if(openHtml && /\.html?$/i.test(file.name)) html.push(file);
    else accepted.push(file);
  }
  if(html.length) openHtml?.(html);
  return {accepted, ignored:[] as T[]};
}

// Bubble so a dialog with its own attachment target can consume its drop first.
export function attachWorkspaceFileDrop(view:Window,blocked:()=>boolean,importFiles:(files:File[])=>void,setDragging:(value:boolean)=>void){
 let depth=0;
 function reset(){depth=0;setDragging(false);}
 function over(event:DragEvent){
  const transfer=event.dataTransfer;
  if(!transfer?.types.includes('Files'))return;
  event.preventDefault();
  transfer.dropEffect=blocked()?'none':'copy';
  if(transfer.dropEffect==='copy'&&event.type==='dragenter'){
   depth++;
   setDragging(true);
  }
 }
 function leave(event:DragEvent){
  if(!event.dataTransfer?.types.includes('Files'))return;
  depth=Math.max(0,depth-1);
  if(!depth||!event.relatedTarget)reset();
 }
 function drop(event:DragEvent){
  const transfer=event.dataTransfer;
  if(!transfer?.types.includes('Files'))return;
  event.preventDefault();
  reset();
  if(!blocked()&&transfer.files.length)importFiles(Array.from(transfer.files));
 }
 view.addEventListener('dragenter',over);
 view.addEventListener('dragover',over);
 view.addEventListener('dragleave',leave);
 view.addEventListener('drop',drop);
 view.addEventListener('dragend',reset);
 return ()=>{
  view.removeEventListener('dragenter',over);
  view.removeEventListener('dragover',over);
  view.removeEventListener('dragleave',leave);
  view.removeEventListener('drop',drop);
  view.removeEventListener('dragend',reset);
 };
}

// A handle represents a file that Windows delivered to the trusted host. getFile()
// obtains its metadata; the existing importer still streams and validates the content.
export async function receiveNativeFileDrop(handles:readonly Pick<FileSystemFileHandle,'getFile'>[],blocked:()=>boolean,importFiles:(files:File[])=>void,reportError:(message:string)=>void){
 if(blocked()||!handles.length)return;
 try{
  const files=await Promise.all(Array.from(handles,handle=>handle.getFile()));
  if(!blocked())importFiles(files);
 }catch(error){
  if(!blocked())reportError(error instanceof Error?error.message:'The dropped files could not be opened.');
 }
}
