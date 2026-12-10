import {useLayoutEffect,useRef} from 'react';
import {workspaceBounds,type HtmlDocument} from './htmlWorkspace';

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
