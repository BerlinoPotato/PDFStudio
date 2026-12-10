import {useEffect,useLayoutEffect,useRef,useState,type RefObject,type ReactNode} from 'react';
import {createPortal} from 'react-dom';
import {Highlighter,X,Trash2,Check,Pencil,PanelRightOpen,List,ListCollapse,SquareCheck,MessageSquare,ChevronLeft,ChevronRight} from 'lucide-react';
import {Dialog} from './ui';
import type {MenuAction} from './ActionMenu';
import {rotateRect,highlightColors,type ScreenAnchor,type CommentsController,type ReadComment,type CommentRect} from './useReadComments';
import {clipboardImages} from './clipboard';
import './ReadComments.css';

const MAX_COMMENT_IMAGES=5;

export function commentMenuActions(c:CommentsController,onSave?:()=>void,saveDisabled=false):MenuAction[]{
 return [
  {label:'Add comment',disabled:!c.ready||!c.pending||c.busy,run:()=>c.pending&&c.edit(c.pending)},
  {label:'Horizontal highlighter',checked:c.tool==='area',disabled:!c.ready||c.busy,run:()=>{c.setTool(c.tool==='area'?'text':'area');c.setPending(null);c.setSelectionAnchor(null);c.dismissPreview();}},
  ...(['highlights','icons','hidden'] as const).map((v,i)=>({groupStart:i===0,label:['Highlights only','Icons only','Hide everything'][i],checked:c.view===v,run:()=>c.changeView(v)})),
  {label:c.panel?'Hide comments panel':'Show comments panel',run:()=>{c.setPanel(!c.panel);if(c.view==='hidden')c.changeView('highlights');}},
  {groupStart:true,label:'Undo comment change',disabled:!c.canUndo||c.busy,run:()=>{void c.undo();}},
  {label:'Redo comment change',disabled:!c.canRedo||c.busy,run:()=>{void c.redo();}},
  {label:'Remove selected comments',disabled:!c.selected.size||c.busy,run:()=>{void c.remove([...c.selected]);}},
  ...(onSave?[{groupStart:true,label:'Save PDF with comments',disabled:saveDisabled||c.busy||!c.ready,run:onSave}]:[]),
 ];
}

