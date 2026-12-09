import {createElement, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode} from 'react';
import {api} from './api';
import {csvRows, jsonTokens, sqlTokens, vttCues, xmlTokens, type TextFormat, type Token} from './textFormats';
import {PAGE_CHARS, buildPageContext, initialContext, markdownSection, pageBounds, windowSyntax, type PageContext} from './textWindows';
import './TextPreview.css';

export type {TextFormat} from './textFormats';
export type TextPosition = {current:number; scrollTop?:number; selectionStart?:number; selectionEnd?:number};

function tokenNodes(tokens:Token[]) {
  const nodes:ReactNode[]=[];
  let plain='';
  for(const {value,kind} of tokens) {
    if(!kind) {plain+=value;continue;}
    if(plain){nodes.push(plain);plain='';}
    nodes.push(<span key={nodes.length} className={'text-token-'+kind}>{value}</span>);
  }
  if(plain)nodes.push(plain);
  return nodes;
}
export function TextHighlight({text,format,context}:{text:string;format:TextFormat;context?:PageContext}){
  return <>{tokenNodes(windowSyntax(text,format,context||initialContext(),false))}</>;
}
function PlainPreview({text,note}:{text:string;note?:string}) {
  return <div className="text-preview">{note&&<p className="source-caption">{note}</p>}<pre tabIndex={0}>{text}</pre></div>;
}

// Only build inert reader elements from the server-sanitized Markdown. Large sections share
// the outer scroll container, so wheel and keyboard navigation can continue between them.
const markdownTags=new Set('p br hr h1 h2 h3 h4 h5 h6 blockquote ul ol li dl dt dd table thead tbody tfoot tr td th pre code em strong b i del s sub sup kbd div span a'.split(' '));
function staticMarkdown(html:string):ReactNode {
  const template=document.createElement('template');
  template.innerHTML=html;
  function render(node:Node,key:number):ReactNode {
    if(node.nodeType===3)return node.textContent;
    if(node.nodeType!==1)return null;
    const el=node as Element, tag=el.tagName.toLowerCase();
    if(tag==='img'){
      const src=el.getAttribute('src')||'',alt=el.getAttribute('alt')||'';
      return /^data:image\/(?:png|jpeg|gif|webp);base64,/i.test(src)?<img key={key} src={src} alt={alt}/>:alt;
    }
    if(['style','script','link','meta','iframe','object','svg','template','noscript','title'].includes(tag))return null;
    const children=Array.from(el.childNodes,render);
    if(!markdownTags.has(tag))return children;
    const props:{key:number;colSpan?:number;rowSpan?:number;start?:number}={key};
    if(tag==='td'||tag==='th'){
      if(el.hasAttribute('colspan'))props.colSpan=Math.min(1000,Number(el.getAttribute('colspan'))||1);
      if(el.hasAttribute('rowspan'))props.rowSpan=Math.min(1000,Number(el.getAttribute('rowspan'))||1);
    }
    if(tag==='ol'&&el.hasAttribute('start'))props.start=Number(el.getAttribute('start'))||1;
    return createElement(tag,props,...(tag==='br'||tag==='hr'?[]:children));
  }
  return Array.from(template.content.childNodes,render);
}

export function MarkdownArticle({html}:{html:string}){
  const content=useMemo(()=>staticMarkdown(html),[html]);
  return <article className="text-preview markdown-section">{content}</article>;
}

function MarkdownPreview({text,documentId,inline=false}:{text:string;documentId?:string;inline?:boolean}) {
  const [attempt,retry]=useState(0);
  const [result,setResult]=useState<{source:string;documentId?:string;html?:string;error?:string}>();
  useEffect(()=>{
    let active=true;
    api<{html:string}>('/text-drafts/markdown',{text,documentId}).then(
      value=>{if(active)setResult(value?.html?{source:text,documentId,html:value.html}:{source:text,documentId,error:'Markdown preview is unavailable. Showing the source.'});},
      ()=>{if(active)setResult({source:text,documentId,error:'Markdown preview is unavailable. Showing the source.'});}
    );
    return ()=>{active=false;};
  },[text,documentId,attempt]);
  if(!result||result.source!==text||result.documentId!==documentId)return <p role="status">Preparing Markdown preview…</p>;
  if(result.error)return <><button onClick={()=>{setResult(undefined);retry(n=>n+1);}}>Retry preview</button><PlainPreview text={text} note={result.error}/></>;
  if(inline)return <MarkdownArticle html={result.html||''}/>;
  return <iframe title="Formatted Markdown" className="source-html markdown-frame" referrerPolicy="no-referrer" sandbox="" srcDoc={result.html}/>;
}

