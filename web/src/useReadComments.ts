import {useEffect,useRef,useState} from 'react';
import {api} from './api';
import type {Doc} from './types';
export type CommentRect={x:number;y:number;w:number;h:number};
export type ReadComment={id:string;page:number;kind:'text'|'area';quote:string;text:string;rects:CommentRect[];color?:string;images?:string[]};
export type CommentDraft=Omit<ReadComment,'id'|'text'> & {id?:string;text?:string};
export type CommentScope='single'|'selected'|'all'|'presentation';
export type CommentView='highlights'|'icons'|'hidden';
export type ScreenAnchor={left:number;top:number;right:number;bottom:number};
export type CommentState={notes:ReadComment[];canUndo:boolean;canRedo:boolean};
export const highlightColors=[['Yellow','#ffde59'],['Green','#79d5a0'],['Blue','#86c8f3'],['Pink','#f59dc4'],['Purple','#b8a1ec']] as const;
export function rotateRect(r:CommentRect,rotation:number):CommentRect{
 switch((rotation%360+360)%360){case 90:return {x:Math.max(0,1-r.y-r.h),y:r.x,w:r.h,h:r.w};case 180:return {x:Math.max(0,1-r.x-r.w),y:Math.max(0,1-r.y-r.h),w:r.w,h:r.h};case 270:return {x:r.y,y:Math.max(0,1-r.x-r.w),w:r.h,h:r.w};default:return r;}
}
export function useReadComments(doc:Doc,enabled:boolean){
 const [notes,setNotes]=useState<ReadComment[]>([]),[ready,setReady]=useState(false),[busy,setBusy]=useState(false),[error,setError]=useState(''),[tool,setTool]=useState<'text'|'area'>('text');
 const preference='pdfstudio.comment-view-v2.'+(doc.fingerprint||doc.id);
 const [view,setView]=useState<CommentView>(()=>{try{const v=localStorage.getItem(preference);return v==='icons'||v==='hidden'?v:'highlights';}catch{return 'highlights';}});
 const [selected,setSelected]=useState<Set<string>>(new Set()),[active,setActive]=useState(''),[panel,setPanel]=useState(false),[draft,setDraft]=useState<CommentDraft|null>(null);
 const [scope,setScope]=useState<CommentScope>('single');
 const singleId=notes.find(note=>note.id===active)?.id ?? notes[0]?.id;
 const isVisible=(id:string)=>scope==='all'||(scope==='single'?id===singleId:scope==='presentation'?id===active:selected.has(id));
 const changeScope=(next:CommentScope)=>{setScope(next);if(next==='presentation')setActive('');dismissPreview();};
 const [pending,setPending]=useState<CommentDraft|null>(null),[selectionAnchor,setSelectionAnchor]=useState<ScreenAnchor|null>(null),[preview,setPreview]=useState<({id:string}&ScreenAnchor)|null>(null),[message,setMessage]=useState(''),[retry,setRetry]=useState(0),[canUndo,setCanUndo]=useState(false),[canRedo,setCanRedo]=useState(false);
 const [color,setColor]=useState(()=>{try{return localStorage.getItem('pdfstudio.highlight-color')||'#ffde59';}catch{return '#ffde59';}});
 const mounted=useRef(true),saving=useRef(false),previewTimer=useRef<number|undefined>(undefined),previewInvoker=useRef<HTMLElement|SVGElement|null>(null);
 const dismissPreview=(restoreFocus=false)=>{clearTimeout(previewTimer.current);if(restoreFocus&&previewInvoker.current?.isConnected)previewInvoker.current.focus({preventScroll:true});setPreview(null);};
 const showPreview=(note:ReadComment,anchor:ScreenAnchor,invoker?:HTMLElement|SVGElement)=>{if(invoker)previewInvoker.current=invoker;clearTimeout(previewTimer.current);setSelectionAnchor(null);setPreview({id:note.id,left:anchor.left,top:anchor.top,right:anchor.right,bottom:anchor.bottom});};
 const keepPreview=()=>clearTimeout(previewTimer.current);
 const leavePreview=()=>{clearTimeout(previewTimer.current);previewTimer.current=window.setTimeout(()=>setPreview(null),180);};
 const apply=(state:CommentState)=>{setNotes(state.notes);setCanUndo(state.canUndo);setCanRedo(state.canRedo);const ids=new Set(state.notes.map(n=>n.id));setActive(old=>ids.has(old)?old:'');setSelected(old=>new Set([...old].filter(id=>ids.has(id))));};
 useEffect(()=>{mounted.current=true;return()=>{mounted.current=false;clearTimeout(previewTimer.current);};},[]);
 useEffect(()=>{if(!enabled)return;let live=true;setReady(false);setError('');api<CommentState>('/documents/'+doc.id+'/comments').then(r=>{if(live){apply(r);setReady(true);}}).catch(e=>{if(live)setError(e.message);});return()=>{live=false;};},[doc.id,doc.revision,enabled,retry]);
 useEffect(()=>{try{localStorage.setItem(preference,view);}catch{}},[view,preference]);
 useEffect(()=>{if(!enabled)return;const escape=(e:KeyboardEvent)=>{if(e.key==='Escape'){const popup=document.getElementById('read-comment-preview');if(popup){e.preventDefault();e.stopImmediatePropagation();}dismissPreview(!!popup?.contains(document.activeElement));setSelectionAnchor(null);}};const move=(e:Event)=>{if(!(e.target instanceof Element)||!e.target.closest('.read-comment-popup')){dismissPreview();setSelectionAnchor(null);}};window.addEventListener('keydown',escape);window.addEventListener('scroll',move,true);window.addEventListener('resize',move);return()=>{window.removeEventListener('keydown',escape);window.removeEventListener('scroll',move,true);window.removeEventListener('resize',move);};},[enabled]);
 const changeView=(next:CommentView)=>{setView(next);dismissPreview();setSelectionAnchor(null);if(next==='hidden')setPanel(false);};
 const focusNote=(note:ReadComment,fromPage=false)=>{dismissPreview();setActive(note.id);setPanel(true);if(view==='hidden')setView('highlights');if(fromPage)requestAnimationFrame(()=>{const card=document.getElementById('read-comment-'+note.id);card?.focus({preventScroll:true});card?.scrollIntoView({block:'nearest'});});};
 const mutate=async(body:unknown,operation='')=>{if(saving.current||!ready)return false;saving.current=true;window.dispatchEvent(new CustomEvent('pdfstudio:comment-write',{detail:{id:doc.id,pending:true}}));setBusy(true);setError('');try{const result=await api<CommentState>('/documents/'+doc.id+'/comments'+operation,body,operation?'POST':'PUT');window.dispatchEvent(new CustomEvent('pdfstudio:comments-changed',{detail:{id:doc.id}}));if(mounted.current){apply(result);dismissPreview();setSelectionAnchor(null);setMessage(operation?('Comment change '+(operation==='/undo'?'undone.':'redone.')):'Comment updated. Save a PDF copy to keep changes.');}return true;}catch(e){if(mounted.current)setError((e as Error).message);return false;}finally{saving.current=false;window.dispatchEvent(new CustomEvent('pdfstudio:comment-write',{detail:{id:doc.id,pending:false}}));if(mounted.current)setBusy(false);}};
 const commit=(next:ReadComment[])=>mutate({notes:next});
 const undo=()=>mutate({},'/undo'),redo=()=>mutate({},'/redo');
 const remove=async(ids:string[])=>{if(!ids.length)return false;return commit(notes.filter(n=>!ids.includes(n.id)));};
 const edit=(note:CommentDraft)=>{dismissPreview();setSelectionAnchor(null);setDraft(note);};
 const saveDraft=async(text:string,chosenColor:string,images?:string[])=>{if(!draft||!text.trim())return;const note:ReadComment={...draft,id:draft.id||crypto.randomUUID(),text:text.trim(),color:chosenColor,images};const next=draft.id?notes.map(n=>n.id===draft.id?note:n):[...notes,note];if(await commit(next)&&mounted.current){setDraft(null);setPending(null);window.getSelection()?.removeAllRanges();setTool('text');setView('highlights');setActive(note.id);if(scope==='selected')setSelected(old=>new Set([...old,note.id]));setColor(chosenColor);try{localStorage.setItem('pdfstudio.highlight-color',chosenColor);}catch{}}};
 return {enabled,notes,scope,changeScope,isVisible,ready,busy,error,setError,tool,setTool,view,changeView,selected,setSelected,active,setActive,panel,setPanel,draft,setDraft,pending,setPending,selectionAnchor,setSelectionAnchor,preview,showPreview,dismissPreview,keepPreview,leavePreview,message,setMessage,focusNote,commit,saveDraft,edit,remove,undo,redo,canUndo,canRedo,color,retry:()=>setRetry(v=>v+1)};
}
export type CommentsController=ReturnType<typeof useReadComments>;
