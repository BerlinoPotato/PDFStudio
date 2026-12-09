import {useEffect,useRef} from 'react';
import {Clipboard, FileText, X} from 'lucide-react';
import {TextPreview} from './TextPreview';
import type {TextFormat} from './textFormats';

export const formatChoices:Record<TextFormat,string>={
 markdown:'Markdown',text:'Plain text',json:'JSON',sql:'SQL',xml:'XML',csv:'CSV',vtt:'WebVTT',
};
const extensions:Record<TextFormat,string>={markdown:'md',text:'txt',json:'json',sql:'sql',xml:'xml',csv:'csv',vtt:'vtt'};
export type PasteDraft={id:string;name:string;text:string;savedText:string;format:TextFormat;preview:boolean};
export function pasteFilename(draft:PasteDraft){return draft.name+'.'+extensions[draft.format];}

export function PasteRow({draft,active,onSelect,onClose,onNavigate}:{draft:PasteDraft;active:boolean;onSelect:()=>void;onClose:()=>void;onNavigate:(direction:number)=>void}){
 return <div className={'source '+(active?'active':'')}>
  <button className="source-select" aria-pressed={active} onClick={onSelect} onKeyDown={event=>{
   if(event.key==='ArrowDown'||event.key==='ArrowUp'){event.preventDefault();onNavigate(event.key==='ArrowDown'?1:-1);}
  }}><Clipboard size={17}/><span>{draft.name}<small>{formatChoices[draft.format]} · {draft.text!==draft.savedText?'Unsaved changes':'Temporary draft'}</small></span></button>
  <button className="icon ghost close-file" aria-label={'Close '+draft.name} onClick={onClose}><X size={14}/></button>
 </div>;
}

export function PasteReader({draft,onChange,onSave,saving}:{draft:PasteDraft;onChange:(patch:Partial<PasteDraft>)=>void;onSave:()=>void;saving:boolean}){
 const editor=useRef<HTMLTextAreaElement>(null);
 useEffect(()=>{if(!draft.preview)editor.current?.focus();},[draft.id,draft.preview]);
 return <section className="source-reader paste-reader" aria-label={draft.name+' reader'}>
  <div className="source-controls">
   <div className="source-view-tabs" role="group" aria-label="Document view">
    <button aria-pressed={!draft.preview} onClick={()=>onChange({preview:false})}><FileText size={16}/>Source</button>
    <button aria-pressed={draft.preview} onClick={()=>onChange({preview:true})}>Preview</button>
   </div>
   <div className="actions"><label>Format <select value={draft.format} onChange={event=>onChange({format:event.target.value as TextFormat})}>{Object.entries(formatChoices).map(([key,label])=><option key={key} value={key}>{label}</option>)}</select></label>
   <button disabled={saving} onClick={onSave}>Save as…</button></div>
  </div>
  {draft.preview?<TextPreview text={draft.text} format={draft.format}/>:<textarea ref={editor} className="source-text-editor" aria-label="Pasted text source" placeholder="Type or paste text here" spellCheck={false} value={draft.text}
   onPaste={event=>{
    const text=event.clipboardData.getData('text/plain');
    if(!draft.text&&text){event.preventDefault();onChange({text,preview:true});}
   }} onChange={event=>onChange({text:event.target.value})}/>}
 </section>;
}