// A softly slanted, rounded stroke rather than a selection-box outline.
function strokePath(r:CommentRect){const x=r.x*1000,y=r.y*1000,w=r.w*1000,h=r.h*1000,s=Math.min(h*.16,w*.08);return `M ${x+s} ${y+h*.06} Q ${x} ${y} ${x} ${y+h*.25} L ${x+s*.25} ${y+h*.88} Q ${x+s*.5} ${y+h} ${x+s*1.2} ${y+h*.96} L ${x+w-s} ${y+h*.94} Q ${x+w} ${y+h} ${x+w} ${y+h*.72} L ${x+w-s*.3} ${y+h*.13} Q ${x+w-s*.5} ${y} ${x+w-s*1.2} ${y+h*.04} Z`;}
export function CommentLayer({c,page,rotation,navigate}:{c:CommentsController;page:number;rotation:number;navigate:(p:number)=>void}){
 if(c.view==='hidden'||!c.enabled)return null;const notes=c.notes.filter(n=>n.page===page&&c.isVisible(n.id));
 const focus=(n:ReadComment)=>{navigate(page);c.focusNote(n,true);};
 return <div className="read-comment-layer" aria-label={'Comment highlights on page '+page}>{c.view==='highlights'?<svg width="100%" height="100%" viewBox="0 0 1000 1000" preserveAspectRatio="none">{notes.flatMap(n=>n.rects.map((box,i)=>{const r=rotateRect(box,rotation),index=c.notes.indexOf(n)+1;return <path key={n.id+'-'+i} d={strokePath(r)} data-read-comment-hit="true" data-note-anchor={i===0?n.id:undefined} tabIndex={0} role="button" aria-label={'Open comment '+index} aria-describedby={c.preview?.id===n.id?'read-comment-preview':undefined} className={'read-comment-highlight'+(c.active===n.id?' is-active':'')} style={{fill:n.color||'#ffde59'}} onPointerEnter={e=>c.showPreview(n,e.currentTarget.getBoundingClientRect(),e.currentTarget)} onPointerLeave={c.leavePreview} onFocus={e=>c.showPreview(n,e.currentTarget.getBoundingClientRect(),e.currentTarget)} onBlur={c.leavePreview} onClick={()=>focus(n)} aria-description="Tab for preview actions. Enter opens the comments panel." onKeyDown={e=>{if(e.key==='Tab'&&!e.shiftKey&&c.preview?.id===n.id){const action=document.querySelector<HTMLButtonElement>('#read-comment-preview button');if(action){e.preventDefault();e.stopPropagation();action.focus();return;}}if(e.key==='Enter'||e.key===' '){e.preventDefault();e.stopPropagation();focus(n);}}}/>;}))}</svg>:notes.map(n=>{const r=rotateRect(n.rects[0],rotation),index=c.notes.indexOf(n)+1;return <button key={n.id} data-note-anchor={n.id} className={'read-comment-marker'+(c.active===n.id?' is-active':'')} style={{left:Math.max(0,Math.min(.97,r.x))*100+'%',top:Math.max(0,Math.min(.97,r.y))*100+'%',background:n.color||'#ffde59'}} aria-label={'Open comment '+index} aria-expanded={c.panel&&c.active===n.id} onPointerEnter={e=>c.showPreview(n,e.currentTarget.getBoundingClientRect(),e.currentTarget)} onPointerLeave={c.leavePreview} onFocus={e=>c.showPreview(n,e.currentTarget.getBoundingClientRect(),e.currentTarget)} onBlur={c.leavePreview} aria-description="Tab for preview actions. Enter opens the comments panel." onKeyDown={e=>{if(e.key==='Tab'&&!e.shiftKey&&c.preview?.id===n.id){const action=document.querySelector<HTMLButtonElement>('#read-comment-preview button');if(action){e.preventDefault();e.stopPropagation();action.focus();}}}} onClick={()=>focus(n)}><Highlighter size={11}/></button>;})}</div>;
}

function CommentPopover({anchor,children,label,className,onEnter,onLeave}:{anchor:ScreenAnchor;children:ReactNode;label:string;className:string;onEnter?:()=>void;onLeave?:()=>void}){
 const ref=useRef<HTMLDivElement>(null);
 useLayoutEffect(()=>{const node=ref.current!;node.showPopover();const b=node.getBoundingClientRect(),left=Math.max(10,Math.min(anchor.left,window.innerWidth-b.width-10)),top=anchor.top-b.height-10;node.style.left=left+'px';node.style.top=Math.max(8,Math.min(top>=8?top:anchor.bottom+10,window.innerHeight-b.height-8))+'px';},[anchor]);
 return createPortal(<div ref={ref} popover="manual" role="dialog" aria-label={label} id={className==='read-comment-popup'?'read-comment-preview':undefined} className={className} onPointerEnter={onEnter} onPointerLeave={onLeave} onFocusCapture={onEnter} onBlurCapture={onLeave}>{children}</div>,document.body);
}
export function CommentPreview({c}:{c:CommentsController}){
 const note=c.notes.find(n=>n.id===c.preview?.id&&c.isVisible(n.id));if(!note||!c.preview||c.view==='hidden')return null;
 return <CommentPopover anchor={c.preview} className="read-comment-popup" label="Comment preview" onEnter={c.keepPreview} onLeave={c.leavePreview}><header><strong>Comment {c.notes.indexOf(note)+1} <small> / Page {note.page}</small></strong><button className="icon" aria-label="Close comment preview" onClick={()=>c.dismissPreview(true)}><X size={14}/></button></header><p>{note.text}</p>{!!note.images?.length&&<div className="read-image-gallery">{note.images.map((image,index)=><img key={index} className="read-image-preview" src={'data:image/jpeg;base64,'+image} alt={`Comment attachment ${index+1}`}/>)}</div>}<div className="read-popup-actions"><button onClick={()=>c.edit(note)} disabled={c.busy} aria-label="Edit comment" title="Edit comment"><Pencil size={15}/></button><button onClick={()=>{void c.remove([note.id]);}} disabled={c.busy} aria-label="Remove comment" title="Remove comment"><Trash2 size={15}/></button><button onClick={()=>c.focusNote(note,true)} aria-label="Open comments panel" title="Open comments panel"><PanelRightOpen size={15}/></button></div></CommentPopover>;
}
export function SelectionCommentAction({c}:{c:CommentsController}){
 if(!c.pending||!c.selectionAnchor||c.draft||c.tool!=='text')return null;
 return <CommentPopover anchor={c.selectionAnchor} className="read-selection-action" label="Selected text actions"><button disabled={c.busy} onMouseDown={e=>e.preventDefault()} onClick={()=>c.pending&&c.edit(c.pending)}>Add comment</button></CommentPopover>;
}