export function SectionNav({page,pages,onPage}:{page:number;pages:number;onPage:(page:number)=>void}){
  const [input,setInput]=useState(String(page+1));
  useEffect(()=>setInput(String(page+1)),[page]);
  function commit(){const n=Number(input);if(Number.isInteger(n)&&n>=1&&n<=pages)onPage(n-1);else setInput(String(page+1));}
  if(pages<=1)return null;
  return <nav className="text-pages" aria-label="Text sections">
    <button aria-label="First section" disabled={!page} onClick={()=>onPage(0)}>«</button>
    <button aria-label="Previous section" disabled={!page} onClick={()=>onPage(page-1)}>‹</button>
    <label>Section <input aria-label="Section number" type="number" min={1} max={pages} value={input}
      onChange={e=>setInput(e.target.value)} onBlur={commit} onKeyDown={e=>{if(e.key==='Enter'){e.preventDefault();commit();}}}/> of {pages.toLocaleString()}</label>
    <button aria-label="Next section" disabled={page>=pages-1} onClick={()=>onPage(page+1)}>›</button>
    <button aria-label="Last section" disabled={page>=pages-1} onClick={()=>onPage(pages-1)}>»</button>
  </nav>;
}

function useContext(text:string,page:number,format:TextFormat,supplied?:Map<number,PageContext>) {
  const fresh=useMemo(()=>new Map([[0,initialContext()]]),[text,format]);
  const cache=supplied||fresh;
  const [value,setValue]=useState<{cache:typeof cache;page:number;state:PageContext}>();
  useEffect(()=>{
    if(!page||cache.has(page)||!['json','markdown'].includes(format))return;
    const abort=new AbortController();
    buildPageContext(text,page,format,cache,abort.signal).then(state=>{
      if(!abort.signal.aborted)setValue({cache,page,state});
    }).catch(error=>{if(!abort.signal.aborted)throw error;});
    return ()=>abort.abort();
  },[cache,text,page,format]);
  return cache.get(page)||(value?.cache===cache&&value.page===page?value.state:!['json','markdown'].includes(format)?initialContext():null);
}
function usePage(count:number,position?:TextPosition) {
  const [selected,setPage]=useState(position?.current||0);
  const page=Math.min(Math.max(0,selected),count-1);
  function go(next:number,available=count){next=Math.min(Math.max(0,next),available-1);if(next===page)return;if(position){position.current=next;position.scrollTop=0;}setPage(next);}
  return {page,go};
}

// The scroll surface owns scroll position. Restore it after temporary tabs unmount, and
// hand a deliberate wheel/key gesture at its edge to the adjacent section.
export function SectionSurface({children,page,pages,onPage,position}:{children:ReactNode;page:number;pages:number;onPage:(n:number)=>void;position?:TextPosition}){
  const ref=useRef<HTMLDivElement>(null),reverse=useRef(false),lastTurn=useRef(0);
  useLayoutEffect(()=>{
    const el=ref.current;if(!el)return;
    const bottom=reverse.current,target=position?.scrollTop||0;
    reverse.current=false;
    let observer:MutationObserver|undefined;
    const cancel=()=>{observer?.disconnect();el.removeEventListener('load',restore,true);};
    const restore=()=>{
      el.scrollTop=bottom?el.scrollHeight:target;
      if(!el.querySelector('[role="status"]')&&Array.from(el.querySelectorAll('img')).every(image=>image.complete))cancel();
    };
    const Observer=el.ownerDocument.defaultView?.MutationObserver;
    if(Observer&&(bottom||target)){
      observer=new Observer(restore);observer.observe(el,{subtree:true,childList:true});
      el.addEventListener('load',restore,true);
      el.addEventListener('wheel',cancel,{once:true});el.addEventListener('pointerdown',cancel,{once:true});
    }
    restore();
    return ()=>{cancel();el.removeEventListener('wheel',cancel);el.removeEventListener('pointerdown',cancel);};
  },[page,position]);
  function turn(direction:number){if(page+direction<0||page+direction>=pages)return;reverse.current=direction<0;onPage(page+direction);}
  function atEdge(direction:number){const el=ref.current;return !!el&&(direction<0?el.scrollTop<=1:el.scrollHeight-el.clientHeight-el.scrollTop<=2);}
  return <div className="text-section-surface" ref={ref} tabIndex={0} aria-label="Document section"
    onScroll={e=>{if(position)position.scrollTop=e.currentTarget.scrollTop;}}
    onWheel={e=>{if(Math.abs(e.deltaY)<1||e.ctrlKey||Date.now()-lastTurn.current<250)return;const d=Math.sign(e.deltaY);if(atEdge(d)){lastTurn.current=Date.now();turn(d);}}}
    onKeyDown={e=>{const d=e.key==='PageDown'?1:e.key==='PageUp'?-1:0;if(d&&atEdge(d)){e.preventDefault();turn(d);}}}>{children}</div>;
}

