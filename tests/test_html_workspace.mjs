import assert from 'node:assert/strict';
import test from 'node:test';
import {connectHtmlWorkspace, workspaceBounds} from '../web/src/htmlWorkspace.ts';

test('synchronizes native documents after subscribing and releases listener on unmount', () => {
 const listeners = new Set(), states = [], messages = [];
 const bridge = {
  addEventListener: (_, fn) => listeners.add(fn),
  removeEventListener: (_, fn) => listeners.delete(fn),
  postMessage: raw => {
   messages.push(JSON.parse(raw));
   for (const fn of listeners) fn({data:{type:'html-workspace-state', documents:[{id:'h',name:'Lesson.htm'}],activeId:'h'}});
  }
 };
 const disconnect = connectHtmlWorkspace(bridge, state => states.push(state));
 assert.equal(messages[0].type, 'html-workspace-sync');
 assert.deepEqual(states[0].documents, [{id:'h',name:'Lesson.htm'}]);
 assert.equal(states[0].activeId, 'h');
 disconnect();
 assert.equal(listeners.size, 0);
});

test('native bounds stay within the visible workspace and collapse during dialogs', () => {
 const rect = {left:160,top:110,right:1100,bottom:850};
 assert.deepEqual(workspaceBounds(rect,1000,700,false), {x:160,y:110,width:840,height:590,viewportWidth:1000,viewportHeight:700});
 assert.equal(workspaceBounds(rect,1000,700,true).height,0);
});
test('native quit waits for the matching confirmation and respects cancellation', async () => {
 const {confirmHtmlWorkspaceQuit} = await import('../web/src/htmlWorkspace.ts');
 const listeners=new Set();
 let request;
 const bridge={
  addEventListener:(_,fn)=>listeners.add(fn), removeEventListener:(_,fn)=>listeners.delete(fn),
  postMessage:raw=>{request=JSON.parse(raw);}
 };
 const result=confirmHtmlWorkspaceQuit(bridge);
 assert.equal(request.type,'html-workspace-confirm-quit');
 const send=(requestId,approved)=>{for(const fn of listeners)fn({data:{type:'html-workspace-quit-result',requestId,approved}});};
 send('different request',true);
 assert.equal(listeners.size,1);
 send(request.requestId,false);
 assert.equal(await result,false);
 assert.equal(listeners.size,0);
 const approved=confirmHtmlWorkspaceQuit(bridge);
 send(request.requestId,true);
 assert.equal(await approved,true);
 await assert.rejects(confirmHtmlWorkspaceQuit(undefined),/verify/i);
});
test('bulk HTML close checks the matching request and fails closed on missing native status',async()=>{
 const {htmlCloseBatch}=await import('../web/src/htmlWorkspace.ts');
 const listeners=new Set(),messages=[];
 const bridge={addEventListener:(_,fn)=>listeners.add(fn),removeEventListener:(_,fn)=>listeners.delete(fn),postMessage:raw=>messages.push(JSON.parse(raw))};
 const send=data=>listeners.forEach(fn=>fn({data}));
 const checking=htmlCloseBatch(bridge,'inspect',['native-1']);
 const request=messages.at(-1);
 assert.equal(request.type,'html-workspace-close-all-inspect');
 send({type:'html-workspace-close-all-result',requestId:'stale',dirty:[],closed:[]});
 assert.equal(listeners.size,1);
 const dirty=[{id:'native-1',key:'editor1',name:'edited fragment.html'}];
 send({type:'html-workspace-close-all-result',requestId:request.requestId,dirty,closed:[]});
 assert.deepEqual(await checking,{dirty,closed:[]});
 const committing=htmlCloseBatch(bridge,'commit',['native-1'],['editor1']);
 assert.deepEqual(messages.at(-1).approved,['editor1']);
 send({type:'html-workspace-close-all-result',requestId:messages.at(-1).requestId,error:'Edits changed.'});
 await assert.rejects(committing,/Edits changed/);
 assert.equal(listeners.size,0);
});
