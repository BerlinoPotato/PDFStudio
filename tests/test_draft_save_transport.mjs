import assert from 'node:assert/strict';
import {test} from 'node:test';
import {savePasteText,setToken} from '../web/src/api.ts';

test('large draft save preserves exact UTF-8 bytes and an encoded filename',async()=>{
 const text='x'.repeat(64*1024*1024-7)+'尾🙂';
 const previousFetch=globalThis.fetch;
 const name='notes & review.md';
 setToken('synthetic-test-value');
 try{
  globalThis.fetch=async(path,options)=>{
   assert.equal(path,'/api/text-drafts/save?name='+encodeURIComponent(name));
   assert.equal(options.headers['X-Studio-Token'],'synthetic-test-value');
   assert.equal(options.headers['Content-Type'],'text/plain;charset=UTF-8');
   assert.ok(options.body instanceof Blob);
   assert.equal(options.body.size,64*1024*1024);
   assert.equal(await options.body.slice(-7).text(),'尾🙂');
   return Response.json({saved:true,name});
  };
  assert.deepEqual(await savePasteText(name,text),{saved:true,name});
 }finally{globalThis.fetch=previousFetch;setToken('');}
});
