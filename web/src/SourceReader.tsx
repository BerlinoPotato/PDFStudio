import {useEffect,useRef,useState} from 'react';
import {FileText,Layers,Pencil,Settings2} from 'lucide-react';
import {api} from './api';
import {TextPreview,TextSourceEditor,MarkdownArticle,SectionNav,SectionSurface,type TextPosition} from './TextPreview';
import {PAGE_CHARS,initialContext,type JsonContext} from './textWindows';
import {textFormatForName,type TextFormat} from './textFormats';
import {Reader,type ReadingControls} from './Reader';
import {Field} from './ui';
import type {Doc} from './types';

export type PageLayout={paper:string;orientation:string;fontSize:number;wrap:boolean};
export type SourceDraft={content:string;options:PageLayout};
type SourceContent={text:string;html:string;encoding:string;kind:string;layout:PageLayout;warnings:string[];revision?:number;paged?:boolean;totalChars?:number;offset?:number;jsonContext?:JsonContext;markdownFence?:string};
type Props={readingControls?:ReadingControls;onPastedImages?:(files:File[])=>void;onSavePdf?:()=>void;saveDisabled?:boolean;doc:Doc;draft?:SourceDraft;onDraft:(draft:SourceDraft|undefined)=>void;onPrepare:(draft?:SourceDraft)=>void;preparing:boolean;onError:(message:string)=>void;onFocusChange:(active:boolean)=>void;positions?:{source:TextPosition;preview:TextPosition;view?:string}};

function RemoteSections({doc,initial,format,sourceView,position}:{doc:Doc;initial:SourceContent;format:TextFormat;sourceView:boolean;position:TextPosition}){
 const pages=Math.max(1,Math.ceil((initial.totalChars||0)/PAGE_CHARS));
 const [page,setPage]=useState(()=>Math.min(position.current,pages-1));
 const [part,setPart]=useState<SourceContent|null>(null),[error,setError]=useState(''),[attempt,retry]=useState(0);
 const offset=page*PAGE_CHARS;
 useEffect(()=>{
  let active=true;setError('');
  if(page!==0)api<SourceContent>('/documents/'+doc.id+'/source?offset='+offset+'&limit='+PAGE_CHARS).then(value=>{
    if(active)setPart(value);
  }).catch(()=>{if(active)setError('This section could not be opened.');});
  return ()=>{active=false;};
 },[doc.id,doc.revision,page,attempt]);
 const chunk=page===0?initial:part?.offset===offset?part:null;
 function go(next:number){if(next===page)return;position.current=next;position.scrollTop=0;setPage(next);}
 // Backend offsets count Unicode code points. Only the first default response needs trimming.
 const text=chunk?(page===0?Array.from(chunk.text).slice(0,PAGE_CHARS).join(''):chunk.text):'';
 return <><SectionNav page={page} pages={pages} onPage={go}/><SectionSurface page={page} pages={pages} onPage={go} position={position}>
  {error?<p role="status">{error} <button onClick={()=>retry(n=>n+1)}>Retry section</button></p>:chunk?
    <TextPreview text={text} format={format} source={sourceView} documentId={initial.kind==='markdown'?doc.id:undefined}
      fragment={{json:chunk.jsonContext||initialContext().json,markdownFence:chunk.markdownFence||''}}/>:<p role="status">Opening section...</p>}
 </SectionSurface></>;
}