type PreviewProps={text:string;format:TextFormat;documentId?:string;source?:boolean;position?:TextPosition;fragment?:PageContext};
function contentFor({text,format,documentId,source,position}:PreviewProps,context:PageContext,partial:boolean):ReactNode {
  if(source)return <div className="text-preview"><pre className="source-text" tabIndex={0} aria-label="Document text"><TextHighlight text={text} format={format} context={context}/></pre></div>;
  if(format==='text')return <PlainPreview text={text}/>;
  if(format==='markdown')return <MarkdownPreview text={partial?markdownSection(text,context):text} documentId={documentId} inline={partial||!!position}/>;
  const syntax=()=> <div className="text-preview"><pre tabIndex={0}>{tokenNodes(windowSyntax(text,format,context,true))}</pre></div>;
  if(partial&&format==='json')return syntax();
  try {
    if(format==='csv'){
      const rows=csvRows(text);
      if(!rows.length)return <PlainPreview text={text}/>;
      const header=partial?undefined:rows.shift();
      return <div className="text-preview"><table aria-label="CSV preview">
        {header&&<thead><tr>{header.map((cell,i)=><th key={i} scope="col">{cell}</th>)}</tr></thead>}
        <tbody>{rows.map((row,i)=><tr key={i}>{row.map((cell,col)=><td key={col}>{cell}</td>)}</tr>)}</tbody></table></div>;
    }
    if(format==='vtt'){
      const cues=vttCues(partial&&!text.startsWith('WEBVTT')?'WEBVTT\n\n'+text:text);
      return <div className="text-preview"><dl aria-label="Timed captions">{cues.map((cue,i)=><div key={i}><dt>{cue.timing}</dt><dd>{cue.text}</dd></div>)}</dl></div>;
    }
    const tokens=format==='json'?jsonTokens(text):format==='xml'?xmlTokens(text):sqlTokens(text);
    return <div className="text-preview"><pre tabIndex={0}>{tokenNodes(tokens)}</pre></div>;
  }catch{
    return partial?syntax():<PlainPreview text={text} note={'Couldn’t format this '+format.toUpperCase()+' document. Showing the source.'}/>;
  }
}

export function TextPreview(props:PreviewProps){
  const {text,format,position,fragment}=props;
  const count=fragment?1:Math.max(1,Math.ceil(text.length/PAGE_CHARS)),{page,go}=usePage(count,position);
  const [start,end]=fragment?[0,text.length]:pageBounds(text,page);
  const state=useContext(text,page,format),context=fragment||state;
  const content=context?contentFor({...props,text:text.slice(start,end)},context,!!fragment||count>1):<p role="status">Opening section…</p>;
  if(fragment)return <>{content}</>;
  return <><SectionNav page={page} pages={count} onPage={go}/>
    {count===1&&format==='markdown'&&!props.source&&!position?content:<SectionSurface page={page} pages={count} onPage={go} position={position}>{content}</SectionSurface>}</>;
}

