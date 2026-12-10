import {useEffect,useLayoutEffect,useRef,useState} from 'react';
import type {PDFDocumentProxy} from 'pdfjs-dist';
import {ChevronLeft,ChevronRight,Search,Expand,Shrink,MoreHorizontal,X} from 'lucide-react';
import {loadPdf,pdfLoadError} from './pdf';
import {ActionMenu,useActionMenu,type MenuAction} from './ActionMenu';
import {attachDocumentZoom} from './documentZoom';
import {attachDocumentPan} from './documentPan';
import {documentKeyboardAvailable} from './documentKeyboard';
import {useFocusView} from './useFocusView';
import {PdfPage} from './PdfPage';
import {ReadAloud} from './ReadAloud';
import type {Paragraph} from './speech';
export {PdfPage} from './PdfPage';
import type {Doc} from './types';
import {useReadComments,type CommentsController} from './useReadComments';
import {commentMenuActions,CommentPreview,SelectionCommentAction,CommentLayer,AreaSelection,CommentPanel,CommentComposer,useCommentSelection} from './ReadComments';

export function usePdf(doc:Doc|null){const [pdf,setPdf]=useState<PDFDocumentProxy|null>(null),[error,setError]=useState('');useEffect(()=>{setPdf(null);setError('');if(!doc)return;let active=true;const task=loadPdf(doc);task.promise.then(p=>{if(active)setPdf(p);}).catch(async()=>{const message=await pdfLoadError(doc);if(active)setError(message);});return()=>{active=false;void task.destroy();};},[doc?.id,doc?.url]);return {pdf,error};}
export function useWidth(){const ref=useRef<HTMLDivElement>(null),[width,setWidth]=useState(600);useEffect(()=>{if(!ref.current)return;const observer=new ResizeObserver(([entry])=>setWidth(Math.max(120,entry.contentRect.width)));observer.observe(ref.current);return()=>observer.disconnect();},[]);return {ref,width};}

function LazyPage({pdf,number,width,rotation,query,quality,aspect,naturalWidth,highlight,comments,navigate}:{comments:CommentsController;navigate:(page:number)=>void;pdf:PDFDocumentProxy;number:number;width:number;rotation:number;query:string;quality:string;aspect:number;naturalWidth:number;highlight:Paragraph|null}){
 const ref=useRef<HTMLDivElement>(null),[visible,setVisible]=useState(false);
 useEffect(()=>{const observer=new IntersectionObserver(([e])=>setVisible(e.isIntersecting),{rootMargin:'600px'});if(ref.current)observer.observe(ref.current);return()=>observer.disconnect();},[]);
 return <div ref={ref} id={'reader-page-'+number} className="continuous-page reader-sheet" data-page={number} data-reader-page={number} data-reader-width={naturalWidth} style={{width,height:width*aspect}}>{visible?<PdfPage pdf={pdf} number={number} width={width} deferRender aspect={aspect} rotation={rotation} query={query} quality={quality} highlight={highlight}/>:<span className="muted">Page {number}</span>}<CommentLayer c={comments} page={number} rotation={rotation} navigate={navigate}/><AreaSelection c={comments} page={number} rotation={rotation}/></div>;
}