export function useCommentSelection(c:CommentsController,viewport:RefObject<HTMLDivElement|null>,rotation:number,pdfReady:boolean){
 const capture=()=>{if(!c.enabled||c.tool!=='text'||!c.ready)return;const selection=window.getSelection();if(!selection?.rangeCount||selection.isCollapsed){c.setPending(null);c.setSelectionAnchor(null);return;}const range=selection.getRangeAt(0);if(!viewport.current?.contains(range.commonAncestorContainer))return;const sheets=Array.from(viewport.current.querySelectorAll<HTMLElement>('[data-reader-page]'));const selected=sheets.filter(sheet=>{try{return range.intersectsNode(sheet)&&sheet.querySelector('.textLayer')?.contains(selection.anchorNode)&&sheet.contains(selection.focusNode);}catch{return false;}});const sheet=selected[0];if(!sheet){c.setMessage('Select text within one page. Add a separate comment for another page.');return;}const bounds=sheet.getBoundingClientRect();const rects:CommentRect[]=Array.from(range.getClientRects()).filter(r=>r.width>.5&&r.height>.5).map(r=>{const x=Math.max(0,(r.left-bounds.left)/bounds.width),y=Math.max(0,(r.top-bounds.top)/bounds.height);return rotateRect({x,y,w:Math.min(1-x,r.width/bounds.width),h:Math.min(1-y,r.height/bounds.height)},-rotation);}).filter(r=>r.w>0&&r.h>0);const unique=rects.filter((r,i)=>!rects.slice(0,i).some(p=>Math.abs(p.x-r.x)<.001&&Math.abs(p.y-r.y)<.001&&Math.abs(p.w-r.w)<.001&&Math.abs(p.h-r.h)<.001));if(unique.length){c.setPending({page:Number(sheet.dataset.readerPage),kind:'text',quote:selection.toString(),rects:unique,color:c.color});const first=range.getClientRects()[0];if(first)c.setSelectionAnchor({left:first.left,top:first.top,right:first.right,bottom:first.bottom});c.setMessage('Text selected. Choose Add comment.');}};
 useEffect(()=>{const node=viewport.current;if(!node||!c.enabled)return;const up=()=>requestAnimationFrame(capture);node.addEventListener('pointerup',up);node.addEventListener('keyup',up);return()=>{node.removeEventListener('pointerup',up);node.removeEventListener('keyup',up);};},[viewport,c.enabled,c.tool,c.ready,c.color,rotation,pdfReady]);
}

