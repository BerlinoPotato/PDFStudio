import assert from 'node:assert/strict';
import {test} from 'node:test';
import {PAGE_CHARS, pageBounds, windowSyntax, buildPageContext, initialContext} from '../web/src/textWindows.ts';

test('adjacent windows preserve Unicode, newline boundaries and the complete final page',()=>{
  const value='x'.repeat(PAGE_CHARS-1)+'😀'+'y'.repeat(PAGE_CHARS)+'\nfinal';
  const pages=[];
  for(let i=0;i<Math.ceil(value.length/PAGE_CHARS);i++){
    const [start,end]=pageBounds(value,i);
    const page=value.slice(start,end);
    assert.ok(!/^[\uDC00-\uDFFF]|[\uD800-\uDBFF]$/u.test(page));
    pages.push(page);
  }
  assert.equal(pages.join(''),value);
});

test('windowing 64 MiB single-line JSON keeps quoted punctuation inside strings and preserves exact source',async()=>{
  const count=64*1024*1024;
  const value='{"big":"'+'},[]\\"'.repeat(Math.floor((count-30)/6))+'","end":3}';
  const page=Math.ceil(value.length/PAGE_CHARS)-1;
  const cache=new Map([[0,initialContext()]]);
  const startTime=performance.now();
  const state=await buildPageContext(value,page,'json',cache);
  const [start,end]=pageBounds(value,page);
  assert.equal(state.json.inString,true);
  const raw=value.slice(start,end);
  assert.equal(windowSyntax(raw,'json',state,false).map(t=>t.value).join(''),raw);
  const output=windowSyntax(raw,'json',state,true).map(t=>t.value).join('');
  assert.match(output,/"end": 3\s*\}/);
  console.log('64 MiB single-line JSON final section, ms:',Math.round(performance.now()-startTime));
  assert.ok(cache.size<=Math.ceil(value.length/PAGE_CHARS));
});

test('64 MiB multiline Markdown resumes fenced code in later sections and colors ordinary markup',async()=>{
  const line='markup headings inside code\n';
  const text='~~~sql\n'+line.repeat(Math.ceil(64*1024*1024/line.length))+'~~~\n# done\n';
  const page=Math.ceil(text.length/PAGE_CHARS)-2;
  const cache=new Map([[0,initialContext()]]);
  const startTime=performance.now();
  const state=await buildPageContext(text,page,'markdown',cache);
  assert.equal(state.markdownFence,'~~~sql');
  const [start,end]=pageBounds(text,page);
  const chunk=text.slice(start,end);
  assert.equal(windowSyntax(chunk,'markdown',state,false).map(t=>t.value).join(''),chunk);
  const marked=windowSyntax('# Title\n\n**note** and ' + String.fromCharCode(96) + 'code' + String.fromCharCode(96),'markdown',initialContext(),false);
  assert.ok(marked.filter(t=>t.kind).length>=3);
  console.log('64 MiB multiline Markdown final section, ms:',Math.round(performance.now()-startTime));
});


test('JSON colon at the start of a string continuation gains no whitespace, and unmatched endings stay readable',()=>{
 const state=initialContext();state.json={inString:true,escaped:false,depth:1,previous:'"'};
 const value=':ending","key":true}';
 const got=windowSyntax(value,'json',state,true).map(t=>t.value).join('');
 assert.match(got,/^:ending",/);
 assert.doesNotThrow(()=>windowSyntax(']]}1','json',initialContext(),true));
});