type ReadingState={page:number;zoom:string;layout:string;rotation:number;quality:string};
export type ReadingControls = {visible:boolean; onMount:(row:HTMLDivElement|null)=>void};
export function Reader({doc,readingControls,focusAvailable=false,onFocusChange,onSaveImage,onSavePdf,saveDisabled,onPastedImages}:{doc:Doc;readingControls?:ReadingControls;onPastedImages?:(files:File[])=>void;focusAvailable?:boolean;onFocusChange?:(active:boolean)=>void;onSaveImage?:()=>void;onSavePdf?:()=>void;saveDisabled?:boolean}){
 const comments=useReadComments(doc,!!onSavePdf);
 const readerDoc=onSavePdf?{...doc,url:'/api/documents/'+doc.id+'/read-file?revision='+(doc.revision||0)}:doc;
 const {pdf,error}=usePdf(readerDoc),ref=useRef<HTMLElement>(null);const key='pdfstudio.read.'+(doc.fingerprint||doc.name+':'+doc.size);
 const readSaved=():ReadingState=>{try{const saved=JSON.parse(localStorage.getItem(key)||'{}');delete saved.tool;return {page:1,zoom:'Fit page',layout:'Single page',rotation:0,quality:'Auto',...saved};}catch{return {page:1,zoom:'Fit page',layout:'Single page',rotation:0,quality:'Auto'};}};
 const [searchOpen,setSearchOpen]=useState(false);
 const showSearch=()=>{setSearchOpen(true);focus.show();window.requestAnimationFrame(()=>ref.current?.querySelector<HTMLInputElement>('[data-reader-search]')?.focus());};
 const closeSearch=()=>{setSearchOpen(false);setQuery('');setMatches([]);if(readingControls?.visible===false&&!focus.active)pagesRef.current?.focus();else ref.current?.querySelector<HTMLButtonElement>('[aria-label="More reading actions"]')?.focus();};
 const menu=useActionMenu(),[copiedSelection,setCopiedSelection]=useState('');
 const [aloud,setAloud]=useState(false),[highlight,setHighlight]=useState<Paragraph|null>(null),[searchError,setSearchError]=useState('');
 const [view,setView]=useState(readSaved),[query,setQuery]=useState(''),[matches,setMatches]=useState<{page:number;text:string}[]>([]),[match,setMatch]=useState(0),[searching,setSearching]=useState(false);const patch=(p:Partial<ReadingState>)=>setView(v=>({...v,...p}));
 useEffect(()=>{setView(readSaved());setQuery('');setMatches([]);},[doc.id]);
 useEffect(()=>{localStorage.setItem(key,JSON.stringify(view));},[key,view]);
 useEffect(()=>{
  setSearchError('');if(!pdf||query.length<2){setMatches([]);setSearching(false);return;}
  let active=true;setSearching(true);
  const timer=setTimeout(async()=>{try{const found=[];
   for(let n=1;n<=pdf.numPages&&active;n++){const p=await pdf.getPage(n);const text=(await p.getTextContent()).items.map((x:any)=>x.str||'').join(' ');const lower=text.toLocaleLowerCase(),needle=query.toLocaleLowerCase();for(let at=lower.indexOf(needle);at>=0;at=lower.indexOf(needle,at+Math.max(1,needle.length)))found.push({page:n,text:text.slice(Math.max(0,at-30),at+100)});}
   if(active){setMatches(found);setMatch(0);if(found[0])navigate(found[0].page);}
  }catch(error){if(active)setSearchError((error as Error).message||'Search could not finish.');}finally{if(active)setSearching(false);}},250);
  return()=>{active=false;clearTimeout(timer);};
 },[pdf,query]);
 useEffect(()=>{const handler=(e:KeyboardEvent)=>{
  if(e.ctrlKey&&!e.altKey&&!e.metaKey&&e.key.toLowerCase()==='f'){
   const target=e.target as HTMLElement,dialogs=document.querySelectorAll('dialog[open]'),top=dialogs[dialogs.length-1];
   if((target.hasAttribute?.('data-reader-search')||!target.closest?.('input,textarea,select,[contenteditable]:not([contenteditable="false"])'))&&(!top||top.contains(ref.current))){e.preventDefault();showSearch();}return;
  }
  if(comments.enabled&&(e.ctrlKey||e.metaKey)&&!e.altKey&&(e.key.toLowerCase()==='z'||e.key.toLowerCase()==='y')){const target=e.target as Element;if(!ref.current?.contains(target)||target.closest('input,textarea,select,[contenteditable]:not([contenteditable="false"]),[role="menu"]')||document.querySelector('dialog[open]'))return;e.preventDefault();const redo=e.shiftKey||e.key.toLowerCase()==='y';if(redo?comments.canRedo:comments.canUndo)void(redo?comments.redo():comments.undo());return;}
  if(!documentKeyboardAvailable(e,ref.current))return;
  if(e.key==='ArrowRight'||e.key==='PageDown'){e.preventDefault();navigate(Math.min(doc.pages.length,view.page+1));}
  if(e.key==='ArrowLeft'||e.key==='PageUp'){e.preventDefault();navigate(Math.max(1,view.page-1));}
 };window.addEventListener('keydown',handler);return()=>window.removeEventListener('keydown',handler);},[view.page,view.layout,doc.pages.length,comments.canUndo,comments.canRedo,comments.busy]);
 const toolbarRef=useRef<HTMLDivElement>(null);
 const pagesRef=useRef<HTMLDivElement>(null),zoomControl=useRef<ReturnType<typeof attachDocumentZoom>|null>(null);
 useCommentSelection(comments,pagesRef,view.rotation,!!pdf);
 const focus=useFocusView(pagesRef,toolbarRef,focusAvailable,`${view.page}|${view.zoom}|${view.layout}|${view.rotation}`,onFocusChange),[area,setArea]=useState({width:600,height:480});
 useLayoutEffect(()=>{const viewport=pagesRef.current;if(!pdf||!viewport)return;const measure=()=>{const width=viewport.clientWidth,height=viewport.clientHeight;if(width&&height)setArea(old=>old.width===width&&old.height===height?old:{width,height});};const observer=new ResizeObserver(measure);observer.observe(viewport);measure();return()=>observer.disconnect();},[pdf]);
 useLayoutEffect(()=>{if(!pdf||!pagesRef.current)return;const control=attachDocumentZoom(pagesRef.current,percent=>setView(v=>({...v,zoom:percent+'%'})));zoomControl.current=control;return()=>{control.dispose();zoomControl.current=null;};},[pdf]);
 useLayoutEffect(()=>{zoomControl.current?.restore();});
 useLayoutEffect(()=>{if(!pdf||!pagesRef.current)return;const control=attachDocumentPan(pagesRef.current,{isHand:()=>false,panEmpty:comments.tool!=='area'});return()=>control.dispose();},[pdf,comments.tool]);
 const columns=view.layout==='Two pages'||view.layout==='Four pages'?2:1;const pageInfo=doc.pages[Math.min(view.page-1,doc.pages.length-1)];const flipped=(view.rotation%180)!==0;const natural=flipped?pageInfo.height:pageInfo.width;
 const fitWidth=Math.max(120,(area.width-48-(columns-1)*24)/columns);let pageWidth=view.zoom==='Fit width'?fitWidth:view.zoom==='Fit page'?Math.min(fitWidth,natural*Math.max(.25,(area.height-48)/(flipped?pageInfo.width:pageInfo.height))):natural*Number(view.zoom.replace('%',''))/100;
 useLayoutEffect(()=>{const viewport=pagesRef.current;if(viewport)focus.restoreLayout(Math.abs(viewport.clientWidth-area.width)<1&&Math.abs(viewport.clientHeight-area.height)<1);});
 const naturalWidth=(number:number)=>flipped?doc.pages[number-1].height:doc.pages[number-1].width;
 const aspect=(number:number)=>flipped?doc.pages[number-1].width/doc.pages[number-1].height:doc.pages[number-1].height/doc.pages[number-1].width;
 const widthForPage=(number:number)=>view.zoom.endsWith('%')?naturalWidth(number)*Number(view.zoom.slice(0,-1))/100:pageWidth;
 const zoomOptions=['Fit page','Fit width','25%','50%','75%','100%','125%','150%','200%','300%','500%'];
 if(!zoomOptions.includes(view.zoom))zoomOptions.push(view.zoom);
 useEffect(()=>{if(!pdf||view.layout!=='Continuous')return;const container=ref.current?.querySelector<HTMLElement>('.reader-pages');if(!container)return;const nodes=Array.from(container.querySelectorAll<HTMLElement>('.continuous-page'));let frame=0;const update=()=>{cancelAnimationFrame(frame);frame=requestAnimationFrame(()=>{const top=container.getBoundingClientRect().top+12;let low=0,high=nodes.length-1;while(low<high){const mid=Math.floor((low+high)/2);if(nodes[mid].getBoundingClientRect().bottom<top)low=mid+1;else high=mid;}const page=Number(nodes[low]?.dataset.page);if(page)setView(v=>v.page===page?v:{...v,page});});};container.addEventListener('scroll',update,{passive:true});requestAnimationFrame(()=>document.getElementById('reader-page-'+view.page)?.scrollIntoView({block:'start',behavior:'instant'}));return()=>{cancelAnimationFrame(frame);container.removeEventListener('scroll',update);};},[pdf,view.layout]);
 const navigate=(page:number)=>{patch({page});if(view.layout==='Continuous')requestAnimationFrame(()=>document.getElementById('reader-page-'+page)?.scrollIntoView({block:'start',behavior:'instant'}));};
 const jumpMatch=(index:number)=>{if(!matches.length)return;const next=(index+matches.length)%matches.length;setMatch(next);patch({page:matches[next].page});if(view.layout==='Continuous')setTimeout(()=>document.getElementById('reader-page-'+matches[next].page)?.scrollIntoView({block:'start',behavior:'instant'}),50);};
 const menuItems:MenuAction[]=[
  ...(comments.enabled?[{label:'Comments',children:commentMenuActions(comments,onSavePdf,saveDisabled)}]:[]),
  {label:'Find in PDF (Ctrl+F)',run:showSearch},
  ...(onSavePdf?[{label:'Save as PDF…',disabled:saveDisabled,run:onSavePdf}]:[]),
  ...(doc.kind==='image'&&onSaveImage?[{label:'Save image as PNG…',run:onSaveImage}]:[]),
  ...(copiedSelection?[{label:'Copy selected text',run:()=>{void navigator.clipboard.writeText(copiedSelection).catch(()=>setSearchError('Copy was not allowed. Select the text and press Ctrl+C.'));}}]:[]),
  {label:'Page layout',children:['Single page','Continuous','Two pages','Four pages'].map(layout=>({label:layout,checked:view.layout===layout,run:()=>patch({layout})}))},
  {label:'Rotate page',run:()=>patch({rotation:(view.rotation+90)%360})},
  {label:'View options',children:['Auto','Sharp','Standard'].map(quality=>({label:quality,checked:view.quality===quality,run:()=>patch({quality})}))},
  {label:aloud?'Hide Read Aloud':'Read Aloud',run:()=>{setAloud(value=>!value);setHighlight(null);focus.show();}},
 ];
 return <section className={'reader'+(focus.active?' reader-focus':'')} ref={ref} aria-label={focus.active?'PDF reader in Focus view':'PDF reader'}>{focus.active&&<button className="focus-reveal" tabIndex={-1} aria-label="Show document controls" onPointerEnter={focus.topEnter} onPointerLeave={focus.topLeave} onClick={focus.show}/>}<div ref={toolbarRef} className={'reader-toolbar'+(focus.visible?' is-visible':'')} onPointerEnter={focus.toolbarEnter} onPointerLeave={focus.toolbarLeave} onFocusCapture={focus.toolbarFocus} onBlurCapture={focus.toolbarBlur} onClick={focus.toolbarClick}><div className="reader-controls" id={readingControls?'pdf-reading-actions':undefined} ref={readingControls?.onMount} hidden={readingControls?.visible===false&&!focus.active}><button className="icon" aria-label="Previous page" disabled={view.page<=1} onClick={()=>navigate(view.page-1)}><ChevronLeft size={17}/></button><label className="inline-label reader-page-control">Page <input aria-label="Page number" type="number" min={1} max={doc.pages.length} value={view.page} onChange={e=>navigate(Math.max(1,Math.min(doc.pages.length,+e.target.value||1)))}/><span className="reader-page-count">of {doc.pages.length}</span></label><button className="icon" aria-label="Next page" disabled={view.page>=doc.pages.length} onClick={()=>navigate(view.page+1)}><ChevronRight size={17}/></button><select aria-label="Zoom" value={view.zoom} onChange={e=>patch({zoom:e.target.value})}>{zoomOptions.map(x=><option key={x}>{x}</option>)}</select><button className="icon" aria-label="More reading actions" title="More reading actions (also available on right-click)" aria-haspopup="menu" aria-expanded={menu.open} aria-controls={menu.open?menu.id:undefined} onClick={event=>{const selection=window.getSelection();setCopiedSelection(selection?.anchorNode&&ref.current?.contains(selection.anchorNode)?selection.toString():'');menu.button(event);}}><MoreHorizontal size={18}/></button><button className={focus.active?'focus-exit':'icon'} aria-label={focusAvailable?(focus.active?'Exit focus view':'Enter focus view'):'Full screen'} title={focusAvailable?(focus.active?'Exit focus view (Esc)':'Fill browser with Focus view'):'Full screen'} aria-pressed={focusAvailable?focus.active:undefined} onClick={()=>focusAvailable?focus.change(!focus.active):document.fullscreenElement?document.exitFullscreen():ref.current?.requestFullscreen()}>{focus.active?<><Shrink size={17} aria-hidden="true"/>Exit focus view <kbd>Esc</kbd></>:<Expand size={17} aria-hidden="true"/>}</button></div><div hidden={!aloud}>{aloud&&<ReadAloud pdf={pdf} page={view.page} onGroup={group=>{setHighlight(group);if(group)navigate(group.page);}}/>}</div><div className="reader-search" hidden={!searchOpen} onKeyDown={e=>{if(e.key==='Escape'&&!document.querySelector('dialog[open]')){e.preventDefault();e.stopPropagation();closeSearch();}}}><Search size={16}/><input data-reader-search placeholder="Find text in this PDF…" value={query} onChange={e=>setQuery(e.target.value)} onKeyDown={e=>{if(e.key==='Enter')jumpMatch(match+(e.shiftKey?-1:1));}}/><span className="muted">{searching?'Searching…':query.length>=2?`${matches.length} matches`:''}</span>{matches.length>0&&<><button onClick={()=>jumpMatch(match-1)}>Previous</button><button onClick={()=>jumpMatch(match+1)}>Next</button></>}<button className="icon ghost" aria-label="Close search" onClick={closeSearch}><X size={16}/></button></div>{searchOpen&&matches.length>0&&<div className="search-results"><span>{match+1}/{matches.length} · page {matches[match]?.page}</span><button className="link" onClick={()=>jumpMatch(match)}>{matches[match]?.text}</button></div>}</div>{(error||searchError)&&<p className="error" role="alert">{error||searchError}{error&&<> <button onClick={()=>window.dispatchEvent(new Event('pdfstudio:add-files'))}>Add file again</button></>}</p>}{!pdf&&!error&&<div className="empty muted">Opening document…</div>}{pdf&&<div className="reader-reading-area"><div ref={pagesRef} onContextMenu={event=>{const selection=window.getSelection();setCopiedSelection(selection?.anchorNode&&ref.current?.contains(selection.anchorNode)?selection.toString():'');menu.context(event);}} className="reader-pages" tabIndex={0} aria-label="PDF pages. Drag text to select. Drag blank space or hold Space to pan. Ctrl plus mouse wheel zooms. Left and Right change pages. Up and Down scroll"><div className={'reader-sheets '+(columns===2?'spread':'')}>{view.layout==='Continuous'?Array.from({length:pdf.numPages},(_,i)=><LazyPage key={i} pdf={pdf} number={i+1} width={widthForPage(i+1)} naturalWidth={naturalWidth(i+1)} rotation={view.rotation} query={query} quality={view.quality} highlight={highlight} comments={comments} navigate={navigate} aspect={aspect(i+1)}/>):Array.from({length:view.layout==='Four pages'?4:view.layout==='Two pages'?2:1},(_,i)=>view.page+i).filter(n=>n<=pdf.numPages).map(n=><div key={n} className="reader-sheet" data-reader-page={n} data-reader-width={naturalWidth(n)}><PdfPage pdf={pdf} number={n} width={widthForPage(n)} deferRender aspect={aspect(n)} rotation={view.rotation} query={query} quality={view.quality} highlight={highlight}/><CommentLayer c={comments} page={n} rotation={view.rotation} navigate={navigate}/><AreaSelection c={comments} page={n} rotation={view.rotation}/></div>)}</div></div><CommentPanel c={comments} navigate={navigate}/></div>}<CommentComposer c={comments} onPastedImages={onPastedImages}/><CommentPreview c={comments}/><SelectionCommentAction c={comments}/>{comments.enabled&&<span className="sr-only" role="status">{comments.error||comments.message}</span>}<ActionMenu menu={menu} items={menuItems} label="Reading actions"/><p className="reader-hint">Drag text to select. Drag blank space or Space + drag to pan. Ctrl + mouse wheel to zoom. Left / Right change pages. Up / Down scroll.</p></section>;
}