export function AreaSelection({c,page,rotation}:{c:CommentsController;page:number;rotation:number}){
 const drag=useRef<{id:number;x:number;y:number}|null>(null),[box,setBox]=useState<CommentRect|null>(null);
 if(c.tool!=='area'||!c.enabled)return null;
 return <div className="read-area-tool" aria-label="Drag a horizontal highlight" onPointerDown={e=>{if(e.button!==0)return;e.preventDefault();e.stopPropagation();const r=e.currentTarget.getBoundingClientRect();drag.current={id:e.pointerId,x:(e.clientX-r.left)/r.width,y:(e.clientY-r.top)/r.height};e.currentTarget.setPointerCapture(e.pointerId);}} onPointerMove={e=>{if(!drag.current)return;const r=e.currentTarget.getBoundingClientRect(),x=Math.max(0,Math.min(1,(e.clientX-r.left)/r.width));setBox({x:Math.min(x,drag.current.x),y:Math.min(1-Math.min(.025,14/r.height),Math.max(0,drag.current.y)),w:Math.abs(x-drag.current.x),h:Math.min(.025,14/r.height)});}} onPointerUp={e=>{if(!drag.current)return;const r=e.currentTarget.getBoundingClientRect(),end=Math.max(0,Math.min(1,(e.clientX-r.left)/r.width)),start=drag.current;drag.current=null;setBox(null);if(Math.abs(end-start.x)*r.width<8)return;const box={x:Math.min(end,start.x),y:Math.min(1-Math.min(.025,14/r.height),Math.max(0,start.y)),w:Math.abs(end-start.x),h:Math.min(.025,14/r.height)};c.edit({page,kind:'area',quote:'',rects:[rotateRect(box,-rotation)],color:c.color});}} onPointerCancel={()=>{drag.current=null;setBox(null);}}>{box&&<span style={{left:box.x*100+'%',top:box.y*100+'%',width:box.w*100+'%',height:box.h*100+'%'}}/>}</div>;
}


