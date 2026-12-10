import {FileText} from 'lucide-react';
import {TextPreview,TextSourceEditor,type TextPosition,type TextChangeDelta} from './TextPreview';
import {captureMarkdown} from './clipboard';
import type {TextFormat} from './textFormats';

export const formatChoices:Record<TextFormat,string>={
 markdown:'Markdown',text:'Plain text',json:'JSON',sql:'SQL',xml:'XML',csv:'CSV',vtt:'WebVTT',
};
const extensions:Record<TextFormat,string>={markdown:'md',text:'txt',json:'json',sql:'sql',xml:'xml',csv:'csv',vtt:'vtt'};
export type PasteDraft={id:string;name:string;text:string;bytes:number;savedText:string;format:TextFormat;preview:boolean;formatted?:boolean};
export function pasteFilename(draft:PasteDraft){return draft.name+'.'+extensions[draft.format];}

export type TextViews={source:TextPosition;preview:TextPosition;view?:string};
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
