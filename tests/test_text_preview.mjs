import assert from 'node:assert/strict';
import {test, before} from 'node:test';
import {mkdir, readFile, writeFile} from 'node:fs/promises';
import {pathToFileURL} from 'node:url';
import {resolve} from 'node:path';
const modules = resolve(process.env.PDFSTUDIO_TEST_NODE_MODULES || 'web/node_modules');
const load = path => import(pathToFileURL(resolve(modules,path)));
const {JSDOM} = await load('jsdom/lib/api.js');
const {default:React, act} = await load('react/index.js');
const {renderToStaticMarkup} = await load('react-dom/server.node.js');
const {transformWithOxc} = await load('vite/dist/node/index.js');

let TextPreview, TextSourceEditor, textFormatForName;
before(async () => {
  const cache = resolve(modules,'.cache/pdfstudio-text-check');
  await mkdir(cache, {recursive:true});
  const dom = new JSDOM();
  globalThis.window = dom.window;
  globalThis.document = dom.window.document;
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  globalThis.DOMParser = dom.window.DOMParser;
  globalThis.XMLSerializer = dom.window.XMLSerializer;
  await writeFile(resolve(cache,'api.mjs'), 'export const api=(...args)=>globalThis.markdownApi(...args)');
  for (const file of ['textFormats.ts','textWindows.ts','TextPreview.tsx']) {
    const source = (await readFile('web/src/' + file, 'utf8')).replace(/import '.\/TextPreview.css';/, '').replaceAll("'./api'", "'./api.mjs'").replaceAll("'./textWindows'", "'./textWindows.mjs'").replaceAll("'./textFormats'", "'./textFormats.mjs'");
    const compiled = await transformWithOxc(source, file, {jsx:{runtime:'automatic'}});
    await writeFile(resolve(cache,file.replace(/\.tsx?$/,'.mjs')),compiled.code);
  }
  ({TextPreview, TextSourceEditor} = await import(pathToFileURL(resolve(cache,'TextPreview.mjs'))));
  ({textFormatForName} = await import(pathToFileURL(resolve(cache,'textFormats.mjs'))));
});
function preview(format, text, images) {
  return JSDOM.fragment(renderToStaticMarkup(React.createElement(TextPreview, {format,text,images})));
}
test('names select familiar structured formats with a plain text fallback', () => {
  for(const [name,kind] of [['GUIDE.MD','markdown'],['a.markdown','markdown'],['data.JSON','json'],['q.sql','sql'],['doc.xml','xml'],['r.csv','csv'],['captions.vtt','vtt'],['.env','text'],['README','text']])assert.equal(textFormatForName(name),kind);
});
test('pasted Markdown uses the local formatter and a sandboxed frame; responses stay with their source',async()=>{
  const {createRoot}=await load('react-dom/client.js');
  const container=document.createElement('div');
  const root=createRoot(container);
  const pending=[];
  globalThis.markdownApi=(url,body)=>new Promise((accept,reject)=>pending.push({url,body,accept,reject}));
  async function render(text,documentId){await act(async()=>root.render(React.createElement(TextPreview,{text,format:'markdown',documentId})));}
  try {
    await render('# First');
    await render('# Second','doc-a');
    assert.deepEqual(pending.map(r=>[r.url,r.body.text]),[['/text-drafts/markdown','# First'],['/text-drafts/markdown','# Second']]);
    assert.equal(pending[1].body.documentId,'doc-a');
    await act(async()=>pending[1].accept({html:'<h1>Second</h1>'}));
    await act(async()=>pending[0].accept({html:'<h1>First</h1>'}));
    const frame=container.querySelector('iframe');
    assert.equal(frame.getAttribute('sandbox'),'');
    assert.equal(frame.getAttribute('srcdoc'),'<h1>Second</h1>');
    await render('# Second','doc-b');
    assert.equal(container.querySelector('iframe'),null);
    assert.equal(pending[2].body.documentId,'doc-b');
    await act(async()=>pending[2].accept({html:'<h1>Second document</h1>'}));
    assert.match(container.querySelector('iframe').getAttribute('srcdoc'),/Second document/);
    await render('unformatted');
    await act(async()=>pending[3].reject(Error('offline error')));
    assert.equal(container.querySelector('pre').textContent,'unformatted');
  } finally { await act(async()=>root.unmount()); delete globalThis.markdownApi; }
});
test('JSON indentation retains number lexemes, escapes and duplicate keys', () => {
  const text='{"code":9007199254740993,"code":1e1000,"value":"a\\u0062"}';
  const result=preview('json',text);
  assert.match(result.querySelector('pre').textContent,/\n  "code": 9007199254740993,\n  "code": 1e1000/);
  assert.match(result.textContent,/a\\u0062/);
  assert.ok(result.querySelector('pre span'));
  assert.equal(preview('json','{oops').querySelector('pre').textContent,'{oops');
});
test('SQL retains clause-like words in comments and literals', () => {
  const result=preview('sql',"select 'from where' as note from items where id=3");
  assert.match(result.querySelector('pre').textContent,/select 'from where' as note\s*\nfrom items\s*\nwhere id/i);
  assert.ok(result.querySelector('pre span'));
});
test('XML indents element-only content and keeps mixed text contiguous', () => {
  const result=preview('xml','<root><p>Hello <b>there</b>!</p><total>2</total></root>');
  assert.match(result.querySelector('pre').textContent,/\n  <p>Hello <b>there<\/b>!<\/p>\n  <total>2<\/total>/);
  assert.equal(preview('xml','<root>').querySelector('pre').textContent,'<root>');
});
test('CSV honors quotes, multiline fields and escaped quotes', () => {
  const result=preview('csv','Item,Note\r\n"A, B","line 1\n""line 2"""');
  assert.deepEqual([...result.querySelectorAll('tbody td')].map(c=>c.textContent),['A, B','line 1\n"line 2"']);
  assert.equal(preview('csv','a,b\n"oops').querySelector('pre').textContent,'a,b\n"oops');
});
test('WebVTT displays cue timing and multiline text; malformed input remains readable', () => {
  const result=preview('vtt','WEBVTT\n\nid\n00:01.000 --> 00:03.000 align:start\nFirst\nSecond');
  assert.match(result.textContent,/00:01.000/);
  assert.match(result.textContent,/First\nSecond/);
  assert.equal(preview('vtt','broken').querySelector('pre').textContent,'broken');
});
test('plain text preserves whitespace',()=>assert.equal(preview('text','  first\n\tsecond').querySelector('pre').textContent,'  first\n\tsecond'));