export type TextChangeDelta={previous:string;replacement:string};
export function TextSourceEditor({text,format,onChange,onFirstPaste,label='Pasted text source',placeholder,disabled,autoFocus,position}:{
  text:string;format:TextFormat;onChange:(value:string,delta?:TextChangeDelta)=>boolean|void;onFirstPaste?:(value:string,data:DataTransfer)=>void;
  label?:string;placeholder?:string;disabled?:boolean;autoFocus?:boolean;position?:TextPosition;
}){
  const count=Math.max(1,Math.ceil(text.length/PAGE_CHARS)),{page,go}=usePage(count,position);
  const preserved=useRef({text,format,cache:new Map([[0,initialContext()]])});
  if(preserved.current.text!==text||preserved.current.format!==format)preserved.current={text,format,cache:new Map([[0,initialContext()]])};
  const [start,end]=pageBounds(text,page), part=text.slice(start,end), context=useContext(text,page,format,preserved.current.cache);
  const field=useRef<HTMLTextAreaElement>(null),back=useRef<HTMLPreElement>(null);
  const nextCaret=useRef<number|null>(null),lastTurn=useRef(0),reverse=useRef(false);
  const beforeEdit=useRef({start:position?.selectionStart||0,end:position?.selectionEnd||0,scroll:position?.scrollTop||0});
  function rememberSelection(){const el=field.current;if(el)beforeEdit.current={start:el.selectionStart,end:el.selectionEnd,scroll:el.scrollTop};}
  useLayoutEffect(()=>{
    const el=field.current;if(!el)return;
    if(autoFocus)el.focus({preventScroll:true});
    el.setSelectionRange(Math.min(position?.selectionStart||0,part.length),Math.min(position?.selectionEnd||0,part.length));
    el.scrollTop=reverse.current?el.scrollHeight:position?.scrollTop||0;
    reverse.current=false;
    if(back.current)back.current.scrollTop=el.scrollTop;
  },[page,position,autoFocus]);
  useLayoutEffect(()=>{if(nextCaret.current!==null&&field.current){const caret=nextCaret.current-start;field.current.setSelectionRange(caret,caret);nextCaret.current=null;}},[text,start]);
  function edit(value:string,caret:number){
    const next=text.slice(0,start)+value+text.slice(end);
    const globalCaret=start+caret;
    const left=start?text.slice(start-1,start):'',right=text.slice(end,end+1);
    if(onChange(next,{previous:left+part+right,replacement:left+value+right})===false){
      const el=field.current,saved=beforeEdit.current;
      if(el){el.value=part;el.setSelectionRange(saved.start,saved.end);el.scrollTop=saved.scroll;}
      return;
    }
    // Edits cannot change earlier lexical sections. Reuse their checkpoints on the
    // next render to avoid rescanning a long prefix for every keystroke near EOF.
    const cache=new Map(preserved.current.cache);
    for(const key of cache.keys())if(key>0&&key>=page)cache.delete(key);
    preserved.current={text:next,format,cache};
    nextCaret.current=globalCaret;
    const pages=Math.max(1,Math.ceil(next.length/PAGE_CHARS));
    if(pages>1||count>1){
      let target=Math.min(Math.floor(globalCaret/PAGE_CHARS),pages-1);
      if(target<pages-1&&globalCaret>=pageBounds(next,target)[1])target++;
      if(target!==page)go(target,pages);
    }
  }
  function navigate(next:number){if(position){position.selectionStart=0;position.selectionEnd=0;}go(next);}
  return <><SectionNav page={page} pages={count} onPage={navigate}/>
    <div className="text-source-editor">
      <pre aria-hidden="true" ref={back}>{context?<TextHighlight text={part} format={format} context={context}/>:part}{'\n'}</pre>
      <textarea ref={field} className="source-text-editor" disabled={disabled} aria-label={label} placeholder={placeholder} spellCheck={false} value={part}
        onBeforeInput={rememberSelection} onSelect={e=>{rememberSelection();if(position){position.selectionStart=e.currentTarget.selectionStart;position.selectionEnd=e.currentTarget.selectionEnd;}}}
        onScroll={e=>{if(back.current){back.current.scrollTop=e.currentTarget.scrollTop;back.current.scrollLeft=e.currentTarget.scrollLeft;}if(position)position.scrollTop=e.currentTarget.scrollTop;}}
        onWheel={e=>{if(!e.deltaY||e.ctrlKey||Date.now()-lastTurn.current<250)return;const el=e.currentTarget,d=Math.sign(e.deltaY);
          if(page+d<0||page+d>=count)return;
          if(d<0?el.scrollTop<=1:el.scrollHeight-el.clientHeight-el.scrollTop<=2){lastTurn.current=Date.now();reverse.current=d<0;navigate(page+d);}
        }}
        onKeyDown={e=>{rememberSelection();const d=e.key==='PageDown'?1:e.key==='PageUp'?-1:0,el=e.currentTarget;
          if(d&&page+d>=0&&page+d<count&&(e.altKey||(d<0?el.scrollTop<=1:el.scrollHeight-el.clientHeight-el.scrollTop<=2))){e.preventDefault();reverse.current=d<0;navigate(page+d);}
        }}
        onPaste={e=>{rememberSelection();const clip=e.clipboardData.getData('text/plain');if(!text&&onFirstPaste&&(clip||e.clipboardData.types?.includes('text/html'))){e.preventDefault();onFirstPaste(clip,e.clipboardData);return;}
          if(!clip)return;
          if(text.length+clip.length>PAGE_CHARS){e.preventDefault();const el=e.currentTarget;edit(part.slice(0,el.selectionStart)+clip+part.slice(el.selectionEnd),el.selectionStart+clip.length);}
        }} onChange={e=>edit(e.target.value,e.target.selectionStart)}/>
    </div></>;
}

