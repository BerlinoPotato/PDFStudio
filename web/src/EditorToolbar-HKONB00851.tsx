import {MousePointer2,Type,ImagePlus,Pencil,Square,ScanLine,Pipette,Hand,MoreHorizontal} from 'lucide-react';
import type {MouseEvent} from 'react';

export type EditorTool='select'|'hand'|'pencil'|'rect'|'redact'|'cover'|'sample';
type Props={tool:EditorTool;onTool:(tool:EditorTool)=>void;onText:()=>void;onImage:()=>void;onMore:(event:MouseEvent<HTMLButtonElement>)=>void;menuOpen:boolean;menuId:string;template?:boolean};

export function EditorToolbar({tool,onTool,onText,onImage,onMore,menuOpen,menuId}:Props){
 const hidden=[{tool:'hand',name:'Hand',icon:Hand},{tool:'pencil',name:'Pencil',icon:Pencil},{tool:'redact',name:'Redact content',icon:ScanLine},{tool:'sample',name:'Sample color',icon:Pipette}] as const;
 const active=hidden.find(item=>item.tool===tool);
 return <div className="canvas-toolbar" role="group" aria-label="Edit and fill tools">
  <button aria-pressed={tool==='select'} className={tool==='select'?'selected':''} onClick={()=>onTool('select')}><MousePointer2 size={16} aria-hidden="true"/>Select</button>
  <button onClick={onText}><Type size={16} aria-hidden="true"/>Text</button>
  <button onClick={onImage} title="Add an image file, or press Ctrl+V to paste a clipboard image"><ImagePlus size={16} aria-hidden="true"/>Image / signature</button>
  <button aria-pressed={tool==='rect'||tool==='cover'} className={tool==='rect'||tool==='cover'?'selected':''} onClick={()=>onTool('rect')}><Square size={16} aria-hidden="true"/>Box / cover</button>
  {active&&<button className="selected" aria-pressed="true" onClick={()=>onTool(active.tool)}><active.icon size={16} aria-hidden="true"/>{active.name}</button>}
  <button className="icon" aria-label="More editing actions" title="More editing actions (also available on right-click)" aria-haspopup="menu" aria-expanded={menuOpen} aria-controls={menuOpen?menuId:undefined} onClick={onMore}><MoreHorizontal size={18} aria-hidden="true"/></button>
 </div>;
}