test('extensionless names use the plain text fallback even if the name is SQL',()=>assert.equal(textFormatForName('SQL'),'text'));
test('incomplete SQL literals and groups stay exactly readable as source',()=>{
  for(const input of ["select 'unterminated from rows","select * from (select a from rows","select x /* from table"]) {
    assert.equal(preview('sql',input).querySelector('pre').textContent,input);
  }
});
test('malformed WebVTT without the header separator stays visible',()=>{
  const input='WEBVTT\n00:00:01.000 --> 00:00:03.000\nVisible caption';
  assert.equal(preview('vtt',input).querySelector('pre').textContent,input);
});

test('large previews mount only the selected section and expose syntax color on Markdown source',async()=>{
  const value='hello '.repeat(65536)+'LAST';
  const {createRoot}=await load('react-dom/client.js');
  const container=document.createElement('div');
  const root=createRoot(container),position={current:0};
  try {
    await act(async()=>root.render(React.createElement(TextPreview,{text:value,format:'text',position})));
    assert.ok(container.querySelector('pre').textContent.length<20000);
    await act(async()=>container.querySelector('[aria-label="Last section"]').click());
    assert.match(container.querySelector('pre').textContent,/LAST$/);
    assert.ok(position.current>0);
    await act(async()=>root.render(React.createElement(TextPreview,{text:'# Title',format:'markdown',source:true})));
    assert.equal(container.querySelector('pre span').textContent,'# Title');
  } finally {await act(async()=>root.unmount());}
});
test('source editor keeps an entire draft behind a bounded editable section',async()=>{
  const {createRoot}=await load('react-dom/client.js');
  const container=document.createElement('div'),root=createRoot(container),position={current:0};
  const original='# heading\n'.repeat(3000)+'LAST';
  try {
    await act(async()=>root.render(React.createElement(TextSourceEditor,{text:original,format:'markdown',onChange:()=>{},position})));
    assert.ok(container.querySelector('textarea').value.length<20000);
    assert.ok(container.querySelector('pre span'));
    await act(async()=>container.querySelector('[aria-label="Last section"]').click());
    assert.match(container.querySelector('textarea').value,/LAST$/);
  } finally {await act(async()=>root.unmount());}
});

