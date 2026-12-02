import {Fragment,useId,useLayoutEffect,useEffect,useRef,useState,type MouseEvent as ReactMouseEvent,type KeyboardEvent} from 'react';
import {Check,ChevronLeft,ChevronRight} from 'lucide-react';
import './ActionMenu.css';

export type MenuAction={label:string;groupStart?:boolean;run?:()=>void;checked?:boolean;disabled?:boolean;danger?:boolean;children?:MenuAction[]};
type Anchor={x:number;y:number;returnTo:HTMLElement|null};
export function useActionMenu(){
 const [anchor,setAnchor]=useState<Anchor|null>(null);
 const id=useId();
 return {id,anchor,close:()=>setAnchor(null),open:!!anchor,
  button(event:ReactMouseEvent<HTMLElement>){const rect=event.currentTarget.getBoundingClientRect();setAnchor(anchor?null:{x:rect.left,y:rect.bottom+6,returnTo:event.currentTarget});},
  context(event:ReactMouseEvent<HTMLElement>){
   if((event.target as Element).closest('input,textarea,select,[contenteditable]:not([contenteditable="false"])'))return;
   event.preventDefault();event.stopPropagation();
   const rect=event.currentTarget.getBoundingClientRect();
   setAnchor({x:event.clientX||rect.left+20,y:event.clientY||rect.top+20,returnTo:event.currentTarget});
  },
 };
}
export function ActionMenu({menu,items,label}:{menu:ReturnType<typeof useActionMenu>;items:MenuAction[];label:string}){
 return menu.anchor?<MenuPanel key={`${menu.anchor.x},${menu.anchor.y}`} id={menu.id} anchor={menu.anchor} items={items} label={label} close={menu.close}/>:null;
}
function MenuPanel({id,anchor,items,label,close}:{id:string;anchor:Anchor;items:MenuAction[];label:string;close:()=>void}){
 const ref=useRef<HTMLDivElement>(null),[path,setPath]=useState<number[]>([]);
 let current=items,title=label;
 for(const index of path){title=current[index].label;current=current[index].children!;}
 const buttons=()=>Array.from(ref.current?.querySelectorAll<HTMLButtonElement>('button:not(:disabled)')||[]);
 const dismiss=(restore=true)=>{close();if(restore&&anchor.returnTo?.isConnected)anchor.returnTo.focus({preventScroll:true});};
 useLayoutEffect(()=>{
  const panel=ref.current!;panel.showPopover();
  const rect=panel.getBoundingClientRect();
  panel.style.left=`${Math.max(8,Math.min(anchor.x,window.innerWidth-rect.width-8))}px`;
  panel.style.top=`${Math.max(8,Math.min(anchor.y,window.innerHeight-rect.height-8))}px`;
  buttons()[0]?.focus({preventScroll:true});
 },[path,anchor]);
 useEffect(()=>{
  const outside=(event:PointerEvent)=>{if(!ref.current?.contains(event.target as Node)&&!(anchor.returnTo?.matches('button')&&anchor.returnTo.contains(event.target as Node)))dismiss(false);};
  const resize=()=>dismiss();
  const scroll=(event:Event)=>{if(!ref.current?.contains(event.target as Node))dismiss(false);};
  const focus=(event:FocusEvent)=>{if(!ref.current?.contains(event.target as Node)&&event.target!==anchor.returnTo)dismiss(false);};
  document.addEventListener('pointerdown',outside,true);document.addEventListener('focusin',focus);window.addEventListener('resize',resize);window.addEventListener('scroll',scroll,true);
  return()=>{document.removeEventListener('pointerdown',outside,true);document.removeEventListener('focusin',focus);window.removeEventListener('resize',resize);window.removeEventListener('scroll',scroll,true);};
 },[anchor]);
 function key(event:KeyboardEvent){
  event.stopPropagation();
  const all=buttons(),index=all.indexOf(document.activeElement as HTMLButtonElement);
  if(event.key==='Escape'){event.preventDefault();dismiss();}
  else if(event.key==='Tab'){dismiss();}
  else if(event.key==='ArrowDown'||event.key==='ArrowUp'){event.preventDefault();all[(index+(event.key==='ArrowDown'?1:-1)+all.length)%all.length]?.focus();}
  else if(event.key==='Home'||event.key==='End'){event.preventDefault();all[event.key==='Home'?0:all.length-1]?.focus();}
  else if(event.key==='ArrowLeft'&&path.length){event.preventDefault();setPath(path.slice(0,-1));}
  else if(event.key==='ArrowRight'&&(document.activeElement as HTMLElement)?.getAttribute('aria-haspopup')==='menu'){event.preventDefault();(document.activeElement as HTMLElement).click();}
 }
 return <div id={id} ref={ref} popover="manual" className="action-menu" role="menu" aria-label={title} onKeyDown={key} onContextMenu={event=>event.preventDefault()}>
  {path.length>0&&<button role="menuitem" className="menu-back" onClick={()=>setPath(path.slice(0,-1))}><ChevronLeft size={16}/>{title}</button>}
  {current.map((item,index)=><Fragment key={item.label}>{item.groupStart&&<div role="separator" className="action-menu-divider"/>}<button role={item.checked===undefined?'menuitem':'menuitemradio'} aria-checked={item.checked} aria-haspopup={item.children?'menu':undefined} disabled={item.disabled} className={item.danger?'danger':''} onClick={()=>{if(item.children)setPath([...path,index]);else{dismiss();item.run?.();}}}>
   <span className="menu-check">{item.checked&&<Check size={15} aria-hidden="true"/>}</span><span>{item.label}</span>{item.children&&<ChevronRight size={15} aria-hidden="true"/>}
  </button></Fragment>)}
 </div>;
}