export function CommentPanel({c,navigate}:{c:CommentsController;navigate:(p:number)=>void}){
 const [width,setWidth]=useState(()=>{try{const value=Number(localStorage.getItem('pdfstudio.comments.panel-width'));return value>=240&&value<=720?value:320;}catch{return 320;}}),drag=useRef<{x:number;width:number;max:number}|null>(null),panel=useRef<HTMLElement>(null);
 useEffect(()=>{try{localStorage.setItem('pdfstudio.comments.panel-width',String(width));}catch{}},[width]);
 if(!c.enabled||!c.panel||c.view==='hidden')return null;
 const maxWidth=()=>Math.max(240,Math.min(720,(panel.current?.parentElement?.clientWidth||1000)-280));
 const resize=(value:number)=>setWidth(Math.max(240,Math.min(maxWidth(),value)));
 const focus=(n:ReadComment)=>{c.focusNote(n);navigate(n.page);window.setTimeout(()=>document.querySelector<HTMLElement>('[data-note-anchor="'+n.id+'"]')?.scrollIntoView({block:'nearest',inline:'nearest'}),100);};
 return <aside ref={panel} className="read-comments-panel" style={{width,flexBasis:width}} aria-label="Comments panel"><div role="separator" aria-label="Resize comments panel" aria-orientation="vertical" aria-valuenow={Math.min(width,maxWidth())} aria-valuemin={240} aria-valuemax={maxWidth()} tabIndex={0} className="read-comment-resizer" onPointerDown={e=>{e.preventDefault();e.stopPropagation();drag.current={x:e.clientX,width:panel.current!.getBoundingClientRect().width,max:maxWidth()};e.currentTarget.setPointerCapture(e.pointerId);}} onPointerMove={e=>{if(drag.current)setWidth(Math.max(240,Math.min(drag.current.max,drag.current.width+drag.current.x-e.clientX)));}} onPointerUp={()=>{drag.current=null;}} onPointerCancel={()=>{drag.current=null;}} onKeyDown={e=>{if(e.key==='ArrowLeft'||e.key==='ArrowRight'){e.preventDefault();e.stopPropagation();resize(Math.min(width,maxWidth())+(e.key==='ArrowLeft'?20:-20));}if(e.key==='Home'||e.key==='End'){e.preventDefault();e.stopPropagation();resize(e.key==='Home'?240:720);}}}/><header><h2>Comments</h2><button className="icon" aria-label="Close comments panel" onClick={()=>c.setPanel(false)}><X size={16}/></button></header><div className="read-comment-list"><div className="read-comment-bulk" role="group" aria-label="Comment visibility">
  <button aria-label="Show one comment" title="Show one comment" aria-pressed={c.scope==='single'} onClick={()=>c.changeScope('single')}><MessageSquare size={16}/></button>
  <button aria-label="Show selected comments" title="Show selected comments" aria-pressed={c.scope==='selected'} onClick={()=>c.changeScope('selected')}><SquareCheck size={16}/></button>
  <button aria-label="Show all comments" title="Show all comments" aria-pressed={c.scope==='all'} onClick={()=>c.changeScope('all')}><List size={16}/></button>
  <button aria-label="Collapse all comments" title="Collapse all comments" aria-pressed={c.scope==='presentation'} onClick={()=>c.changeScope('presentation')}><ListCollapse size={16}/></button>
 </div>
 {!c.notes.length&&<p>Select text or use the horizontal highlighter from the reading menu.</p>}
 {c.scope==='selected'&&c.notes.length>0&&c.selected.size===0&&<p className="muted">Check the comments you want to show.</p>}
 {c.notes.map((n,index)=><section id={'read-comment-'+n.id} key={n.id} tabIndex={-1} data-note-id={n.id} className={'read-comment-card'+(c.isVisible(n.id)&&(c.scope==='single'||c.active===n.id)?' is-active':'')}>
  <div className="read-comment-heading">
   {c.scope==='selected'&&<input type="checkbox" aria-label={'Select comment '+(index+1)} checked={c.selected.has(n.id)} onChange={e=>{
    const checked=e.target.checked;
    c.setSelected(old=>{const next=new Set(old);if(checked)next.add(n.id);else next.delete(n.id);return next;});
   }}/>}
   {c.scope==='presentation'&&<button className="read-comment-title read-comment-presentation-row"
    aria-label={`Comment ${index+1}, page ${n.page}`} aria-expanded={c.isVisible(n.id)}
    onClick={()=>c.isVisible(n.id)?c.changeScope('presentation'):focus(n)}>
    {c.isVisible(n.id)?<span className={n.quote?'read-comment-excerpt':undefined}>{n.quote||n.text}</span>:
      <><MessageSquare size={14} aria-hidden="true"/><span>Comment {index+1}</span><small>Page {n.page}</small></>}
   </button>}
   {c.scope!=='presentation'&&<button className="read-comment-title" aria-label={'Focus highlight for comment '+(index+1)} title="Focus highlight" onClick={()=>{
    if(c.scope==='selected'&&!c.selected.has(n.id))c.setSelected(old=>new Set([...old,n.id]));
    focus(n);
   }}><span className={n.quote?'read-comment-excerpt':undefined}>
    {n.quote || (c.isVisible(n.id)?n.text:n.text.slice(0,60))}
   </span></button>}
   {c.isVisible(n.id)&&<div className="read-comment-edit-actions" role="group" aria-label={'Actions for comment '+(index+1)}>
    <button aria-label={'Edit comment '+(index+1)} title="Edit comment" disabled={c.busy} onClick={()=>c.edit(n)}><Pencil size={14}/></button>
    <button aria-label={'Remove comment '+(index+1)} title="Remove comment" disabled={c.busy} onClick={()=>{void c.remove([n.id]);}}><Trash2 size={14}/></button>
   </div>}
  </div>
  {c.isVisible(n.id)&&<div className="read-comment-body">{n.quote&&<p>{n.text}</p>}{!!n.images?.length&&<CommentImageGallery images={n.images}/>}</div>}
 </section>)}
 <p className="muted">Save a PDF copy to keep changes.</p></div></aside>;
}