test('a long open Markdown fence is completed for this rendered section and stays exact in source',async()=>{
  const {createRoot}=await load('react-dom/client.js');
  const el=document.createElement('div'),root=createRoot(el),calls=[];
  globalThis.markdownApi=async(path,body)=>{calls.push(body.text);return {html:'<h1>Heading</h1><a href="https://remote.invalid">Link</a><img src="https://remote.invalid/pixel" alt="missing"><script>alert(1)</script>'};};
  const text='~~~sql\n'+'select 1;\n'.repeat(5000);
  try{
    await act(async()=>root.render(React.createElement(TextPreview,{text,format:'markdown'})));
    assert.match(calls[0],/\n~~~$/);
    assert.equal(el.querySelector('.markdown-section a').textContent,'Link');
    assert.equal(el.querySelector('a[href],img[src],script'),null);
    assert.match(el.textContent,/missing/);
    await act(async()=>root.render(React.createElement(TextPreview,{text,format:'markdown',source:true})));
    assert.ok(!el.querySelector('pre').textContent.trimEnd().endsWith('~~~'));
  }finally{await act(async()=>root.unmount());delete globalThis.markdownApi;}
});

test('windowed Markdown preview and source move across sections with a wheel gesture, one section at a time',async()=>{
 const {createRoot}=await load('react-dom/client.js');
 const container=document.createElement('div'),root=createRoot(container),position={current:0};
 try{
  await act(async()=>root.render(React.createElement(TextPreview,{text:'## heading\n'.repeat(7000),format:'markdown',source:true,position})));
  const surface=container.querySelector('.text-section-surface');
  await act(async()=>surface.dispatchEvent(new window.WheelEvent('wheel',{bubbles:true,deltaY:50})));
  assert.equal(position.current,1);
  await act(async()=>surface.dispatchEvent(new window.KeyboardEvent('keydown',{key:'PageUp',bubbles:true})));
  assert.equal(position.current,0);
 }finally{await act(async()=>root.unmount());}
});
test('rejected source paste leaves original section, caret, and byte-delta context intact',async()=>{
 const {createRoot}=await load('react-dom/client.js');
 const container=document.createElement('div'),root=createRoot(container),position={current:1};
 const text='x'.repeat(60000);
 let delta,proposed;
 try {
  await act(async()=>root.render(React.createElement(TextSourceEditor,{text,format:'text',position,onChange:(next,change)=>{proposed=next;delta=change;return false;}})));
  const field=container.querySelector('textarea'),original=field.value;
  field.setSelectionRange(5,9);
  const event=new window.Event('paste',{bubbles:true,cancelable:true});
  Object.defineProperty(event,'clipboardData',{value:{getData:()=> '??'}});
  await act(async()=>field.dispatchEvent(event));
  assert.equal(event.defaultPrevented,true);
  assert.equal(field.value,original);
  assert.equal(field.selectionStart,5);
  assert.equal(field.selectionEnd,9);
  assert.equal(position.current,1);
  assert.equal(new Blob([proposed]).size,new Blob([text]).size-new Blob([delta.previous]).size+new Blob([delta.replacement]).size);
 } finally{await act(async()=>root.unmount());}
});