export function SourceReader({doc,readingControls,draft,onDraft,onPrepare,preparing,onError,onFocusChange,positions,onSavePdf,saveDisabled,onPastedImages}:Props){
 const ownPositions=useRef({source:{current:0},preview:{current:0},view:'original'});
 const reading=positions||ownPositions.current;
 const [source,setSource]=useState<SourceContent|null>(null),[view,setView]=useState(reading.view||'original'),[settings,setSettings]=useState(false);
 const [loadingFull,setLoadingFull]=useState(false),[fullText,setFullText]=useState<string|null>(null),[loadFailed,setLoadFailed]=useState(false),[attempt,retry]=useState(0);
 const editing=view==='editing',format=doc.sourceKind==='markdown'?'markdown':textFormatForName(doc.name);
 const formatted=doc.sourceKind!=='html'&&format!=='text';
 const revision=useRef(doc.revision||0),identity=useRef(0);
 function display(next:string){reading.view=next;setView(next);}
 useEffect(()=>{
  const generation=++identity.current;setLoadFailed(false);setFullText(null);setLoadingFull(false);
  api<SourceContent>('/documents/'+doc.id+'/source').then(value=>{
   if(generation===identity.current)setSource({...value,revision:doc.revision||0});
  }).catch(()=>{if(generation===identity.current)setLoadFailed(true);});
  if((doc.revision||0)!==revision.current){revision.current=doc.revision||0;display('pdf');}
  return ()=>{identity.current++;};
 },[doc.id,doc.revision,attempt]);
 const ready=!!source&&source.revision===(doc.revision||0);
 const original=source?.paged?fullText:source?.text;
 const current=draft||(source&&ready&&typeof original==='string'?{content:original,options:source.layout}:null);
 async function withOriginal(action:()=>void){
  if(!source||loadingFull)return;
  if(!source.paged||fullText!==null){action();return;}
  const generation=identity.current;
  setLoadingFull(true);
  try{
   const value=await api<SourceContent>('/documents/'+doc.id+'/source?full=1');
   if(generation===identity.current){setFullText(value.text);action();}
  }catch{if(generation===identity.current)onError('The complete working copy could not be opened. Retry to edit this file.');}
  finally{if(generation===identity.current)setLoadingFull(false);}
 }
 useEffect(()=>{
  if(editing&&source?.paged&&!draft&&fullText===null)void withOriginal(()=>{});
 },[source,editing]);
 function change(patch:Partial<SourceDraft>){if(!source||!current)return;const next={...current,...patch};onDraft(next.content===original&&JSON.stringify(next.options)===JSON.stringify(source.layout)?undefined:next);}
 function pdfPreview(){if(!doc.pages.length||draft){onPrepare(draft);return;}display('pdf');}
 function content(){
  if(loadFailed)return <div role="status">The document source could not be opened. <button onClick={()=>retry(n=>n+1)}>Retry reader</button></div>;
  if(!source||!ready)return <div className="empty muted">Opening document...</div>;
  const raw=view==='source'||source.kind==='text'&&!formatted;
  const position=raw?reading.source:reading.preview;
  if(editing&&current)return <TextSourceEditor text={current.content} format={format} position={reading.source} onChange={content=>change({content})} autoFocus disabled={preparing} label="Working text copy"/>;
  if(view==='pdf'&&doc.pages.length)return <Reader key={doc.id+'-'+doc.revision} doc={doc} readingControls={readingControls} onPastedImages={onPastedImages} onSavePdf={onSavePdf} saveDisabled={saveDisabled} focusAvailable onFocusChange={onFocusChange}/>;
  if(source.paged&&!draft)return <RemoteSections key={view} doc={doc} initial={source} format={format} sourceView={raw} position={position}/>;
  const text=current?.content??source.text;
  if(source.kind==='html')return <iframe className="source-html" title={doc.name+' original content'} sandbox="" referrerPolicy="no-referrer" srcDoc={source.html}/>;
  if(source.kind==='markdown'&&!raw&&text===source.text&&text.length<=PAGE_CHARS&&source.html){
    return <SectionSurface page={0} pages={1} onPage={()=>{}} position={position}><MarkdownArticle html={source.html}/></SectionSurface>;
  }
  return <TextPreview key={view} text={text} source={raw} format={format} position={position} documentId={source.kind==='markdown'?doc.id:undefined}/>;
 }
 return <section className="source-reader" aria-label={doc.name+' reader'}>
  <div className="source-controls">
   <div className="source-view-tabs" role="group" aria-label="Document view"><button aria-pressed={view==='original'&&!editing} onClick={()=>display('original')}><FileText size={16} aria-hidden="true"/>{source?.kind==='html'?'Read original':formatted?'Preview':'Read text'}</button>{formatted&&<button aria-pressed={view==='source'&&!editing} onClick={()=>display('source')}>Source</button>}<button aria-pressed={view==='pdf'&&!editing} disabled={preparing} onClick={pdfPreview}><Layers size={16} aria-hidden="true"/>{doc.pages.length?'PDF preview':'Prepare PDF'}</button></div>
   <div className="actions"><button aria-expanded={settings} disabled={loadingFull} onClick={()=>{if(settings)setSettings(false);else void withOriginal(()=>setSettings(true));}}><Settings2 size={16} aria-hidden="true"/>PDF layout</button>{source&&source.kind!=='html'&&<button disabled={preparing||!ready||loadingFull} aria-pressed={editing} onClick={()=>{if(editing)display('original');else void withOriginal(()=>display('editing'));}}><Pencil size={16} aria-hidden="true"/>Edit text</button>}</div>
  </div>
  {source?.kind==='html'&&<p className="source-caption">Drop the original file onto PDF Studio for Windows to play interactive HTML or edit a copy. For a static PDF, include local images and styles with the HTML and choose Prepare PDF.</p>}
  {source?.warnings.length? <details className="source-notes"><summary>Preview notes · {source.warnings.length}</summary>{source.warnings.map(note=><p key={note}>{note}</p>)}</details>:null}
  {settings&&current&&<fieldset className="source-layout" disabled={preparing}><legend>PDF layout</legend><Field label="Paper"><select value={current.options.paper} onChange={e=>change({options:{...current.options,paper:e.target.value}})}><option>A4</option><option>Letter</option><option>Legal</option></select></Field><Field label="Orientation"><select value={current.options.orientation} onChange={e=>change({options:{...current.options,orientation:e.target.value}})}><option value="portrait">Portrait</option><option value="landscape">Landscape</option></select></Field>{source?.kind!=='html'&&<><Field label="Font size"><input type="number" min={8} max={24} value={current.options.fontSize} onChange={e=>change({options:{...current.options,fontSize:Number(e.target.value)}})}/></Field><label className="check"><input type="checkbox" checked={current.options.wrap} onChange={e=>change({options:{...current.options,wrap:e.target.checked}})}/>Wrap long lines</label></>}<button className="primary" onClick={()=>onPrepare(draft)}>{doc.pages.length?'Update PDF preview':'Prepare PDF'}</button></fieldset>}
  {draft&&<div className="source-draft-notice"><span>Text or layout changes are pending. Update the PDF preview to include them in exports.</span><button disabled={preparing} onClick={()=>onPrepare(draft)}>Update PDF preview</button><button className="ghost" disabled={preparing} onClick={()=>onDraft(undefined)}>Discard changes</button></div>}
  {loadingFull&&<p role="status">Opening complete working copy...</p>}
  {content()}
  {source&&view!=='pdf'&&<p className="source-caption">{source.kind==='html'?'Static HTML reader':source.kind==='markdown'?'Formatted Markdown':'Text reader'} · {source.encoding} · source files are preserved</p>}
 </section>;
}