function CommentImageGallery({images}:{images:string[]}){
 const [selected,setSelected]=useState<number|null>(null);
 const src=(index:number)=>'data:image/jpeg;base64,'+images[index];
 const move=(offset:number)=>setSelected(index=>index===null?null:
  Math.max(0,Math.min(images.length-1,index+offset)));
 return <>
  <div className="read-image-gallery" role="group" aria-label="Comment pictures">
   {images.map((_,index)=><button key={index} type="button" className="read-image-thumbnail"
    aria-label={`Enlarge attached image ${index+1}`} onClick={()=>setSelected(index)}>
    <img src={src(index)} alt=""/>
   </button>)}
  </div>
  {selected!==null&&<Dialog title="Comment images" wide onClose={()=>setSelected(null)}>
   <div className="read-image-viewer" onKeyDown={event=>{
    if(event.key!=='ArrowLeft'&&event.key!=='ArrowRight')return;
    event.preventDefault();event.stopPropagation();
    move(event.key==='ArrowLeft'?-1:1);
   }}>
    <div className="read-image-stage">
     <button type="button" className="icon" autoFocus aria-label="Previous image" aria-disabled={selected===0}
      onClick={()=>move(-1)}><ChevronLeft size={20}/></button>
     <img className="read-image-full" src={src(selected)} alt={`Comment attachment ${selected+1}`}/>
     <button type="button" className="icon" aria-label="Next image" aria-disabled={selected===images.length-1}
      onClick={()=>move(1)}><ChevronRight size={20}/></button>
    </div>
    <p className="read-image-position" aria-live="polite">Image {selected+1} of {images.length}</p>
    <div className="read-image-fan" role="group" aria-label="All pictures in this comment">
     {images.map((_,index)=>{
      const offset=index-selected;
      return <button key={index} type="button" className="read-image-fan-item" aria-label={`Show image ${index+1}`}
       aria-current={offset===0?'true':undefined} style={{transform:`translateY(${Math.abs(offset)*3}px) rotate(${offset*4}deg)`}}
       onClick={()=>setSelected(index)}><img src={src(index)} alt=""/></button>;
     })}
    </div>
   </div>
  </Dialog>}
 </>;
}

async function prepareCommentImage(file:File){
 if(!/^image\/(png|jpeg|webp|gif|bmp)$/.test(file.type)||file.size>20*1024*1024)
  throw new Error('Choose a PNG, JPEG, WebP, GIF, or BMP image under 20 MB.');
 const bitmap=await createImageBitmap(file);
 try{
  const canvas=document.createElement('canvas'), scale=Math.min(1,1200/Math.max(bitmap.width,bitmap.height));
  canvas.width=Math.max(1,Math.round(bitmap.width*scale));
  canvas.height=Math.max(1,Math.round(bitmap.height*scale));
  const ctx=canvas.getContext('2d',{alpha:false});
  if(!ctx)throw new Error('Image could not be prepared.');
  ctx.fillStyle='white';
  ctx.fillRect(0,0,canvas.width,canvas.height);
  ctx.drawImage(bitmap,0,0,canvas.width,canvas.height);
  for(const quality of [.85,.65,.45,.25,.1]){
   const payload=canvas.toDataURL('image/jpeg',quality).split(',')[1];
   if(payload&&payload.length<=349524)return payload;
  }
  throw new Error('This image is too detailed to fit. Choose a smaller image.');
 }finally{bitmap.close();}
}

