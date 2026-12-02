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
test('ordinary imports preserve the current selection and a stale activation cannot displace a later selection', async () => {
 const {shouldActivateImportedDocument}=await import('../web/src/htmlWorkspace.ts');
 assert.equal(shouldActivateImportedDocument(false,true,4,4),false);
 assert.equal(shouldActivateImportedDocument(false,false,4,4),true);
 assert.equal(shouldActivateImportedDocument(true,true,4,4),true);
 assert.equal(shouldActivateImportedDocument(true,true,4,5),false);
});
