import assert from 'node:assert/strict';
import test from 'node:test';
import {JSDOM} from '../web/node_modules/jsdom/lib/api.js';
import {attachWorkspaceFileDrop} from '../web/src/fileDrop.ts';

function fixture() {
 const dom=new JSDOM('<main><header></header><textarea></textarea></main><aside></aside>');
 const {window}=dom;
 const {document}=window;
 const batches=[],states=[];
 const detach=attachWorkspaceFileDrop(window,()=>!!document.querySelector('dialog[open]'),files=>batches.push(files),value=>states.push(value));
 function drag(type,target,files=[],types=['Files'],relatedTarget=null){
  const event=new window.Event(type,{bubbles:true,cancelable:true});
  Object.assign(event,{dataTransfer:{types,files,dropEffect:'none'},relatedTarget});
  target.dispatchEvent(event);
  return event;
 }
 return {window,document,batches,states,drag,close(){detach();dom.window.close();}};
}

test('files on document chrome and portals go through one ordered workspace import',()=>{
 const f=fixture();
 try {
  const files=[new File(['a'],'a.htm'),new File(['b'],'b.pdf')];
  const outside=f.document.querySelector('aside');
  assert.equal(f.drag('dragenter',f.document.querySelector('header')).defaultPrevented,true);
  assert.equal(f.drag('dragover',outside).dataTransfer.dropEffect,'copy');
  assert.equal(f.drag('drop',outside,files).defaultPrevented,true);
  assert.deepEqual(f.batches,[files]);
  assert.equal(f.states.at(-1),false);
 }finally{f.close();}
});

test('modal drops suppress navigation and the dialog retains its attachment target',()=>{
 const f=fixture();
 try{
  const dialog=f.document.createElement('dialog');
  dialog.open=true;f.document.body.append(dialog);
  const file=new File(['a'],'a.png');
  assert.equal(f.drag('dragover',dialog).dataTransfer.dropEffect,'none');
  assert.equal(f.drag('drop',dialog,[file]).defaultPrevented,true);
  let attachment;
  dialog.addEventListener('drop',event=>{event.stopPropagation();attachment=event.dataTransfer.files[0];});
  f.drag('drop',dialog,[file]);
  assert.equal(attachment,file);assert.deepEqual(f.batches,[]);
 }finally{f.close();}
});

test('text moves and other in-app drags retain their native drop behavior',()=>{
 const f=fixture();
 try{
  const editor=f.document.querySelector('textarea');
  assert.equal(f.drag('dragover',editor,[],['text/plain']).defaultPrevented,false);
  assert.equal(f.drag('drop',editor,[],['text/plain']).defaultPrevented,false);
  assert.deepEqual(f.batches,[]);
 }finally{f.close();}
});

test('native reader file handles preserve selection order and recheck a modal before import',async()=>{
 const {receiveNativeFileDrop}=await import('../web/src/fileDrop.ts');
 const one=new File(['o'],'one.html'),two=new File(['t'],'two.pdf');
 let open=false,finish;
 const handles=[{getFile:()=>new Promise(resolve=>{finish=()=>resolve(one);})},{getFile:async()=>two}];
 const got=[],errors=[];
 const receive=()=>receiveNativeFileDrop(handles,()=>open,files=>got.push(files),e=>errors.push(e));
 let pending=receive();finish?.();await pending;
 assert.deepEqual(got,[[one,two]]);
 pending=receive();open=true;finish?.();await pending;
 assert.equal(got.length,1);assert.deepEqual(errors,[]);
});

test('unreadable native handle reports failure without importing a partial batch',async()=>{
 const {receiveNativeFileDrop}=await import('../web/src/fileDrop.ts');
 const got=[],errors=[];
 await receiveNativeFileDrop([{getFile:async()=>new File([],'ok.txt')},{getFile:async()=>{throw Error('File no longer exists');}}],
  ()=>false,files=>got.push(files),e=>errors.push(e));
 assert.deepEqual(got,[]);assert.equal(errors.length,1);
});
