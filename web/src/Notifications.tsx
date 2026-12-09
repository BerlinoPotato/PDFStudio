import {useEffect,useRef,useState} from 'react';
import {createPortal} from 'react-dom';
import {History,AlertCircle,AlertTriangle,CheckCircle2,Info,Loader2,X} from 'lucide-react';
import type {Artifact} from './types';

export type Notice = {
 id:string;tone:'success'|'info'|'warning'|'error';title:string;message?:string;details?:string;
 action?:{label:string;onClick:()=>void};download?:Artifact;duration?:number;
};

function duration(notice:Notice){return notice.duration??(notice.tone==='warning'||notice.tone==='error'?12000:6000);}

function Toast({notice,onDismiss,onExpire}:{notice:Notice;onDismiss:(id:string)=>void;onExpire:(notice:Notice)=>void}){
 const [hovered,setHovered]=useState(false),[focused,setFocused]=useState(false),[expanded,setExpanded]=useState(false);
 const expire=useRef(onExpire);expire.current=onExpire;
 const remaining=useRef(duration(notice));
 useEffect(()=>{remaining.current=duration(notice);setExpanded(false);},[notice]);
 useEffect(()=>{
  if(hovered||focused||expanded||remaining.current<=0)return;
  const start=Date.now(),timer=window.setTimeout(()=>expire.current(notice),remaining.current);
  return()=>{window.clearTimeout(timer);remaining.current=Math.max(0,remaining.current-(Date.now()-start));};
 },[notice,hovered,focused,expanded]);
 const Icon=notice.tone==='success'?CheckCircle2:notice.tone==='error'?AlertCircle:notice.tone==='warning'?AlertTriangle:Info;
 return <article className={'toast toast-'+notice.tone} onPointerEnter={()=>setHovered(true)} onPointerLeave={()=>setHovered(false)} onFocusCapture={()=>setFocused(true)} onBlurCapture={e=>{if(!e.currentTarget.contains(e.relatedTarget as Node|null))setFocused(false);}}>
  <Icon size={21} aria-hidden="true"/>
  <div className="toast-content">
   <div role={notice.tone==='error'?'alert':'status'} aria-live={notice.tone==='error'?'assertive':'polite'} aria-atomic="true"><strong>{notice.title}</strong>{notice.message&&<p>{notice.message}</p>}</div>
   {(notice.action||notice.download||notice.details)&&<div className="toast-actions">
    {notice.action&&<button className="link" onClick={notice.action.onClick}>{notice.action.label}</button>}
    {notice.download&&<a href={notice.download.url} download={notice.download.name}>Download</a>}
    {notice.details&&<button className="link" aria-expanded={expanded} onClick={()=>setExpanded(value=>!value)}>{expanded?'Hide details':'View details'}</button>}
   </div>}
   {expanded&&<pre className="toast-details">{notice.details}</pre>}
  </div>
  <button className="icon ghost toast-dismiss" aria-label={'Dismiss '+notice.title} onClick={()=>onDismiss(notice.id)}><X size={16} aria-hidden="true"/></button>
 </article>;
}

export function Notifications({notices,onDismiss,progress,cancel}:{notices:Notice[];onDismiss:(id:string)=>void;progress?:{title:string;detail?:string;value?:number|null;max?:number;elapsed?:number}|null;cancel?:{label:string;disabled:boolean;onClick:()=>void}}){
 const [showProgress,setShowProgress]=useState(false),working=!!progress;
 useEffect(()=>{if(!working){setShowProgress(false);return;}const timer=window.setTimeout(()=>setShowProgress(true),250);return()=>window.clearTimeout(timer);},[working]);
 const [archived,setArchived]=useState<Set<Notice>>(()=>new Set()),[historyOpen,setHistoryOpen]=useState(false);
 useEffect(()=>{
  setArchived(old=>{
   if([...old].every(item=>notices.includes(item)))return old;
   return new Set([...old].filter(item=>notices.includes(item)));
  });
 },[notices]);
 const recent=notices.filter(item=>archived.has(item));
 function expire(item:Notice){
  if((item.tone==='error'||item.tone==='warning'||item.download)&&(item.action||item.download))setArchived(items=>new Set([...items,item]));
  else onDismiss(item.id);
 }
 const history=recent.length>0&&<div className="notice-history">
  <button className="ghost" aria-label="Recent notification actions" aria-expanded={historyOpen} onClick={()=>setHistoryOpen(value=>!value)}><History size={16}/>Recent actions</button>
  {historyOpen&&<div className="notice-history-panel" role="region" aria-label="Recent notification actions">
   {recent.map(item=><div key={item.id}><strong>{item.title}</strong>{item.message&&<p>{item.message}</p>}
    {item.action&&<button onClick={()=>{setHistoryOpen(false);item.action?.onClick();}}>{item.action.label}</button>}
    {item.download&&<a href={item.download.url} download={item.download.name}>Download</a>}
    <button className="icon ghost" aria-label={'Dismiss '+item.title} onClick={()=>onDismiss(item.id)}><X size={14}/></button>
   </div>)}
  </div>}
 </div>;
 const historySlot=document.getElementById('recent-notification-actions');
 return <section className="notification-stack" aria-label="Notifications">
  {progress&&showProgress&&<article className="toast toast-progress"><Loader2 className="spin" size={21} aria-hidden="true"/><div className="toast-content"><strong role="status" aria-live="polite">{progress.title}</strong>{progress.detail&&<p>{progress.detail}</p>}{progress.max!==undefined&&<progress aria-label="Import progress" max={progress.max} value={progress.value??undefined}/>} {progress.elapsed!==undefined&&<small aria-hidden="true">{progress.elapsed}s elapsed</small>}{cancel&&<div className="toast-actions"><button disabled={cancel.disabled} onClick={cancel.onClick}>{cancel.label}</button></div>}</div></article>}
  {historySlot?createPortal(history,historySlot):history}
  {notices.filter(item=>!archived.has(item)).map(notice=><Toast key={notice.id} notice={notice} onDismiss={onDismiss} onExpire={expire}/>)}
 </section>;
}
