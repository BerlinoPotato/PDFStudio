import assert from 'node:assert/strict';
import {after, before, test} from 'node:test';
import {mkdir, mkdtemp, readFile, rm, writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';

const modules = resolve(process.env.PDFSTUDIO_TEST_NODE_MODULES || 'web/node_modules');
const load = file => import(pathToFileURL(resolve(modules, file)));
const {JSDOM} = await load('jsdom/lib/api.js');
const {transformWithOxc} = await load('vite/dist/node/index.js');
const {default:React, act} = await load('react/index.js');
let FileStrip, createRoot, cache;

before(async () => {
  const dom = new JSDOM('<body></body>');
  globalThis.window = dom.window;
  globalThis.document = dom.window.document;
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  dom.window.HTMLElement.prototype.showPopover = function () {};
  ({createRoot} = await load('react-dom/client.js'));
  const cacheRoot = resolve(modules, '.cache');
  await mkdir(cacheRoot,{recursive:true});
  cache = await mkdtemp(resolve(cacheRoot, 'pdfstudio-file-strip-'));
  for (const name of ['ActionMenu','FileStrip']) {
    const file = name + '.tsx';
    const source = (await readFile('web/src/' + file,'utf8'))
      .replace(/import ['"].*?\.css['"];/g,'').replaceAll("'./ActionMenu'", "'./ActionMenu.mjs'");
    const {code} = await transformWithOxc(source,file,{jsx:{runtime:'automatic'}});
    await writeFile(resolve(cache,name+'.mjs'),code);
  }
  ({FileStrip} = await import(pathToFileURL(resolve(cache,'FileStrip.mjs'))));
});

after(async () => { if(cache) await rm(cache,{recursive:true,force:true}); });

test('tab order, copy identities and roving focus survive selection and removal',async () => {
  const container = document.body.appendChild(document.createElement('div'));
  const root = createRoot(container);
  let selected = 'a';
  const tab = id => ({id, name:'invoice.pdf', actions:[], onSelect:()=>{selected=id;}});
  const render = ids => act(()=>root.render(React.createElement(FileStrip,{
    items:ids.map(tab),activeId:selected,onAdd(){},onCloseAll(){},closeAllDisabled:false
  })));
  try {
    await render(['a']);
    await render(['b','a']);
    const tabs = () => Array.from(container.querySelectorAll('[role="tab"]'));
    assert.deepEqual(tabs().map(t=>t.title),['invoice.pdf (2)','invoice.pdf']);
    await act(()=>tabs()[1].dispatchEvent(new window.KeyboardEvent('keydown',{key:'ArrowRight',bubbles:true})));
    await render(['b','a']);
    assert.equal(document.activeElement.id,'file-tab-b');
    assert.equal(tabs()[0].getAttribute('aria-selected'),'true');
    await act(()=>tabs()[0].dispatchEvent(new window.KeyboardEvent('keydown',{key:'ArrowUp',bubbles:true})));
    assert.equal(selected,'b');
    await act(()=>tabs()[0].dispatchEvent(new window.KeyboardEvent('keydown',{key:'ArrowDown',bubbles:true})));
    await act(()=>tabs()[1].dispatchEvent(new window.KeyboardEvent('keydown',{key:'ArrowDown',bubbles:true})));
    assert.equal(selected,'a');
    await render(['b','c']);
    assert.deepEqual(tabs().map(t=>t.title),['invoice.pdf (2)','invoice.pdf (3)']);
  } finally {await act(()=>root.unmount());container.remove();}
});

test('context actions target the invoked file and Files exposes pending-only close all',async () => {
  const container = document.body.appendChild(document.createElement('div'));
  const root = createRoot(container);
  const calls = [];
  const tab = id => ({id,name:id,actions:[{label:'Close file',run:()=>calls.push('context '+id)}],
    onSelect:()=>calls.push('select '+id),onClose:()=>calls.push('close '+id)});
  const render = items => act(()=>root.render(React.createElement(FileStrip,{
    items,activeId:'a',onAdd:()=>calls.push('add'),onCloseAll:()=>calls.push('all'),closeAllDisabled:false
  })));
  const click = async text => {
    const item = [...container.querySelectorAll('button')].find(b=>b.textContent.trim()===text);
    assert.ok(item,text);await act(()=>item.click());
  };
  try {
    await render([tab('a'),tab('b')]);
    await act(()=>document.querySelector('#file-tab-b').dispatchEvent(new window.KeyboardEvent('keydown',{key:'F10',shiftKey:true,bubbles:true})));
    await click('Close file');
    await click('Files');await click('Close selected');
    await render([]);await click('Files');await click('Close all files');
    assert.deepEqual(calls,['context b','close a','all']);
  } finally {await act(()=>root.unmount());container.remove();}
});

test('batch attachment gives the oldest duplicate its original label and touch-free drag outside opens once',async () => {
  const container = document.body.appendChild(document.createElement('div'));
  const root = createRoot(container);
  const calls = [];
  const items = ['newer','older'].map(id=>({id,name:'brief.pdf',actions:[],
    onSelect:()=>calls.push('select '+id),onDragOut:()=>calls.push('drag '+id)}));
  try {
    await act(()=>root.render(React.createElement(FileStrip,{items,activeId:'older',
      onAdd:()=>calls.push('add'),onCloseAll(){},closeAllDisabled:false})));
    const button = document.getElementById('file-tab-newer');
    assert.equal(button.title,'brief.pdf (2)');
    button.setPointerCapture = () => {};
    button.hasPointerCapture = () => false;
    const pointer = (type,x) => {
      const event = new window.MouseEvent(type,{bubbles:true,clientX:x,clientY:20});
      Object.defineProperties(event,{pointerId:{value:1},pointerType:{value:'mouse'}});
      return act(()=>button.dispatchEvent(event));
    };
    await pointer('pointerdown',10);await pointer('pointermove',90);await pointer('pointerup',-2);
    await act(()=>button.click());
    await act(()=>container.querySelector('[aria-label="New text draft"]').click());
    assert.deepEqual(calls,['drag newer','add']);
  } finally {await act(()=>root.unmount());container.remove();}
});


test('closing the focused context target moves focus to the selected tab and finally Files',async () => {
  const container = document.body.appendChild(document.createElement('div'));
  const root = createRoot(container);
  const outside = document.body.appendChild(document.createElement('button'));
  let ids = ['a','b'];
  function render() {
    root.render(React.createElement(FileStrip,{
      items:ids.map(id=>({id,name:id,onSelect(){},actions:[{label:'Close file',run(){
        ids = ids.filter(other=>other!==id);
        render();
      }}]})),activeId:ids[0],onAdd(){},onCloseAll(){},closeAllDisabled:false
    }));
  }
  async function close(id) {
    await act(()=>document.getElementById('file-tab-'+id).dispatchEvent(
      new window.KeyboardEvent('keydown',{key:'F10',shiftKey:true,bubbles:true})));
    await act(()=>container.querySelector('[role="menuitem"]').click());
  }
  try {
    await act(render);
    await close('b');
    assert.equal(document.activeElement.id,'file-tab-a');
    await close('a');
    assert.equal(document.activeElement.getAttribute('aria-label'),'Files');
    ids = ['a','b'];await act(render);
    outside.focus();
    ids = ['a'];await act(render);
    assert.equal(document.activeElement,outside);
  } finally {await act(()=>root.unmount());container.remove();outside.remove();}
});

test('unrelated updates preserve a manually scrolled strip and selecting an offscreen tab reveals it',async () => {
  const container = document.body.appendChild(document.createElement('div'));
  const root = createRoot(container);
  const render = (activeId,closeAllDisabled) => act(()=>root.render(React.createElement(FileStrip,{
    items:['a','b'].map(id=>({id,name:id,actions:[],onSelect(){}})),
    activeId,onAdd(){},onCloseAll(){},closeAllDisabled
  })));
  try {
    await render('a',false);
    const row = container.querySelector('[role="tablist"]');
    row.getBoundingClientRect = () => ({left:0,right:100});
    document.getElementById('file-tab-a').getBoundingClientRect = () => ({left:-80,right:-20});
    document.getElementById('file-tab-b').getBoundingClientRect = () => ({left:140,right:210});
    row.scrollLeft = 80;
    await render('a',true);
    assert.equal(row.scrollLeft,80);
    await render('b',true);
    assert.equal(row.scrollLeft,190);
  } finally {await act(()=>root.unmount());container.remove();}
});
