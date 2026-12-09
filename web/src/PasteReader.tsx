import {useLayoutEffect,useRef,type ReactNode} from 'react';
import {Clipboard, FileText, Plus, X} from 'lucide-react';
import {TextPreview,TextSourceEditor,type TextPosition,type TextChangeDelta} from './TextPreview';
import {captureMarkdown} from './clipboard';
import type {TextFormat} from './textFormats';

export const formatChoices:Record<TextFormat,string>={
 markdown:'Markdown',text:'Plain text',json:'JSON',sql:'SQL',xml:'XML',csv:'CSV',vtt:'WebVTT',
};
const extensions:Record<TextFormat,string>={markdown:'md',text:'txt',json:'json',sql:'sql',xml:'xml',csv:'csv',vtt:'vtt'};
export type PasteDraft={id:string;name:string;text:string;bytes:number;savedText:string;format:TextFormat;preview:boolean;formatted?:boolean};
export function pasteFilename(draft:PasteDraft){return draft.name+'.'+extensions[draft.format];}

export function PasteRow({draft,active,onSelect,onClose,onNavigate}:{draft:PasteDraft;active:boolean;onSelect:()=>void;onClose:()=>void;onNavigate:(direction:number)=>void}){
 return <div className={'source '+(active?'active':'')}>
  <button className="source-select" data-document-id={draft.id} aria-pressed={active} onClick={onSelect} onKeyDown={event=>{
   if(event.key==='ArrowDown'||event.key==='ArrowUp'){event.preventDefault();onNavigate(event.key==='ArrowDown'?1:-1);}
  }}><Clipboard size={17}/><span>{draft.name}<small>{formatChoices[draft.format]} · {draft.text!==draft.savedText?'Unsaved changes':'Temporary draft'}</small></span></button>
  <button className="icon ghost close-file" aria-label={'Close '+draft.name} onClick={onClose}><X size={14}/></button>
 </div>;
}

export type TextViews={source:TextPosition;preview:TextPosition;view?:string};
type TabItem={id:string;name:string};
export function TextTabs({items,active,onSelect,onAdd}:{items:TabItem[];active:string;onSelect:(id:string)=>void;onAdd:()=>void}){
 const list=useRef<HTMLDivElement>(null);
 useLayoutEffect(()=>{
  const strip=list.current,tab=strip?.querySelector<HTMLButtonElement>('[aria-selected=true]');
  if(!strip||!tab)return;
  const offset=tab.getBoundingClientRect().left-strip.getBoundingClientRect().left;
  if(offset<0)strip.scrollLeft+=offset;
  else if(offset+tab.offsetWidth>strip.clientWidth)strip.scrollLeft+=offset+tab.offsetWidth-strip.clientWidth;
 },[active]);
 return <div className="text-tab-strip"><div ref={list} role="tablist" aria-label="Text documents">
  {items.map((item,index)=><button key={item.id} role="tab" id={'text-tab-'+item.id} aria-selected={active===item.id} aria-controls="text-document-panel"
   tabIndex={active===item.id?0:-1} onClick={()=>onSelect(item.id)} title={item.name} onKeyDown={event=>{
    let next=index;
    if(event.key==='ArrowLeft')next=(index+items.length-1)%items.length;
    else if(event.key==='ArrowRight')next=(index+1)%items.length;
    else if(event.key==='Home')next=0;
    else if(event.key==='End')next=items.length-1;
    else return;
    event.preventDefault();event.stopPropagation();onSelect(items[next].id);
    list.current?.querySelectorAll<HTMLButtonElement>('[role=tab]')[next]?.focus();
   }}>{item.name}</button>)}
 </div><button className="icon" title="New text draft (Ctrl+N)" aria-label="New text draft" onClick={onAdd}><Plus size={16}/></button></div>;
}

export function TextPanel({active,children}:{active?:string;children:ReactNode}){
 return active?<div className="text-panel" id="text-document-panel" role="tabpanel" aria-labelledby={'text-tab-'+active}>{children}</div>:<>{children}</>;
}

export function PasteReader({draft,positions,autoFocus,onChange,onSave,saving}:{draft:PasteDraft;positions:TextViews;autoFocus:boolean;onChange:(patch:Partial<PasteDraft>,delta?:TextChangeDelta)=>boolean;onSave:()=>void;saving:boolean}){
 return <section className={'source-reader paste-reader'+(draft.formatted&&draft.format==='markdown'?' formatted-paste':'')} aria-label={draft.name+' reader'}>
  <div className="source-controls">
   <div className="source-view-tabs" role="group" aria-label="Document view">
    <button aria-pressed={!draft.preview} onClick={()=>onChange({preview:false})}><FileText size={16}/>Source</button>
    <button aria-pressed={draft.preview} onClick={()=>onChange({preview:true})}>Preview</button>
   </div>
   <div className="actions"><label>Format <select value={draft.format} onChange={event=>onChange({format:event.target.value as TextFormat})}>{Object.entries(formatChoices).map(([key,label])=><option key={key} value={key}>{label}</option>)}</select></label>
   <button disabled={saving} onClick={onSave}>Save as…</button></div>
  </div>
  {draft.preview?<TextPreview text={draft.text} format={draft.format} position={positions.preview}/>:<TextSourceEditor
   text={draft.text} format={draft.format} position={positions.source} autoFocus={autoFocus} label="Pasted text source" placeholder="Type or paste text here"
   onFirstPaste={(plain,data)=>{
    const capture=draft.format==='markdown'?captureMarkdown(data,plain):{text:plain,formatted:false};
    if(capture.text)onChange({...capture,preview:true});
   }} onChange={(text,delta)=>onChange({text},delta)}/>}
 </section>;
}
