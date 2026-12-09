import {useLayoutEffect,useRef} from 'react';
import {FileCode2,X} from 'lucide-react';
import {htmlCommand,workspaceBounds,type HtmlDocument} from './htmlWorkspace';

export function HtmlFileRow({doc,active,onSelect,onNavigate}:{doc:HtmlDocument;active:boolean;onSelect:()=>void;onNavigate:(direction:number)=>void}) {
 return <div className={'source '+(active?'active':'')}>
  <button className="source-select" data-document-id={doc.id} aria-pressed={active} onClick={onSelect}
   onKeyDown={event=>{
    if (event.key==='ArrowUp'||event.key==='ArrowDown') {
     event.preventDefault(); onNavigate(event.key==='ArrowDown'?1:-1);
    }
   }}><FileCode2 size={17}/><span>{doc.name}<small>Interactive HTML</small></span></button>
  <button className="icon ghost close-file" aria-label={'Close '+doc.name} onClick={()=>htmlCommand('close',doc.id)}><X size={14}/></button>
 </div>;
}

export function HtmlWorkspacePane({doc,hidden}:{doc:HtmlDocument;hidden:boolean}) {
 const pane=useRef<HTMLDivElement>(null);
 useLayoutEffect(()=>{
  const element=pane.current;
  const bridge=window.chrome?.webview;
  if (!element||!bridge) return;
  const layout=(hide:boolean)=>{
   const bounds=workspaceBounds(element.getBoundingClientRect(),window.innerWidth,window.innerHeight,hide);
   bridge.postMessage(JSON.stringify({type:'html-workspace-layout',...bounds}));
  };
  const update=()=>layout(hidden);
  update();
  const resize=new ResizeObserver(update);
  resize.observe(element);
  window.addEventListener('resize',update);
  window.addEventListener('scroll',update,true);
  return ()=>{
   resize.disconnect();
   window.removeEventListener('resize',update);
   window.removeEventListener('scroll',update,true);
   layout(true);
  };
 },[doc.id,hidden]);
 return <div ref={pane} className="html-workspace-pane" role="region" aria-label={doc.name+' interactive HTML viewer'}/>;
}