export function CommentComposer({c,onPastedImages}:{c:CommentsController;onPastedImages?:(files:File[])=>void}){
 const [text,setText]=useState(''),[color,setColor]=useState(c.color);const [images,setImages]=useState<string[]>([]),[imageError,setImageError]=useState(''),[preparing,setPreparing]=useState(false);
 const queue=useRef({tail:Promise.resolve(),count:0,pending:0});
 useEffect(()=>{
  setText(c.draft?.text||'');setColor(c.draft?.color||c.color);setImages(c.draft?.images||[]);
  setImageError('');setPreparing(false);
  queue.current.count=c.draft?.images?.length||0;
  return ()=>{queue.current={tail:Promise.resolve(),count:0,pending:0};};
 },[c.draft]);
 if(!c.draft)return null;
 const attach=async(files:File[],pasted=false)=>{
  if(!files.length||c.busy)return;
  const batch=queue.current;
  if(files.length+batch.count>MAX_COMMENT_IMAGES){
   setImageError('Attach at most five pictures per comment. Remove a picture to make room.');
   return;
  }
  batch.count+=files.length;batch.pending++;
  setImageError('');setPreparing(true);
  batch.tail=batch.tail.then(async()=>{
   if(batch!==queue.current)return;
   try{
    const prepared:string[]=[];
    for(const file of files)prepared.push(await prepareCommentImage(file));
    if(batch===queue.current){setImages(current=>[...current,...prepared]);if(pasted)onPastedImages?.(files);}
   }catch(error){
    batch.count-=files.length;
    if(batch===queue.current)setImageError((error as Error).message||'Image could not be opened.');
   }finally{
    batch.pending--;
    if(batch===queue.current&&!batch.pending)setPreparing(false);
   }
  });
  await batch.tail;
 };
 return <Dialog title={c.draft.id?'Edit comment':'Add comment'} onClose={()=>{if(!c.busy)c.setDraft(null);}}><form onSubmit={e=>{e.preventDefault();if(!preparing)void c.saveDraft(text,color,images);}}
 onPaste={e=>{const files=clipboardImages(e.clipboardData);if(files.length){e.preventDefault();void attach(files,true);}}}
 onDragEnter={e=>e.stopPropagation()} onDragLeave={e=>e.stopPropagation()}
 onDragOver={e=>{if(e.dataTransfer.types.includes('Files')){e.preventDefault();e.stopPropagation();}}}
 onDrop={e=>{e.preventDefault();e.stopPropagation();void attach(Array.from(e.dataTransfer.files));}}><p className="muted">{c.draft.quote||'Horizontal highlight'} / Page {c.draft.page}</p><label className="field"><span>Your comment</span><textarea autoFocus required maxLength={10000} value={text} onChange={e=>setText(e.target.value)} rows={5}/></label>
 <div className="read-image-input">
  <label>Attach image <input type="file" multiple accept="image/png,image/jpeg,image/webp,image/gif,image/bmp" disabled={c.busy||preparing||images.length===MAX_COMMENT_IMAGES} onChange={e=>{
   const files=Array.from(e.currentTarget.files||[]);e.currentTarget.value='';void attach(files);
  }}/></label>
  <small>Paste or drop pictures here. {images.length} of {MAX_COMMENT_IMAGES} attached.</small>
  {preparing&&<span role="status">Preparing images...</span>}
  {imageError&&<p role="alert">{imageError}</p>}
  {!!images.length&&<div className="read-image-gallery">{images.map((image,index)=><div className="read-image-draft" key={index}>
   <img src={'data:image/jpeg;base64,'+image} alt={`Attached image ${index+1}`}/>
   <button type="button" className="icon" aria-label={`Remove image ${index+1}`} title="Remove image" disabled={c.busy||preparing}
    onClick={()=>{queue.current.count--;setImages(current=>current.filter((_,i)=>i!==index));setImageError('');}}><X size={14}/></button>
  </div>)}</div>}

 </div>
 <fieldset className="read-highlight-colors"><legend>Highlight color</legend>{highlightColors.map(([name,value])=><button type="button" key={value} aria-label={name+' highlight'} aria-pressed={color===value} style={{background:value}} onClick={()=>setColor(value)}><span className="sr-only">{name}</span>{color===value?<Check size={15}/>:null}</button>)}<label>Custom <input type="color" aria-label="Custom highlight color" value={color} onChange={e=>setColor(e.target.value)}/></label></fieldset>{c.error&&<p role="alert" className="error">{c.error}</p>}<div className="actions"><button type="button" disabled={c.busy} onClick={()=>c.setDraft(null)}>Cancel</button><button className="primary" type="submit" disabled={c.busy||preparing||!text.trim()}>{c.busy?'Saving comment...':'Save comment'}</button></div></form></Dialog>;
}
