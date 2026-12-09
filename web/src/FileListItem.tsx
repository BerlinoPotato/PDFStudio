import {useEffect,useRef,useState} from 'react';
import {Files,X} from 'lucide-react';
import {ActionMenu,useActionMenu} from './ActionMenu';
import type {Doc} from './types';

export function FileListItem({doc,active,canOpenWindow,disabled,onSelect,onClose,onNewWindow,onNavigate,onSave,saveDisabled}:{doc:Doc;active:boolean;canOpenWindow:boolean;disabled:boolean;onSelect:()=>void;onClose:()=>void;onNewWindow:(drag:boolean)=>void;onNavigate:(direction:number)=>void;onSave?:()=>void;saveDisabled?:boolean}){
 const menu=useActionMenu(),button=useRef<HTMLButtonElement>(null);
 const gesture=useRef<{id:number;x:number;y:number;moved:boolean}|null>(null),suppressClick=useRef(false);
 const [dragging,setDragging]=useState(false);
 function cancel(){const current=gesture.current;gesture.current=null;setDragging(false);if(current&&button.current?.hasPointerCapture(current.id))button.current.releasePointerCapture(current.id);}
 useEffect(()=>{
  const escape=(event:KeyboardEvent)=>{if(event.key==='Escape'&&gesture.current){event.preventDefault();suppressClick.current=true;cancel();}};
  window.addEventListener('keydown',escape,true);
  return()=>window.removeEventListener('keydown',escape,true);
 },[]);
 return <div className={'source '+(active?'active':'')+(dragging?' dragging-source':'')}>
  <button ref={button} className="source-select" data-document-id={doc.id} aria-pressed={active} aria-haspopup="menu" aria-expanded={menu.open} aria-controls={menu.open?menu.id:undefined}
   title={canOpenWindow?'Up / Down: switch files. Right-click or drag outside to open in a new window.':'Up / Down: switch files. Right-click for file actions.'}
   onClick={event=>{if(suppressClick.current){event.preventDefault();suppressClick.current=false;return;}onSelect();}}
   onContextMenu={menu.context}
   onKeyDown={event=>{
    if(event.key==='ContextMenu'||(event.shiftKey&&event.key==='F10')){event.preventDefault();button.current?.dispatchEvent(new window.MouseEvent('contextmenu',{bubbles:true}));}
    else if(!event.altKey&&!event.ctrlKey&&!event.metaKey&&!event.shiftKey&&(event.key==='ArrowUp'||event.key==='ArrowDown')){event.preventDefault();event.stopPropagation();onNavigate(event.key==='ArrowDown'?1:-1);}
   }}
   onPointerDown={event=>{
    suppressClick.current=false;
    if(event.button!==0||event.pointerType==='touch'||!canOpenWindow||disabled)return;
    gesture.current={id:event.pointerId,x:event.clientX,y:event.clientY,moved:false};
    event.currentTarget.setPointerCapture(event.pointerId);
   }}
   onPointerMove={event=>{const current=gesture.current;if(current&&Math.hypot(event.clientX-current.x,event.clientY-current.y)>8){current.moved=true;setDragging(true);}}}
   onPointerUp={event=>{
    const current=gesture.current;if(!current)return;
    const outside=event.clientX<0||event.clientY<0||event.clientX>=window.innerWidth||event.clientY>=window.innerHeight;
    suppressClick.current=current.moved;cancel();
    if(current.moved&&outside)onNewWindow(true);
   }}
   onPointerCancel={()=>{suppressClick.current=true;cancel();}}
   onLostPointerCapture={cancel}
  ><Files size={17}/><span>{doc.name}<small>{doc.pages.length?`${doc.pages.length} PDF pages`:doc.sourceKind==='html'?'HTML · read original':'Text · read original'} · {(doc.size/1024).toLocaleString(undefined,{maximumFractionDigits:0})} KB</small></span></button>
  <button className="icon ghost close-file" aria-label={`Close ${doc.name}`} onClick={onClose}><X size={14}/></button>
  <ActionMenu menu={menu} label="File actions" items={[
   {label:'Open in new window',disabled:disabled||!canOpenWindow,run:()=>onNewWindow(false)},
   ...(onSave?[{label:'Save as PDF…',disabled:disabled||saveDisabled,run:onSave}]:[]),
   {label:'Close file',disabled,run:onClose},
  ]}/>
  {dragging&&<div className="file-drag-hint" role="status">Release outside to open in a new window · Esc to cancel</div>}
 </div>;
}
