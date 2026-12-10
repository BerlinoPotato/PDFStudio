import assert from 'node:assert/strict';
import {after, test} from 'node:test';
import {readFile, mkdir, mkdtemp, writeFile, rm} from 'node:fs/promises';
import {pathToFileURL} from 'node:url';
import {resolve} from 'node:path';
import {JSDOM} from '../web/node_modules/jsdom/lib/api.js';
import React, {act} from '../web/node_modules/react/index.js';
import {transformWithOxc} from '../web/node_modules/vite/dist/node/index.js';
import {attachDocumentZoom} from '../web/src/documentZoom.ts';
import {importDropFiles} from '../web/src/fileDrop.ts';
import {importProblem,partitionImportErrors} from '../web/src/importPolicy.ts';
import {attachDocumentPan} from '../web/src/documentPan.ts';
import {newObject} from '../web/src/types.ts';
import {captureReadingPosition,restoreReadingPosition} from '../web/src/readingPosition.ts';

const dom = new JSDOM('<!doctype html><div id="root"></div>', {url: 'http://localhost/', pretendToBeVisual: true});
globalThis.window = dom.window;
globalThis.document = dom.window.document;
window.HTMLElement.prototype.showPopover=function(){this.setAttribute('data-open','');};
globalThis.IS_REACT_ACT_ENVIRONMENT = true;
// Initialize the DOM before React DOM detects supported input/focus events.
const {createRoot}=await import('../web/node_modules/react-dom/client.js');
const cacheRoot = resolve('web/node_modules/.cache');
await mkdir(cacheRoot, {recursive: true});
const cache = await mkdtemp(resolve(cacheRoot, 'pdfstudio-ui-check-'));
async function component(name, rewrite = value => value) {
  const source = rewrite(await readFile(`web/src/${name}.tsx`, 'utf8'));
  const compiled = await transformWithOxc(source, `${name}.tsx`, {jsx: {runtime: 'automatic'}});
  await writeFile(resolve(cache, `${name}.mjs`), compiled.code);
  return import(pathToFileURL(resolve(cache, `${name}.mjs`)).href);
}
const {DropWarning} = await component('DropWarning');
const {Notifications}=await component('Notifications');
await writeFile(resolve(cache, 'pdfjs-test.mjs'), `export class TextLayer {textDivs=[];constructor({textContentSource,container}){for(const item of textContentSource.items||[])if(typeof item.str==='string'){const span=document.createElement('span');span.textContent=item.str;container.append(span);this.textDivs.push(span);}}async render(){}cancel(){}}`);
const speechCompiled=await transformWithOxc(await readFile('web/src/speech.ts','utf8'),'speech.ts');
await writeFile(resolve(cache,'speech.mjs'),speechCompiled.code);
const {paragraphGroups,speechChunks,ParagraphSpeaker}=await import(pathToFileURL(resolve(cache,'speech.mjs')).href);
await component('ReadAloud',source=>source.replace("from './speech'","from './speech.mjs'").replace("from './types'",`from '${pathToFileURL(resolve('web/src/types.ts')).href}'`));
const {PdfPage} = await component('PdfPage', source => source.replace("from 'pdfjs-dist'", "from './pdfjs-test.mjs'"));
const closeWarning = await transformWithOxc(await readFile('web/src/useCloseWarning.ts', 'utf8'), 'useCloseWarning.ts');
await writeFile(resolve(cache, 'useCloseWarning.mjs'), closeWarning.code);
const {useCloseWarning} = await import(pathToFileURL(resolve(cache, 'useCloseWarning.mjs')).href);
const focusSource=(await readFile('web/src/useFocusView.ts','utf8')).replace("from './readingPosition'",`from '${pathToFileURL(resolve('web/src/readingPosition.ts')).href}'`);
const focusCompiled=await transformWithOxc(focusSource,'useFocusView.ts');
await writeFile(resolve(cache,'useFocusView.mjs'),focusCompiled.code);
const {useFocusView}=await import(pathToFileURL(resolve(cache,'useFocusView.mjs')).href);
await writeFile(resolve(cache,'reader-pdf-test.mjs'),'export async function pdfLoadError(){return "Add the original file again.";} export function loadPdf(){globalThis.readerLoads++;return {promise:Promise.resolve(globalThis.readerPdf),destroy(){globalThis.readerDestroys++;return Promise.resolve();}}}');
await component('ActionMenu',source=>source.replace("import './ActionMenu.css';",''));
const {BrandLogo}=await component('BrandLogo');
await component('ui',source=>source.replace("from './BrandLogo'","from './BrandLogo.mjs'"));
await writeFile(resolve(cache,'api-test.mjs'),`export const api=(...args)=>args.length===1 && args[0].endsWith('/comments') ? Promise.resolve({notes:[],canUndo:false,canRedo:false}) : globalThis.studioApi(...args);export const uploadFiles=(...args)=>globalThis.studioUpload(...args);export const savePasteText=(name,text)=>globalThis.studioApi('/text-drafts/save',{name,text});export function setToken(){}export const nativeSave=(...args)=>globalThis.studioNativeSave?globalThis.studioNativeSave(...args):Promise.resolve({cancelled:true});`);
const commentsHook=await transformWithOxc((await readFile('web/src/useReadComments.ts','utf8')).replace("from './api'","from './api-test.mjs'"),'useReadComments.ts');
await writeFile(resolve(cache,'useReadComments.mjs'),commentsHook.code);
const {CommentComposer}=await component('ReadComments',source=>source.replace("from './ui'","from './ui.mjs'").replace("from './useReadComments'","from './useReadComments.mjs'").replace("from './clipboard'",`from '${pathToFileURL(resolve('web/src/clipboard.ts')).href}'`).replace("import './ReadComments.css';",''));
const {Reader}=await component('Reader',source=>source
 .replace("from './useReadComments'","from './useReadComments.mjs'")
 .replace("from './ReadComments'","from './ReadComments.mjs'")
 .replace("from './pdf'", "from './reader-pdf-test.mjs'")
 .replace("from './ActionMenu'","from './ActionMenu.mjs'")
 .replaceAll("from './PdfPage'","from './PdfPage.mjs'")
 .replace("from './ReadAloud'","from './ReadAloud.mjs'")
 .replace("from './useFocusView'","from './useFocusView.mjs'")
 .replace("from './documentZoom'",`from '${pathToFileURL(resolve('web/src/documentZoom.ts')).href}'`)
 .replace("from './documentPan'",`from '${pathToFileURL(resolve('web/src/documentPan.ts')).href}'`)
 .replace("from './documentKeyboard'",`from '${pathToFileURL(resolve('web/src/documentKeyboard.ts')).href}'`));

const {EditorToolbar}=await component('EditorToolbar');
const {Inspector}=await component('Inspector',source=>source.replace("from './ui'","from './ui.mjs'"));
const rewriteText=source=>source.replace("from './textWindows'",`from '${pathToFileURL(resolve('web/src/textWindows.ts')).href}'`).replace("from './TextPreview'","from './TextPreview.mjs'").replace("from './textFormats'",`from '${pathToFileURL(resolve('web/src/textFormats.ts')).href}'`);
await component('TextPreview',source=>rewriteText(source).replace("from './api'","from './api-test.mjs'").replace("import './TextPreview.css';",''));
await component('PasteReader',source=>rewriteText(source).replace("from './clipboard'",`from '${pathToFileURL(resolve('web/src/clipboard.ts')).href}'`));
const {SourceReader}=await component('SourceReader',source=>rewriteText(source).replace("from './api'","from './api-test.mjs'").replace("from './Reader'","from './Reader.mjs'").replace("from './ui'","from './ui.mjs'"));
const {FeedbackPanel}=await component('Feedback',source=>source.replace("from './api'","from './api-test.mjs'").replace("from './ui'","from './ui.mjs'"));
const {Tools}=await component('Tools',source=>source.replace("from './api'","from './api-test.mjs'").replace("from './ui'","from './ui.mjs'"));
await writeFile(resolve(cache,'app-stubs.mjs'),`import React from 'react';import {EditorToolbar} from './EditorToolbar.mjs';export {Inspector} from './Inspector.mjs';export const Editor=React.forwardRef((props,ref)=>{globalThis.editorProps=props;React.useImperativeHandle(ref,()=>globalThis.testEditorHandle,[]);return React.createElement(EditorToolbar,{tool:props.tool,onTool:props.onTool,onText(){},onImage(){}});});export const Organize=()=>React.createElement('div',null,'Organize test workspace');export const TemplateControls=()=>null;`);
await component('FileStrip',source=>source.replace("from './ActionMenu'","from './ActionMenu.mjs'").replace("import './FileStrip.css';",''));
await component('HtmlWorkspacePane',source=>source.replace("from './htmlWorkspace'",`from '${pathToFileURL(resolve('web/src/htmlWorkspace.ts')).href}'`));
await component('UpdateSettings',source=>source.replace("from './api'","from './api-test.mjs'"));
const {default:App}=await component('App',source=>source
 .replace("from './UpdateSettings'","from './UpdateSettings.mjs'")
 .replace("from './PasteReader'","from './PasteReader.mjs'")
 .replace("from './HtmlWorkspacePane'","from './HtmlWorkspacePane.mjs'")
 .replace("from './htmlWorkspace'",`from '${pathToFileURL(resolve('web/src/htmlWorkspace.ts')).href}'`)
 .replace(/import\('\.\/(Reader|SourceReader|Tools)'\)/g,"import('./$1.mjs')")
 .replace(/import\('\.\/(Organize|Editor|Templates)'\)/g,"import('./app-stubs.mjs')")
 .replace("from './api'","from './api-test.mjs'")
 .replace("from './ui'","from './ui.mjs'")
 .replace("from './BrandLogo'","from './BrandLogo.mjs'")
 .replace("from './FileStrip'","from './FileStrip.mjs'")
 .replace("from './Reader'","from './Reader.mjs'")
 .replace("from './SourceReader'","from './SourceReader.mjs'")
 .replace("from './Tools'","from './Tools.mjs'")
 .replace("from './Feedback'","from './Feedback.mjs'")
 .replace("from './DropWarning'","from './DropWarning.mjs'")
 .replace("from './Notifications'","from './Notifications.mjs'")
 .replace("from './useCloseWarning'","from './useCloseWarning.mjs'")
 .replace(/from '\.\/(Organize|Editor|Inspector|Templates)'/g,"from './app-stubs.mjs'")
 .replace("from './types'",`from '${pathToFileURL(resolve('web/src/types.ts')).href}'`)
 .replace("from './clipboard'",`from '${pathToFileURL(resolve('web/src/clipboard.ts')).href}'`)
 .replace("from './fileDrop'",`from '${pathToFileURL(resolve('web/src/fileDrop.ts')).href}'`)
 .replace("from './importPolicy'",`from '${pathToFileURL(resolve('web/src/importPolicy.ts')).href}'`));

after(async () => {dom.window.close(); await rm(cache, {recursive: true, force: true});});

test('mixed drops pass every file to the same local content validator as the picker',()=>{
 const files=['a.pdf','image.png','slides.pptx','report.html','notes.md','server.log','captions.vtt','data.unknown','binary.exe'].map(name=>new File(['sample'],name));
 assert.deepEqual(importDropFiles(files),{accepted:files,ignored:[]});assert.deepEqual(importDropFiles([]),{accepted:[],ignored:[]});
});

function zoomFixture({percent = 100, count = 1} = {}) {
  const viewport = document.createElement('div');
  const pageWidth = 1000, pageHeight = 1400;
  Object.defineProperty(viewport, 'clientHeight', {value: 600});
  viewport.scrollLeft = 150;
  viewport.scrollTop = count > 1 ? 1800 : 300;
  let scale = percent / 100, requested = percent, callbacks = 0, reads = 0;
  let nextFrame = 0;
  const frames = new Map();
  const requestFrame = window.requestAnimationFrame, cancelFrame = window.cancelAnimationFrame;
  window.requestAnimationFrame = callback => {frames.set(++nextFrame, callback); return nextFrame;};
  window.cancelAnimationFrame = id => frames.delete(id);
  const frame = () => {const callbacks = [...frames.values()]; frames.clear(); callbacks.forEach(callback => callback());};
  const pages = Array.from({length: count}, (_, i) => {
    const page = document.createElement('div');
    page.dataset.readerPage = String(i + 1);
    page.dataset.readerWidth = String(pageWidth);
    page.getBoundingClientRect = () => {
      reads++;
      const left = 100 + 24 - viewport.scrollLeft;
      const top = 50 + 24 + i * (pageHeight * scale + 24) - viewport.scrollTop;
      const width = pageWidth * scale, height = pageHeight * scale;
      return {left, top, width, height, right: left + width, bottom: top + height};
    };
    viewport.append(page);
    return page;
  });
  const control = attachDocumentZoom(viewport, value => {requested = value; callbacks++;});
  const wheel = (extra = {}) => {
    const event = new dom.window.WheelEvent('wheel', {cancelable: true, deltaY: -100, clientX: 450, clientY: 350, ...extra});
    viewport.dispatchEvent(event);
    return event;
  };
  const commit = () => {scale = requested / 100; control.restore();};
  const point = (page, x, y) => {
    const rect = page.getBoundingClientRect();
    return [rect.left + x * rect.width, rect.top + y * rect.height];
  };
  const dispose = control.dispose;
  control.dispose = () => {dispose(); window.requestAnimationFrame = requestFrame; window.cancelAnimationFrame = cancelFrame;};
  return {viewport, pages, control, wheel, commit, point, frame, percent: () => requested, callbacks: () => callbacks, reads: () => reads};
}

test('ordinary wheel scrolls normally; Ctrl+wheel zooms only the document', () => {
  const f = zoomFixture();
  assert.equal(f.wheel().defaultPrevented, false);
  assert.equal(f.percent(), 100);
  const rect = f.pages[0].getBoundingClientRect();
  const x = (450 - rect.left) / rect.width, y = (350 - rect.top) / rect.height;
  assert.equal(f.wheel({ctrlKey: true}).defaultPrevented, true);
  f.frame();
  assert.ok(f.percent() > 100);
  f.commit();
  const [left, top] = f.point(f.pages[0], x, y);
  assert.ok(Math.abs(left - 450) < .001);
  assert.ok(Math.abs(top - 350) < .001);
  f.control.dispose();
  assert.equal(f.wheel({ctrlKey: true}).defaultPrevented, false);
});

test('continuous zoom anchors a later page and accumulates rapid wheel events', () => {
  const f = zoomFixture({count: 400});
  const rect = f.pages[1].getBoundingClientRect();
  const x = (450 - rect.left) / rect.width, y = (350 - rect.top) / rect.height;
  f.wheel({ctrlKey: true});
  f.wheel({ctrlKey: true});
  assert.equal(f.callbacks(), 0);
  f.frame();
  assert.equal(f.callbacks(), 1);
  assert.ok(f.percent() > 122);
  assert.ok(f.reads() < 30, 'Large documents should not measure every page per wheel event');
  f.commit();
  const [left, top] = f.point(f.pages[1], x, y);
  assert.ok(Math.abs(left - 450) < .001);
  assert.ok(Math.abs(top - 350) < .001);
  f.control.dispose();
});

test('PDF limits still consume browser zoom; line-mode wheel and zoom out work', () => {
  for (const [percent, deltaY] of [[500, -100], [25, 100]]) {
    const f = zoomFixture({percent});
    assert.equal(f.wheel({ctrlKey: true, deltaY}).defaultPrevented, true);
    assert.equal(f.percent(), percent);
    f.control.dispose();
  }
  const f = zoomFixture();
  f.wheel({ctrlKey: true, deltaY: 3, deltaMode: 1});
  f.frame();
  assert.ok(f.percent() < 100);
  f.control.dispose();
});

test('wheel input arriving before the previous layout commit is retained', () => {
  const f = zoomFixture();
  f.wheel({ctrlKey: true});
  f.frame();
  const first = f.percent();
  f.wheel({ctrlKey: true});
  f.commit();
  f.frame();
  assert.ok(f.percent() > first);
  f.commit();
  f.control.dispose();
});

function pointer(target, type, extra = {}) {
  const event = new dom.window.MouseEvent(type, {bubbles: true, cancelable: true, button: 0, buttons: 1, clientX: 400, clientY: 400, ...extra});
  Object.defineProperty(event, 'pointerId', {value: 1});
  target.dispatchEvent(event);
  return event;
}

function panFixture(hand = true, editor = false, panEmpty = false) {
  const viewport = document.createElement('div'), canvas = document.createElement('canvas');
  const scroll = editor ? document.createElement('div') : viewport;
  viewport.tabIndex = 0;
  viewport.append(canvas);
  document.body.append(viewport);
  scroll.scrollLeft = 100; scroll.scrollTop = 200;
  const control = attachDocumentPan(viewport, {isHand: () => hand, scrollTarget: scroll, panEmpty});
  const key = (type, target = window) => {
    const event = new dom.window.KeyboardEvent(type, {bubbles: true, cancelable: true, code: 'Space', key: ' '});
    target.dispatchEvent(event);
    return event;
  };
  return {viewport, canvas, scroll, control, key, setHand(value) {hand = value; control.update();}, dispose() {control.dispose(); viewport.remove();}};
}

test('Hand drag pans both axes without reaching drawing/selection handlers', () => {
  const f = panFixture();
  let drawings = 0;
  f.canvas.addEventListener('pointerdown', () => drawings++);
  assert.ok(f.viewport.classList.contains('document-pan-ready'));
  assert.equal(pointer(f.canvas, 'pointerdown').defaultPrevented, true);
  assert.ok(f.viewport.classList.contains('document-panning'));
  pointer(window, 'pointermove', {clientX: 310, clientY: 260});
  assert.equal(f.scroll.scrollLeft, 190);
  assert.equal(f.scroll.scrollTop, 340);
  pointer(window, 'pointerup');
  assert.equal(drawings, 0);
  assert.ok(!f.viewport.classList.contains('document-panning'));
  assert.ok(f.viewport.classList.contains('document-pan-ready'));
  f.setHand(false);
  assert.equal(pointer(f.canvas, 'pointerdown').defaultPrevented, false);
  assert.equal(drawings, 1);
  pointer(window, 'pointerup');
  f.dispose();
});

test('Space pans the editor scroll container, then restores text/drawing interaction', () => {
  const f = panFixture(false, true);
  pointer(f.viewport, 'pointerenter');
  assert.equal(f.key('keydown').defaultPrevented, true);
  assert.equal(pointer(f.canvas, 'mousedown').defaultPrevented, true);
  pointer(f.canvas, 'pointerdown');
  pointer(window, 'pointermove', {clientX: 350, clientY: 300});
  assert.equal(f.scroll.scrollTop, 300);
  assert.equal(f.scroll.scrollLeft, 150);
  f.key('keyup');
  assert.ok(f.viewport.classList.contains('document-panning'), 'Releasing Space mid-drag must not start drawing');
  pointer(window, 'pointerup');
  assert.ok(!f.viewport.classList.contains('document-pan-ready'));
  assert.equal(pointer(f.canvas, 'pointerdown').defaultPrevented, false);
  pointer(window, 'pointerup');
  f.dispose();
});

test('automatic reader cursor selects text, pans blank space and preserves Shift selection',()=>{
 const f=panFixture(false,false,true);
 const layer=document.createElement('div');layer.className='textLayer';
 const text=document.createElement('span');text.textContent='Selectable text';layer.append(text);f.viewport.append(layer);
 assert.ok(f.viewport.classList.contains('document-auto-pan'));
 assert.ok(!f.viewport.classList.contains('document-pan-ready'));
 assert.equal(pointer(text,'pointerdown').defaultPrevented,false);
 assert.equal(pointer(text,'mousedown').defaultPrevented,false);
 pointer(window,'pointermove',{clientX:350,clientY:300});
 assert.equal(f.scroll.scrollTop,200);
 // Holding Space after selection has started must not steal the drag.
 pointer(f.viewport,'pointerenter');f.key('keydown');
 assert.ok(!f.viewport.classList.contains('document-pan-ready'));
 pointer(window,'pointerup');f.key('keyup');
 assert.equal(pointer(layer,'pointerdown',{shiftKey:true}).defaultPrevented,false);
 pointer(window,'pointerup');
 assert.equal(pointer(layer,'pointerdown',{button:2}).defaultPrevented,false);
 assert.equal(pointer(layer,'pointerdown').defaultPrevented,true);
 pointer(window,'pointermove',{clientX:350,clientY:300});
 assert.equal(f.scroll.scrollTop,300);assert.equal(f.scroll.scrollLeft,150);
 pointer(window,'pointerup');
 f.key('keydown');assert.equal(pointer(text,'pointerdown').defaultPrevented,true);
 f.key('keyup');assert.ok(f.viewport.classList.contains('document-panning'));
 pointer(window,'pointerup');assert.ok(!f.viewport.classList.contains('document-pan-ready'));
 f.dispose();assert.ok(!f.viewport.classList.contains('document-auto-pan'));
});

test('panning preserves Space typing, ignores an existing stroke, and resets on blur/cancel', () => {
  const f = panFixture(false);
  pointer(f.viewport, 'pointerenter');
  const input = document.createElement('textarea'); f.viewport.append(input);
  assert.equal(f.key('keydown', input).defaultPrevented, false);
  assert.ok(!f.viewport.classList.contains('document-pan-ready'));
  pointer(f.canvas, 'pointerdown');
  f.key('keydown');
  assert.ok(!f.viewport.classList.contains('document-pan-ready'));
  pointer(window, 'pointerup');
  f.key('keydown');
  pointer(f.canvas, 'pointerdown');
  window.dispatchEvent(new dom.window.Event('blur'));
  assert.ok(!f.viewport.classList.contains('document-pan-ready'));
  f.setHand(true);
  pointer(f.canvas, 'pointerdown');
  pointer(window, 'pointercancel');
  assert.ok(!f.viewport.classList.contains('document-panning'));
  f.dispose();
  assert.equal(pointer(f.canvas, 'pointerdown').defaultPrevented, false);
});

test('PDF bitmaps are reused during zoom, rendered after idle, and swapped only when ready', async () => {
  const originalContext = window.HTMLCanvasElement.prototype.getContext;
  const originalSetTimeout = window.setTimeout, originalClearTimeout = window.clearTimeout;
  const timers = new Map(); let id = 0, copies = 0, ready = 0;
  globalThis.devicePixelRatio = 2;
  window.HTMLCanvasElement.prototype.getContext = () => ({drawImage() {copies++;}});
  window.setTimeout = (callback, delay) => {assert.equal(delay, 160); timers.set(++id, callback); return id;};
  window.clearTimeout = timer => timers.delete(timer);
  const jobs = [];
  const page = {
    rotate: 0,
    getViewport({scale, rotation}) {return {width:600*scale, height:800*scale, scale, rotation};},
    async getTextContent() {return {items: []};},
    render({canvas, viewport}) {
      let resolve, reject;
      const promise = new Promise((yes, no) => {resolve = yes; reject = no;});
      const job = {viewport, pixels:canvas.width*canvas.height, done:false, canceled:false,
        resolve() {this.done=true; resolve();},
        cancel() {if(!this.done) {this.canceled=true; const error=new Error('canceled'); error.name='RenderingCancelledException'; reject(error);}},
      };
      jobs.push(job);
      return {promise, cancel:() => job.cancel()};
    },
  };
  const pdf = {async getPage() {return page;}};
  const container = document.createElement('div'); document.body.append(container);
  const root = createRoot(container);
  const render = (width, query = '') => act(async () => {root.render(React.createElement(PdfPage, {pdf, number:1, width, query, deferRender:true, onReady:() => ready++}));});
  const idle = () => act(async () => {const callbacks=[...timers.values()]; timers.clear(); callbacks.forEach(callback=>callback());});
  try {
    await render(600);
    assert.equal(jobs.length, 1);
    await act(async () => {jobs[0].resolve();});
    const front = container.querySelector('canvas');
    assert.equal(front.width, 1200);
    await render(900); await render(1200);
    assert.equal(jobs.length, 1, 'Wheel movement must not repeatedly render the PDF');
    assert.equal(front.width, 1200);
    assert.equal(container.querySelector('.pdf-page').style.width, '1200px');
    assert.equal(container.querySelector('.pdf-text-scale').style.transform, 'scale(2)');
    assert.equal(container.querySelector('.textLayer').style.transform, '', 'PDF.js must retain ownership of text rotation');
    await idle();
    assert.equal(jobs.length, 2);
    assert.equal(front.width, 1200, 'Keep the existing page visible until the new render finishes');
    await render(1500); await idle();
    assert.equal(jobs[1].canceled, true);
    assert.equal(jobs.length, 3);
    await act(async () => {jobs[2].resolve();});
    assert.equal(copies, 2);
    assert.equal(ready, 2);
    assert.ok(front.width*front.height <= 8000000);
    assert.ok(jobs.every(job=>job.pixels <= 8000000));
    await render(1500, 'search');
    assert.equal(jobs.length, 3, 'Searching must not redraw the bitmap');
    await render(1800); await idle();
    await act(() => root.unmount());
    assert.equal(jobs[3].canceled, true);
    assert.equal(timers.size, 0);
  } finally {
    await act(() => root.unmount());
    container.remove();
    window.HTMLCanvasElement.prototype.getContext = originalContext;
    window.setTimeout = originalSetTimeout; window.clearTimeout = originalClearTimeout;
  }
});

test('browser-close guard blocks closing with work and removes itself after Quit/cleanup', async () => {
  function Guard({hasWork}) {useCloseWarning(hasWork); return null;}
  const container = document.createElement('div'), root = createRoot(container);
  const close = () => {const event = new dom.window.Event('beforeunload', {cancelable:true}); window.dispatchEvent(event); return event.defaultPrevented;};
  try {
    await act(() => root.render(React.createElement(Guard, {hasWork:false})));
    assert.equal(close(), false);
    await act(() => root.render(React.createElement(Guard, {hasWork:true})));
    assert.equal(close(), true);
    await act(() => root.render(React.createElement(Guard, {hasWork:false})));
    assert.equal(close(), false);
  } finally {await act(() => root.unmount());}
  assert.equal(close(), false);
});

test('desktop title-bar close opens the save reminder and Keep working preserves the session',async()=>{
 globalThis.localStorage=window.localStorage;globalThis.ResizeObserver=class{observe(){}disconnect(){}};
 const originalShow=window.HTMLDialogElement.prototype.showModal,originalClose=window.HTMLDialogElement.prototype.close;
 window.HTMLDialogElement.prototype.showModal=function(){this.setAttribute('open','');};window.HTMLDialogElement.prototype.close=function(){this.removeAttribute('open');};
 const calls=[];globalThis.studioApi=async path=>{calls.push(path);return path==='/config'?{token:'test',version:'0.1.012',profiles:[],documents:[]}:{};};
 const container=document.createElement('div');document.body.append(container);const root=createRoot(container);
 try{
  await act(async()=>root.render(React.createElement(App)));
  assert.equal(window.__pdfStudioReady,true);
  await act(async()=>window.dispatchEvent(new window.Event('pdfstudio:close-request')));
  assert.match(container.querySelector('dialog').textContent,/Save any results/);
  await act(async()=>[...container.querySelectorAll('dialog button')].find(b=>b.textContent==='Keep working').click());
  assert.equal(container.querySelector('dialog'),null);assert.ok(!calls.includes('/quit'));
  await act(async()=>window.dispatchEvent(new window.Event('pdfstudio:close-request')));
  await act(async()=>[...container.querySelectorAll('dialog button')].find(b=>b.textContent==='Quit PDF Studio').click());
  assert.equal(calls.filter(path=>path==='/quit').length,1);
 }finally{await act(async()=>root.unmount());container.remove();window.HTMLDialogElement.prototype.showModal=originalShow;window.HTMLDialogElement.prototype.close=originalClose;}
 assert.equal(window.__pdfStudioReady,false);
});

test('reading position survives viewport movement and page rescaling in both directions', () => {
 const viewport=document.createElement('div'),page=document.createElement('div');
 viewport.append(page);page.dataset.readerPage='12';
 viewport.scrollLeft=180;viewport.scrollTop=700;
 let left=225,top=350,scale=1;
 viewport.getBoundingClientRect=()=>({left,top,width:700,height:600});
 page.getBoundingClientRect=()=>{
  const x=left+24-viewport.scrollLeft,y=top+24-viewport.scrollTop,w=1200*scale,h=1800*scale;
  return {left:x,top:y,right:x+w,bottom:y+h,width:w,height:h};
 };
 const snapshot=captureReadingPosition(viewport);
 assert.ok(snapshot);
 left=0;top=0;scale=1.4;
 restoreReadingPosition(viewport,snapshot);
 const moved=captureReadingPosition(viewport);
 assert.ok(Math.abs(moved.x-snapshot.x)<.00001);
 assert.ok(Math.abs(moved.y-snapshot.y)<.00001);
 left=225;top=350;scale=1;
 restoreReadingPosition(viewport,moved);
 assert.ok(Math.abs(viewport.scrollLeft-180)<.00001);
 assert.ok(Math.abs(viewport.scrollTop-700)<.00001);
});

test('leaving Focus recovers clamped offsets, while retaining movement made in Focus', async () => {
 let api;
 function Harness(){
  const pages=React.useRef(null),toolbar=React.useRef(null);
  api=useFocusView(pages,toolbar,true,'page1|150%');
  React.useLayoutEffect(()=>{api.restoreLayout(true);});
  return React.createElement('section',null,React.createElement('div',{ref:toolbar}),React.createElement('div',{ref:pages,tabIndex:0},React.createElement('div',{'data-reader-page':'1'})));
 }
 const container=document.createElement('div');document.body.append(container);const root=createRoot(container);
 try{
  await act(async()=>{root.render(React.createElement(Harness));});
  const viewport=container.querySelector('[tabindex]'),page=viewport.firstElementChild;
  let left=200,top=900;
  Object.defineProperty(viewport,'clientWidth',{get:()=>api.active?1200:600});
  Object.defineProperty(viewport,'clientHeight',{get:()=>api.active?1000:500});
  Object.defineProperty(viewport,'scrollLeft',{get:()=>left=Math.max(0,Math.min(left,1048-viewport.clientWidth)),set:value=>{left=Math.max(0,Math.min(value,1048-viewport.clientWidth));}});
  Object.defineProperty(viewport,'scrollTop',{get:()=>top=Math.max(0,Math.min(top,1648-viewport.clientHeight)),set:value=>{top=Math.max(0,Math.min(value,1648-viewport.clientHeight));}});
  viewport.getBoundingClientRect=()=>({left:api.active?0:225,top:api.active?0:300,width:viewport.clientWidth,height:viewport.clientHeight});
  page.getBoundingClientRect=()=>{const box=viewport.getBoundingClientRect(),x=box.left+Math.max(24,(viewport.clientWidth-1000)/2)-viewport.scrollLeft,y=box.top+24-viewport.scrollTop;return {left:x,top:y,right:x+1000,bottom:y+1600,width:1000,height:1600};};
  await act(async()=>{api.change(true);});
  assert.equal(viewport.scrollLeft,0);assert.equal(viewport.scrollTop,648);
  await act(async()=>{api.change(false);});
  assert.ok(Math.abs(viewport.scrollLeft-200)<.00001);
  assert.ok(Math.abs(viewport.scrollTop-900)<.00001);
  await act(async()=>{api.change(true);});
  viewport.scrollTop=400;
  await act(async()=>{api.change(false);});
  assert.ok(Math.abs(viewport.scrollTop-400)<.00001,'Retain the new reading position after panning in Focus');
 }finally{await act(async()=>{root.unmount();});container.remove();}
});

test('Focus view preserves the live reader, reveals controls, supports keyboard and exits safely', async () => {
 const originalContext=window.HTMLCanvasElement.prototype.getContext;
 const originalSetTimeout=window.setTimeout,originalClearTimeout=window.clearTimeout;
 const originalFullscreen=window.HTMLElement.prototype.requestFullscreen;
 const originalObserver=globalThis.ResizeObserver;
 const timers=new Map();let timerId=0,fullscreenCalls=0;
 window.setTimeout=(callback,delay)=>{timers.set(++timerId,{callback,delay});return timerId;};
 window.clearTimeout=id=>timers.delete(id);
 window.HTMLCanvasElement.prototype.getContext=()=>({drawImage(){}});
 window.HTMLElement.prototype.requestFullscreen=()=>{fullscreenCalls++;return Promise.resolve();};
 globalThis.ResizeObserver=class {observe(){}disconnect(){}};
 globalThis.localStorage=window.localStorage;globalThis.devicePixelRatio=1;
 globalThis.readerLoads=0;globalThis.readerDestroys=0;
 const pdfPage={rotate:0,getViewport({scale,rotation}){return {width:600*scale,height:800*scale,scale,rotation};},render(){return {promise:Promise.resolve(),cancel(){}};},async getTextContent(){return {items:[]};}};
 globalThis.readerPdf={numPages:2,async getPage(){return pdfPage;}};
 const doc={id:'focus-qa',fingerprint:'focus-qa',name:'Synthetic.pdf',size:100,pages:[1,2].map(number=>({number,width:600,height:800,rotation:0}))};
 localStorage.setItem('pdfstudio.read.focus-qa',JSON.stringify({page:2,zoom:'150%',layout:'Single page',rotation:0,quality:'Auto',tool:'text'}));
 const container=document.createElement('div');document.body.append(container);const root=createRoot(container),changes=[];
 const tick=delay=>act(async()=>{for(const [id,item] of [...timers])if(item.delay===delay){timers.delete(id);item.callback();}});
 const key=(key,extra={})=>{
  const event=new dom.window.KeyboardEvent('keydown',{key,bubbles:true,cancelable:true,...extra});
  (document.activeElement??document.body).dispatchEvent(event);return event;
 };
 try{
  await act(async()=>{root.render(React.createElement(Reader,{doc,focusAvailable:true,onFocusChange:value=>changes.push(value)}));});
  const entry=container.querySelector('[aria-label="Enter focus view"]'),pages=container.querySelector('.reader-pages'),canvas=container.querySelector('canvas'),search=container.querySelector('[data-reader-search]');
  pages.scrollTop=420;pages.scrollLeft=125;
  await act(async()=>{entry.focus();entry.click();});
  assert.ok(container.querySelector('.reader-focus'));
  assert.equal(changes.at(-1),true);
  assert.equal(document.activeElement,pages);
  assert.equal(fullscreenCalls,0,'Focus view must stay inside the browser content area');
  assert.equal(container.querySelector('canvas'),canvas,'Keep the existing PDF mounted');
  assert.equal(readerLoads,1);
  assert.equal(pages.scrollTop,420);assert.equal(pages.scrollLeft,125);
  await tick(1500);
  assert.ok(!container.querySelector('.reader-toolbar').classList.contains('is-visible'));
  await act(async()=>{key('Tab');});
  assert.ok(container.querySelector('.reader-toolbar').classList.contains('is-visible'));
  const hand=container.querySelector('[aria-label="Previous page"]');
  assert.equal(document.activeElement,hand,'Tab from the page should enter the document controls');
  await act(async()=>{hand.focus();});
  await tick(1500);
  assert.ok(container.querySelector('.reader-toolbar').classList.contains('is-visible'),'Focused controls must stay visible');
  await act(async()=>{const action=document.createElement('button');container.querySelector('.reader-controls').append(action);action.dispatchEvent(new dom.window.MouseEvent('click',{bubbles:true,detail:1}));action.remove();});
  assert.equal(document.activeElement,pages,'Mouse toolbar actions should return focus to the PDF');
  await act(async()=>{pages.focus();});await tick(1500);
  const reveal=container.querySelector('.focus-reveal');
  await act(async()=>{pointer(reveal,'pointerover');});
  assert.ok(container.querySelector('.reader-toolbar').classList.contains('is-visible'));
  await act(async()=>{pointer(reveal,'pointerout',{relatedTarget:pages});});await tick(1500);
  await act(async()=>{assert.equal(key('f',{ctrlKey:true}).defaultPrevented,true);});
  assert.equal(document.activeElement,search);
  await tick(1500);
  assert.ok(container.querySelector('.reader-toolbar').classList.contains('is-visible'),'Search input must remain usable');
  const dialog=document.createElement('dialog');dialog.setAttribute('open','');document.body.append(dialog);
  await act(async()=>{assert.equal(key('Escape').defaultPrevented,false);});
  assert.ok(container.querySelector('.reader-focus'),'A modal above the reader owns Escape first');
  dialog.remove();
  await act(async()=>{assert.equal(key('Escape').defaultPrevented,true);});
  assert.equal(search.parentElement.hidden,true);
  assert.ok(container.querySelector('.reader-focus'));
  await act(async()=>{assert.equal(key('Escape').defaultPrevented,true);});
  assert.equal(container.querySelector('.reader-focus'),null);
  assert.equal(document.activeElement,entry);
  assert.equal(changes.at(-1),false);
  assert.equal(container.querySelector('[aria-label="Zoom"]').value,'150%');
  assert.equal(container.querySelector('.inline-label input').value,'2');
  assert.equal(container.querySelector('canvas'),canvas);
  assert.equal(readerDestroys,0);
  await act(async()=>{entry.click();});
  await act(async()=>{container.querySelector('[aria-label="Exit focus view"]').click();});
  assert.equal(container.querySelector('.reader-focus'),null);
  await act(async()=>{entry.click();});
  await act(async()=>{root.unmount();});
  assert.equal(changes.at(-1),false);
  assert.equal(readerDestroys,1);
  assert.equal(timers.size,0);
 }finally{
  await act(async()=>{root.unmount();});container.remove();
  window.HTMLCanvasElement.prototype.getContext=originalContext;
  window.setTimeout=originalSetTimeout;window.clearTimeout=originalClearTimeout;
  window.HTMLElement.prototype.requestFullscreen=originalFullscreen;
  globalThis.ResizeObserver=originalObserver;
  localStorage.removeItem('pdfstudio.read.focus-qa');
 }
});

test('warning shows 10 through 1, expires, restarts for a new drop, and dismisses', async () => {
  const timers = new Map();
  let timerId = 0, closed = 0;
  const setInterval = window.setInterval, clearInterval = window.clearInterval;
  window.setInterval = callback => {timers.set(++timerId, callback); return timerId;};
  window.clearInterval = id => timers.delete(id);
  const container = document.getElementById('root'), root = createRoot(container);
  const onClose = () => {closed++; root.render(null);};
  const render = key => act(() => root.render(React.createElement(DropWarning, {key, names: ['slides.pptx'], onClose})));
  const tick = () => act(() => {for (const callback of [...timers.values()]) callback();});
  try {
    await render('first');
    assert.match(container.textContent, /Ignored 1 non-PDF file/);
    assert.equal(container.querySelector('[role="status"] .warning-countdown'), null);
    const seen = [];
    for (let n = 10; n >= 1; n--) {
      seen.push(Number(container.querySelector('.warning-countdown').textContent));
      await tick();
    }
    assert.deepEqual(seen, [10,9,8,7,6,5,4,3,2,1]);
    assert.equal(closed, 1);
    assert.equal(container.querySelector('.warning-toast'), null);
    assert.equal(timers.size, 0);
    await render('second');
    await tick();
    await tick();
    assert.equal(container.querySelector('.warning-countdown').textContent, '8');
    await render('third');
    assert.equal(container.querySelector('.warning-countdown').textContent, '10');
    assert.equal(timers.size, 1);
    await act(() => container.querySelector('button').click());
    assert.equal(closed, 2);
    assert.equal(timers.size, 0);
  } finally {
    await act(() => root.unmount());
    window.setInterval = setInterval;
    window.clearInterval = clearInterval;
  }
});


test('paragraph groups preserve TextLayer indices, line wrapping, gaps and chunk text',()=>{
 const item=(str,x,y,eol=false)=>({str,transform:[12,0,0,12,x,y],height:12,width:str.length*5,hasEOL:eol});
 const groups=paragraphGroups([item('',0,0),item('First',40,700),item('line',70,700,true),{type:'beginMarkedContent'},item('continued.',40,685,true),item('Second paragraph.',40,650,true)],2);
 assert.equal(groups.length,2);assert.equal(groups[0].text,'First line continued.');
 assert.deepEqual(groups[0].items,[1,2,3]);assert.deepEqual(groups[1].items,[4]);assert.equal(groups[0].page,2);
 const long='paragraph '.repeat(200).trim(),chunks=speechChunks(long);
 assert.ok(chunks.every(chunk=>chunk.length<=650));assert.equal(chunks.join(' '),long);
});

test('paragraph speaker highlights on voice start, keeps groups across chunks, pauses and ignores stale events',async()=>{
 const spoken=[],seen=[],states=[],errors=[];let canceled=0,paused=0,resumed=0;
 const synth={speak:u=>spoken.push(u),cancel:()=>canceled++,pause:()=>paused++,resume:()=>resumed++};
 const speaker=new ParagraphSpeaker(synth,text=>({text}));
 const paragraphs=[{page:1,index:0,text:'long paragraph '.repeat(100),items:[0,1]},{page:2,index:0,text:'Next paragraph',items:[2]}];
 async function* groups(){yield* paragraphs;}
 speaker.start(groups(),{localService:true,lang:'en',voiceURI:'local'},1,{group:g=>seen.push(g),state:s=>states.push(s),error:e=>errors.push(e)});
 await Promise.resolve();await Promise.resolve();await Promise.resolve();
 assert.equal(spoken.length,1);assert.equal(seen.length,0,'Highlight starts with actual speech');
 const stale=spoken[0];spoken[0].onstart();assert.equal(seen[0],paragraphs[0]);
 speaker.pause();assert.equal(states.at(-1),'paused');speaker.resume();assert.equal(states.at(-1),'speaking');
 let index=0;while(index<spoken.length&&index<20){const current=spoken[index++];current.onstart();current.onend();await Promise.resolve();await Promise.resolve();await Promise.resolve();}
 assert.equal(seen.filter(x=>x===paragraphs[0]).length,1);assert.ok(seen.includes(paragraphs[1]));assert.equal(states.at(-1),'idle');assert.equal(seen.at(-1),null);
 const count=spoken.length;stale.onend();stale.onstart();await Promise.resolve();assert.equal(spoken.length,count);
 assert.ok(canceled>=2&&paused===1&&resumed>=2);assert.deepEqual(errors,[]);
 speaker.start(groups(),{localService:false},1,{group(){},state(){},error:e=>errors.push(e)});assert.match(errors[0],/local voice/);assert.equal(spoken.length,count);
});

test('single PDF radio selection drives tables and clears stale previews on every input change',async()=>{
 const docs=['Alpha','Beta'].map((name,i)=>({id:String(i),name:name+'.pdf',pages:[{number:1}],kind:'pdf',size:100}));
 const calls=[];globalThis.studioApi=async(path,body)=>{calls.push({path,body});return {tables:[{page:1,table:1,cells:[['Found']]}]};};
 const run=async(_message,action)=>action();const container=document.createElement('div');document.body.append(container);const root=createRoot(container);
 const render=doc=>root.render(React.createElement(Tools,{doc,docs,onImport:async()=>[],onSave(){},run}));
 try{
  await act(async()=>render(docs[0]));
  let radios=[...container.querySelectorAll('input[type=radio]')];assert.equal(radios.length,2);
  await act(async()=>radios[1].click());assert.deepEqual(radios.map(r=>r.checked),[false,true]);
  const preview=()=>[...container.querySelectorAll('button')].find(b=>b.textContent==='Preview tables');
  await act(async()=>preview().click());assert.equal(calls.at(-1).body.id,'1');assert.match(container.textContent,/1 detected tables/);
  const strategy=container.querySelector('select');await act(async()=>{strategy.value='text';strategy.dispatchEvent(new window.Event('change',{bubbles:true}));});assert.equal(container.querySelector('.table-preview'),null);
  await act(async()=>preview().click());assert.equal(calls.at(-1).body.strategy,'text');
  const output=container.querySelectorAll('select')[1];await act(async()=>{output.value='csv';output.dispatchEvent(new window.Event('change',{bubbles:true}));});assert.equal(container.querySelector('.table-preview'),null);
  await act(async()=>render(docs[1]));assert.equal(container.querySelector('input[type=radio]:checked').value,'1','Sidebar changes must not silently replace the chosen tool source');
  assert.doesNotMatch(container.textContent,/OCR \/ searchable PDF|Read aloud|Payment PDF rename/);
  assert.equal(container.querySelectorAll('.tool-tile').length,3);
  assert.equal(container.querySelector('.document-option'),null);
  assert.deepEqual([...container.querySelectorAll('.tool-document-choice span')].map(n=>n.textContent),['Alpha.pdf','Beta.pdf']);
  await act(async()=>[...container.querySelectorAll('.tool-tile')].find(b=>b.textContent.startsWith('PDF to Markdown')).click());
  radios=[...container.querySelectorAll('input[type=radio]')];assert.deepEqual(radios.map(r=>r.checked),[false,true]);
  await act(async()=>radios[0].click());assert.deepEqual(radios.map(r=>r.checked),[true,false]);
  globalThis.studioApi=async(path,body)=>{calls.push({path,body});return {text:'Synthetic Markdown',artifact:{id:'md',name:'test.md',url:'/test',size:10}};};
  await act(async()=>[...container.querySelectorAll('button')].find(b=>b.textContent==='Convert & preview').click());
  assert.equal(calls.at(-1).path,'/tools/markdown');assert.equal(calls.at(-1).body.id,'0');
 }finally{await act(async()=>root.unmount());container.remove();}
});

test('imports reject oversized batches before upload and open accepted files in Read',async()=>{
 globalThis.localStorage=window.localStorage;globalThis.ResizeObserver=class{observe(){}disconnect(){}};
 const originalContext=window.HTMLCanvasElement.prototype.getContext;
 window.HTMLCanvasElement.prototype.getContext=()=>({drawImage(){}});
 globalThis.devicePixelRatio=1;globalThis.readerLoads=0;globalThis.readerDestroys=0;
 globalThis.readerPdf={numPages:1,getPage:async()=>({rotate:0,getViewport:({scale})=>({width:600*scale,height:800*scale,scale}),render:()=>({promise:Promise.resolve(),cancel(){}}),getTextContent:async()=>({items:[]})})};
 const doc=(id)=>({id,name:id+'.pdf',pages:[{number:1,width:600,height:800,rotation:0}],size:100,kind:'pdf'});
 const initial=Array.from({length:99},(_,i)=>doc('existing-'+i));let uploads=0;
 globalThis.studioApi=async path=>path==='/config'?{token:'test',version:'0.1.006',profiles:[],documents:initial,maxOpenDocuments:100}:path.startsWith('/import-jobs/')?{phase:'complete',index:1,total:1,completed:1,done:true,documents:[doc('new')],errors:[]}:{};
 globalThis.studioUpload=async()=>{uploads++;return {id:'job'};};
 const container=document.createElement('div');document.body.append(container);const root=createRoot(container);
 const drop=files=>{const event=new window.Event('drop',{bubbles:true,cancelable:true});Object.defineProperty(event,'dataTransfer',{value:{files,types:['Files']}});container.querySelector('.studio').dispatchEvent(event);};
 try{
  await act(async()=>root.render(React.createElement(App)));
  assert.equal(container.querySelectorAll('.source-select').length,99);assert.equal(container.querySelectorAll('.header-actions .primary').length,1);
  assert.equal(container.querySelector('.source-drop button'),null);assert.equal(container.querySelector('[aria-label="Add more files"]'),null);assert.deepEqual([...container.querySelectorAll('nav button')].map(b=>b.textContent),['Read','Organize','Edit / Fill','Tools']);
  await act(async()=>drop([new File(['pdf'],'a.pdf'),new File(['pdf'],'b.pdf')]));assert.equal(uploads,0);assert.match(container.querySelector('[role=alert]').textContent,/No files in this batch were uploaded/);
  await act(async()=>[...container.querySelectorAll('nav button')].find(b=>b.textContent==='Organize').click());
  await act(async()=>drop([new File(['pdf'],'a.pdf')]));assert.equal(uploads,1);assert.equal(container.querySelector('nav [aria-current=page]').textContent,'Read');assert.equal(container.querySelectorAll('.source-select').length,100);
  await act(async()=>drop([new File(['pdf'],'extra.pdf')]));assert.equal(uploads,1);
  assert.equal(importProblem(0,100,100,false),'');assert.match(importProblem(1,100,100,false),/100/);assert.match(importProblem(1,1,100,true),/already running/);
 }finally{await act(async()=>root.unmount());container.remove();window.HTMLCanvasElement.prototype.getContext=originalContext;}
});


test('spoken paragraph styling follows the group without rerendering the PDF bitmap or text layer',async()=>{
 const originalContext=window.HTMLCanvasElement.prototype.getContext;window.HTMLCanvasElement.prototype.getContext=()=>({drawImage(){}});
 globalThis.devicePixelRatio=1;globalThis.requestAnimationFrame=window.requestAnimationFrame.bind(window);globalThis.cancelAnimationFrame=window.cancelAnimationFrame.bind(window);
 let renders=0,textLoads=0;
 const page={rotate:0,getViewport:({scale})=>({width:400*scale,height:600*scale,scale}),render:()=>{renders++;return {promise:Promise.resolve(),cancel(){}};},getTextContent:async()=>{textLoads++;return {items:[{str:'One paragraph'},{str:'Still the first'},{str:'Next paragraph'}]};}};
 const pdf={getPage:async()=>page};const container=document.createElement('div');document.body.append(container);const root=createRoot(container);
 const render=highlight=>root.render(React.createElement('div',{className:'reader-pages'},React.createElement(PdfPage,{pdf,number:1,width:400,highlight})));
 try{
  await act(async()=>render(null));const spans=[...container.querySelectorAll('.textLayer span')];assert.equal(spans.length,3);
  await act(async()=>render({page:1,index:0,text:'First',items:[0,1]}));assert.deepEqual(spans.map(s=>s.classList.contains('spoken-paragraph')),[true,true,false]);
  await act(async()=>render({page:1,index:1,text:'Next',items:[2]}));assert.deepEqual(spans.map(s=>s.classList.contains('spoken-paragraph')),[false,false,true]);
  await act(async()=>render(null));assert.equal(container.querySelector('.spoken-paragraph'),null);assert.equal(renders,1);assert.equal(textLoads,1);assert.equal(container.querySelector('.textLayer span'),spans[0]);
 }finally{await act(async()=>root.unmount());container.remove();window.HTMLCanvasElement.prototype.getContext=originalContext;}
});

test('Read Aloud offers local voices only, highlights paragraphs and cancels on closing controls',async()=>{
 const originalContext=window.HTMLCanvasElement.prototype.getContext;window.HTMLCanvasElement.prototype.getContext=()=>({drawImage(){}});
 globalThis.localStorage=window.localStorage;globalThis.ResizeObserver=class{observe(){}disconnect(){}};globalThis.devicePixelRatio=1;
 globalThis.readerLoads=0;globalThis.readerDestroys=0;let cancels=0;const spoken=[];
 window.speechSynthesis={getVoices:()=>[{voiceURI:'remote',name:'Remote',localService:false,lang:'en'},{voiceURI:'local',name:'Local device',localService:true,lang:'en'}],speak:u=>spoken.push(u),cancel:()=>cancels++,resume(){},pause(){},addEventListener(){},removeEventListener(){}};
 globalThis.SpeechSynthesisUtterance=class{constructor(text){this.text=text;}};
 const items=[{str:'First paragraph.',transform:[12,0,0,12,40,700],height:12,width:90,hasEOL:true},{str:'Second paragraph.',transform:[12,0,0,12,40,650],height:12,width:90,hasEOL:true}];
 globalThis.readerPdf={numPages:1,getPage:async()=>({rotate:0,getViewport:({scale})=>({width:600*scale,height:800*scale,scale}),render:()=>({promise:Promise.resolve(),cancel(){}}),getTextContent:async()=>({items})})};
 const doc={id:'speech-integration',name:'Speech.pdf',size:100,pages:[{number:1,width:600,height:800,rotation:0}]};
 const container=document.createElement('div');document.body.append(container);const root=createRoot(container);
 try{
  await act(async()=>root.render(React.createElement(Reader,{doc})));
  const toggle=async()=>{await act(async()=>container.querySelector('[aria-label="More reading actions"]').click());await act(async()=>[...container.querySelectorAll('[role=menuitem]')].find(b=>/Read Aloud/.test(b.textContent)).click());};await toggle();
  const select=container.querySelector('[aria-label="Local voice"]');assert.equal(select.options.length,1);assert.equal(select.value,'local');
  await act(async()=>[...container.querySelectorAll('.read-aloud button')].find(b=>b.textContent==='Read').click());assert.equal(spoken.length,1);
  await act(async()=>spoken[0].onstart());assert.match(container.querySelector('.spoken-paragraph').textContent,/First paragraph/);
  await act(async()=>{spoken[0].onend();});await act(async()=>spoken[1].onstart());assert.match(container.querySelector('.spoken-paragraph').textContent,/Second paragraph/);
  const count=cancels;await toggle();assert.ok(cancels>count);assert.equal(container.querySelector('.spoken-paragraph'),null);
 }finally{await act(async()=>root.unmount());container.remove();window.HTMLCanvasElement.prototype.getContext=originalContext;delete window.speechSynthesis;delete globalThis.SpeechSynthesisUtterance;}
});


test('password retries preserve duplicate-name files and do not misclassify Office conversion errors',()=>{
 const files=[{name:'same.pdf',index:0},{name:'slides.pptx'},{name:'same.pdf',index:2}];
 const errors=[{index:0,name:'same.pdf',error:'PDF needs a password'},{index:1,name:'slides.pptx',error:'Check its format or password protection'},{index:2,name:'same.pdf',error:'PDF needs a password'}];
 const result=partitionImportErrors(files,errors);assert.deepEqual(result.passwordFiles,[files[0],files[2]]);assert.deepEqual(result.errors,[errors[1]]);
});


test('plain document-list radios are excluded from full-width text-field rules in both themes',async()=>{
 const style=document.createElement('style');style.textContent=await readFile('web/src/styles.css','utf8');document.head.append(style);
 const container=document.createElement('div');document.body.append(container);const root=createRoot(container);
 const docs=[{id:'one',name:'A readable synthetic filename.pdf',pages:[{number:1}],kind:'pdf',size:100}];
 try{
  await act(async()=>root.render(React.createElement(Tools,{doc:docs[0],docs,onImport:async()=>[],onSave(){},run:async(_m,action)=>action()})));
  const radio=container.querySelector('input[type=radio]');
  assert.equal(radio.closest('label').textContent,docs[0].name);
  for(const theme of ['light','dark']){
   document.documentElement.classList.toggle('dark',theme==='dark');
   // Match every full-width rule: jsdom's cascade omits specificity in some cases,
   // so checking computed width alone failed to catch the original browser defect.
   const inspect=rules=>{for(const rule of rules){if(rule.style?.width==='100%'&&radio.matches(rule.selectorText))assert.fail('Radio matched a full-width field rule: '+rule.selectorText);if(rule.cssRules)inspect(rule.cssRules);}};
   inspect(style.sheet.cssRules);
   const computed=window.getComputedStyle(radio);assert.equal(computed.width,'16px');assert.equal(computed.height,'16px');
   const label=window.getComputedStyle(radio.closest('label'));assert.equal(label.display,'flex');assert.equal(label.minHeight,'28px');
  }
 }finally{await act(async()=>root.unmount());container.remove();style.remove();document.documentElement.classList.remove('dark');}
});


test('compact editor toolbar exposes core actions and the active occasional tool',async()=>{
 const container=document.createElement('div');document.body.append(container);const root=createRoot(container);let text=0,image=0;
 function Harness(){const [tool,setTool]=React.useState('select');return React.createElement(EditorToolbar,{tool,onTool:setTool,onText:()=>text++,onImage:()=>image++});}
 try{
  await act(async()=>root.render(React.createElement(Harness)));
  const buttons=[...container.querySelectorAll('button')];
  assert.deepEqual(buttons.map(b=>b.textContent),['Select','Text','Image / signature','Box / cover','']);
  await act(async()=>buttons.find(b=>b.textContent==='Box / cover').click());assert.equal(container.querySelectorAll('button[aria-pressed=true]').length,1);
  assert.equal(container.querySelector('button[aria-pressed=true]').textContent,'Box / cover');
  await act(async()=>{buttons.find(b=>b.textContent==='Text').click();buttons.find(b=>b.textContent==='Image / signature').click();});assert.equal(text,1);assert.equal(image,1);
  await act(async()=>root.render(React.createElement(EditorToolbar,{tool:'redact',onTool(){},onText(){},onImage(){}})));assert.equal(container.querySelector('button[aria-pressed=true]').textContent,'Redact content');
  await act(async()=>root.render(React.createElement(EditorToolbar,{tool:'cover',onTool(){},onText(){},onImage(){}})));assert.equal(container.querySelector('button[aria-pressed=true]').textContent,'Box / cover','Legacy cover objects still map to the single box tool');
 }finally{await act(async()=>root.unmount());container.remove();}
});

test('Edit / Fill retains page ranges, mixed redaction/cover exports and common undo/redo',async()=>{
 globalThis.localStorage=window.localStorage;globalThis.ResizeObserver=class{observe(){}disconnect(){}};globalThis.devicePixelRatio=1;
 const originalContext=window.HTMLCanvasElement.prototype.getContext;window.HTMLCanvasElement.prototype.getContext=()=>({drawImage(){}});
 const originalShow=window.HTMLDialogElement.prototype.showModal,originalClose=window.HTMLDialogElement.prototype.close;
 window.HTMLDialogElement.prototype.showModal=function(){this.setAttribute('open','');};window.HTMLDialogElement.prototype.close=function(){this.removeAttribute('open');};
 const doc={id:'unified-editor',name:'Synthetic.pdf',kind:'pdf',size:100,pages:[1,2,3].map(number=>({number,width:600,height:800,rotation:0}))};
 globalThis.readerPdf={numPages:3,getPage:async()=>({rotate:0,getViewport:({scale})=>({width:600*scale,height:800*scale,scale}),render:()=>({promise:Promise.resolve(),cancel(){}}),getTextContent:async()=>({items:[]})})};
 const requests=[];globalThis.studioApi=async(path,body)=>{requests.push({path,body});return path==='/config'?{token:'test',version:'0.1.008',profiles:[],documents:[doc],maxOpenDocuments:100}:{id:'edited',name:'edited.pdf',size:100,url:'/edited.pdf'};};
 const container=document.createElement('div');document.body.append(container);const root=createRoot(container);
 try{
  await act(async()=>root.render(React.createElement(App)));
  assert.deepEqual([...container.querySelectorAll('nav button')].map(b=>b.textContent),['Read','Organize','Edit / Fill','Tools']);
  await act(async()=>[...container.querySelectorAll('nav button')].find(b=>b.textContent==='Edit / Fill').click());
  assert.ok(container.querySelector('.canvas-toolbar'));
  await act(async()=>editorProps.onTool('redact'));
  assert.equal(editorProps.tool,'redact');assert.equal(editorProps.defaults.color,'#000000');assert.equal(editorProps.defaults.opacity,1);
  assert.match(container.querySelector('.inspector').textContent,/New redaction settings|permanently removed/);assert.doesNotMatch(container.querySelector('.inspector').textContent,/Pencil thickness/);
  const scope=[...container.querySelectorAll('.inspector .field')].find(l=>l.firstElementChild.textContent==='Scope').querySelector('select');
  await act(async()=>{scope.value='range';scope.dispatchEvent(new window.Event('change',{bubbles:true}));});assert.equal(editorProps.defaults.scope,'range');
  const field=[...container.querySelectorAll('.inspector .field')].find(l=>l.firstElementChild.textContent==='Page range').querySelector('input');
  await act(async()=>{Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype,'value').set.call(field,'2-3');field.dispatchEvent(new window.Event('input',{bubbles:true}));});assert.equal(editorProps.defaults.range,'2-3');
  const cover={...newObject('rect',1),name:'Visual cover'},redact={...newObject('redact',1),...editorProps.defaults,id:'permanent',name:'Permanent removal'};
  await act(async()=>{editorProps.onChange([cover,redact],[]);editorProps.onSelect(redact);});
  assert.match(container.querySelector('.inspector').textContent,/True redaction/);assert.equal(editorProps.objects.length,2);
  await act(async()=>container.querySelector('[aria-label="Undo edit"]').click());assert.equal(editorProps.objects.length,0);
  await act(async()=>container.querySelector('[aria-label="Redo edit"]').click());assert.equal(editorProps.objects.length,2);
  await act(async()=>[...container.querySelectorAll('.editing-toolbar button')].find(b=>b.textContent==='Save a copy').click());
  const exported=requests.find(r=>r.path==='/export/edit');assert.equal(exported.body.id,doc.id);assert.deepEqual(exported.body.objects.map(o=>o.type),['rect','redact']);assert.equal(exported.body.objects[1].scope,'range');assert.equal(exported.body.objects[1].range,'2-3');
  assert.equal(container.querySelector('dialog[open]'),null);assert.match(container.querySelector('.toast-info').textContent,/Save canceled/);
 }finally{await act(async()=>root.unmount());container.remove();window.HTMLCanvasElement.prototype.getContext=originalContext;window.HTMLDialogElement.prototype.showModal=originalShow;window.HTMLDialogElement.prototype.close=originalClose;delete globalThis.editorProps;}
});


async function notificationAppFixture(documents,handle,preferences,launchPending=false,reuseWindow=false,newWindow=false){
 globalThis.localStorage=window.localStorage;localStorage.clear();globalThis.ResizeObserver=class{observe(){}disconnect(){}};globalThis.devicePixelRatio=1;
 window.getSelection().removeAllRanges();globalThis.readerLoads=0;globalThis.readerDestroys=0;
 const context=window.HTMLCanvasElement.prototype.getContext,show=window.HTMLDialogElement.prototype.showModal,close=window.HTMLDialogElement.prototype.close;
 window.HTMLCanvasElement.prototype.getContext=()=>({drawImage(){}});
 window.HTMLDialogElement.prototype.showModal=function(){this.setAttribute('open','');};window.HTMLDialogElement.prototype.close=function(){this.removeAttribute('open');};
 globalThis.readerPdf={numPages:3,getPage:async()=>({rotate:0,getViewport:({scale})=>({width:600*scale,height:800*scale,scale}),render:()=>({promise:Promise.resolve(),cancel(){}}),getTextContent:async()=>({items:[]})})};
 globalThis.studioApi=(path,body,method)=>path==='/config'?Promise.resolve({token:'test',version:'0.1.013',profiles:[],documents,maxOpenDocuments:100,preferences,launchPending,reuseWindow,newWindow}):handle(path,body,method);
 const container=document.createElement('div');document.body.append(container);const root=createRoot(container);
 await act(async()=>root.render(React.createElement(App)));
 return {container,root,button:text=>[...container.querySelectorAll('button')].find(button=>button.textContent===text),
  drop(files){const event=new window.Event('drop',{bubbles:true,cancelable:true});Object.defineProperty(event,'dataTransfer',{value:{files,types:['Files']}});container.querySelector('.studio').dispatchEvent(event);},
  async dispose(){await act(async()=>root.unmount());container.remove();window.HTMLCanvasElement.prototype.getContext=context;window.HTMLDialogElement.prototype.showModal=show;window.HTMLDialogElement.prototype.close=close;delete globalThis.studioNativeSave;}
 };
}
async function closeFile(f,name){
 const tab=[...f.container.querySelectorAll('[role=tab]')].find(item=>item.getAttribute('aria-label')===name);
 assert.ok(tab,'missing tab '+name);
 await act(async()=>tab.dispatchEvent(new window.MouseEvent('contextmenu',{bubbles:true,cancelable:true})));
 await act(async()=>f.button('Close file').click());
}
async function closeAllItem(f){
 await act(async()=>f.container.querySelector('[aria-label="Files"]').click());
 return f.button('Close all files');
}
async function closeAllFiles(f){
 const item=await closeAllItem(f);
 await act(async()=>item.click());
}
async function closeAllDisabled(f){
 const item=await closeAllItem(f),disabled=item.disabled;
 await act(async()=>item.dispatchEvent(new window.KeyboardEvent('keydown',{key:'Escape',bubbles:true,cancelable:true})));
 return disabled;
}
const notificationDoc=id=>({id,name:id+'.pdf',pages:[1,2,3].map(number=>({number,width:600,height:800,rotation:0})),size:100,kind:'pdf'});

test('Reader controls stay collapsed across PDF tabs while page, zoom and search remain usable',async()=>{
 const f=await notificationAppFixture([notificationDoc('first'),notificationDoc('second')],async()=>({}));
 const check=()=>f.container.querySelector('.file-strip input[aria-controls="pdf-reading-actions"]');
 const actions=()=>f.container.querySelector('#pdf-reading-actions');
 const choose=name=>act(async()=>f.container.querySelector('[role="tab"][aria-label="'+name+'"]').click());
 try{
  await choose('first.pdf');
  assert.ok(check(),'reader checkbox available for a PDF');assert.equal(check().checked,true);
  await act(async()=>f.container.querySelector('[aria-label="Next page"]').click());
  const zoom=f.container.querySelector('[aria-label="Zoom"]');
  await act(async()=>{zoom.value='150%';zoom.dispatchEvent(new window.Event('change',{bubbles:true}));});
  const canvas=f.container.querySelector('canvas');
  await act(async()=>check().click());
  assert.equal(actions().hidden,true);assert.ok(f.container.querySelector('canvas')===canvas,'the active page stayed mounted');
  await act(async()=>f.container.querySelector('.reader-pages').dispatchEvent(new window.KeyboardEvent('keydown',{key:'f',ctrlKey:true,bubbles:true,cancelable:true})));
  assert.equal(f.container.querySelector('.reader-search').hidden,false);
  await choose('second.pdf');assert.equal(actions().hidden,true);
  await choose('first.pdf');await act(async()=>check().click());
  assert.equal(actions().hidden,false);assert.equal(f.container.querySelector('[aria-label="Page number"]').value,'2');assert.equal(f.container.querySelector('[aria-label="Zoom"]').value,'150%');
  await act(async()=>f.button('Organize').click());assert.ok(!check());
 }finally{await f.dispose();}
});

test('quit reminder is remembered only when quitting and is loaded on the next launch',async()=>{
 const preferences={confirmQuit:true,confirmCloseDocument:true,confirmRefreshPdf:true},requests=[];
 const handle=async(path,body)=>{requests.push({path,body});if(path==='/preferences'){Object.assign(preferences,body);return {...preferences};}return {};};
 const f=await notificationAppFixture([notificationDoc('remember-quit')],handle,preferences);
 try{
  await act(async()=>window.dispatchEvent(new window.Event('pdfstudio:close-request')));
  let check=f.container.querySelector('dialog input[type=checkbox]');assert.equal(check.checked,false);
  await act(async()=>check.click());await act(async()=>f.button('Keep working').click());
  assert.equal(requests.length,0);assert.equal(preferences.confirmQuit,true);
  await act(async()=>window.dispatchEvent(new window.Event('pdfstudio:close-request')));
  check=f.container.querySelector('dialog input[type=checkbox]');assert.equal(check.checked,false);
  await act(async()=>check.click());await act(async()=>f.button('Quit PDF Studio').click());
  assert.deepEqual(requests.map(request=>request.path),['/preferences','/quit']);assert.equal(preferences.confirmQuit,false);
  assert.equal(preferences.confirmCloseDocument,true);assert.ok(f.container.querySelector('.stopped-overlay'));
 }finally{await f.dispose();}
 const next=await notificationAppFixture([notificationDoc('next-launch')],handle,preferences);
 try{
  const warning=new window.Event('beforeunload',{cancelable:true});window.dispatchEvent(warning);assert.equal(warning.defaultPrevented,false);
  await act(async()=>window.dispatchEvent(new window.Event('pdfstudio:close-request')));
  assert.equal(next.container.querySelector('dialog[open]'),null);assert.ok(next.container.querySelector('.stopped-overlay'));
  assert.equal(requests.filter(request=>request.path==='/quit').length,2);
 }finally{await next.dispose();}
});

test('Settings restores reminders separately and restores the browser close warning',async()=>{
 const preferences={confirmQuit:false,confirmCloseDocument:false,confirmRefreshPdf:false};
 const f=await notificationAppFixture([notificationDoc('settings')],async(path,body)=>{if(path==='/preferences'){Object.assign(preferences,body);return {...preferences};}return {};},preferences);
 try{
  await act(async()=>f.container.querySelector('[aria-label="Settings"]').click());
  assert.equal(f.container.textContent.includes('Keep PDF Studio ready in the tray'),false);
  const checks=[...f.container.querySelectorAll('.confirmation-settings input')];assert.deepEqual(checks.map(check=>check.checked),[false,false,false]);
  await act(async()=>checks[0].click());assert.deepEqual(preferences,{confirmQuit:true,confirmCloseDocument:false,confirmRefreshPdf:false});
  await act(async()=>f.button('Restore all reminders').click());assert.ok(Object.values(preferences).every(Boolean));
  await act(async()=>f.button('Done').click());
  const warning=new window.Event('beforeunload',{cancelable:true});window.dispatchEvent(warning);assert.equal(warning.defaultPrevented,true);
  await act(async()=>window.dispatchEvent(new window.Event('pdfstudio:close-request')));assert.ok(f.container.querySelector('dialog[open]'));
 }finally{await f.dispose();}
});

test('desktop Settings saves quick reopening separately and reflects changes made in another window',async()=>{
 const preferences={confirmQuit:false,confirmCloseDocument:true,confirmRefreshPdf:true,keepReadyInTray:true};
 const handle=async(path,body)=>{
  if(path==='/preferences'){if(body)Object.assign(preferences,body);return {...preferences};}
  return {};
 };
 window.pdfStudioTrayAvailable=true;
 const f=await notificationAppFixture([],handle,preferences);
 try{
  await act(async()=>f.container.querySelector('[aria-label="Settings"]').click());
  const toggle=[...f.container.querySelectorAll('label')].find(label=>label.textContent.includes('Keep PDF Studio ready in the tray'))?.querySelector('input');
  assert.ok(toggle,'desktop Settings includes the quick-reopen checkbox');
  assert.equal(toggle.checked,true);
  await act(async()=>toggle.click());
  assert.equal(preferences.keepReadyInTray,false);
  assert.equal(preferences.confirmQuit,false);
  await act(async()=>f.button('Restore all reminders').click());
  assert.equal(preferences.confirmQuit,true);
  assert.equal(preferences.keepReadyInTray,false);
  preferences.keepReadyInTray=true;
  await act(async()=>window.dispatchEvent(new window.Event('focus')));
  assert.equal(toggle.checked,true);
 }finally{delete window.pdfStudioTrayAvailable;await f.dispose();}
});

test('discarding document edits has a separate opt-in remembered choice',async()=>{
 const first=notificationDoc('first-dirty'),second=notificationDoc('second-dirty'),preferences={confirmQuit:true,confirmCloseDocument:true,confirmRefreshPdf:true},requests=[];
 const f=await notificationAppFixture([first,second],async(path,body,method)=>{requests.push({path,body,method});if(path==='/preferences'){Object.assign(preferences,body);return {...preferences};}return {};},preferences);
 try{
  await act(async()=>f.button('Edit / Fill').click());await act(async()=>editorProps.onChange([newObject('text',1)],[]));
  await closeFile(f,'first-dirty.pdf');
  assert.ok(f.container.querySelector('dialog[open]'));await act(async()=>f.container.querySelector('dialog input[type=checkbox]').click());
  await act(async()=>f.button('Discard edits & close').click());assert.equal(preferences.confirmCloseDocument,false);assert.equal(preferences.confirmQuit,true);
  await act(async()=>editorProps.onChange([newObject('text',1)],[]));
  await closeFile(f,'second-dirty.pdf');
  assert.equal(f.container.querySelector('dialog[open]'),null);assert.equal(requests.filter(request=>request.method==='DELETE').length,2);
 }finally{await f.dispose();}
});

test('PDF refresh can remember its reset decision without changing other reminders',async()=>{
 const doc={...notificationDoc('refresh-choice'),kind:'text',sourceKind:'text',revision:0},preferences={confirmQuit:true,confirmCloseDocument:true,confirmRefreshPdf:true};let revision=0;
 const f=await notificationAppFixture([doc],async(path,body)=>{
  if(path==='/preferences'){Object.assign(preferences,body);return {...preferences};}
  if(path.endsWith('/source'))return {text:'Original text',kind:'text',encoding:'utf-8',warnings:[],layout:{paper:'A4',orientation:'portrait',fontSize:11,wrap:true}};
  if(path.endsWith('/prepare'))return {id:'refresh-choice'};
  if(path==='/source-jobs/refresh-choice')return {done:true,error:''};
  if(path.endsWith('/commit'))return {...doc,revision:++revision};return {};
 },preferences);
 try{
  for(let round=0;round<2;round++){
   await act(async()=>f.button('Edit / Fill').click());await act(async()=>editorProps.onChange([newObject('text',1)],[]));
   await act(async()=>f.button('Read').click());await act(async()=>f.button('PDF layout').click());
   await act(async()=>f.container.querySelector('.source-layout button.primary').click());
   if(round===0){assert.ok(f.container.querySelector('dialog[open]'));await act(async()=>f.container.querySelector('dialog input[type=checkbox]').click());await act(async()=>f.button('Refresh preview').click());}
   assert.equal(f.container.querySelector('dialog[open]'),null);assert.equal(revision,round+1);
   // The settings panel stays open while its PDF is refreshed.
   await act(async()=>f.button('PDF layout').click());
  }
  assert.deepEqual(preferences,{confirmQuit:true,confirmCloseDocument:true,confirmRefreshPdf:false});
 }finally{await f.dispose();}
});

test('cancelling a batch keeps ready files and the current reader without a dialog',async()=>{
 const existing=notificationDoc('kept-reading'),ready=notificationDoc('ready-before-cancel');let cancelled=false,polls=0;
 globalThis.studioUpload=async()=>({id:'cancel-batch'});
 const f=await notificationAppFixture([existing],async path=>{
  if(path.endsWith('/cancel')){cancelled=true;return {};}
  if(path.startsWith('/import-jobs/'))return {phase:cancelled?'cancelled':'converting',done:cancelled,cancelled,current:'slow.docx',total:3,completed:1,ready:1,index:2,documents:polls++===0?[ready]:[],errors:[],files:[{index:0,phase:'ready'},{index:1,phase:cancelled?'cancelled':'converting'},{index:2,phase:cancelled?'cancelled':'queued'}]};return {};
 });
 try{
  const viewport=f.container.querySelector('.reader-pages');viewport.scrollTop=123;
  await act(async()=>f.drop([new File(['pdf'],'ready.pdf'),new File(['office'],'slow.docx'),new File(['pdf'],'queued.pdf')]));
  await act(async()=>new Promise(resolve=>setTimeout(resolve,280)));
  await act(async()=>f.button('Cancel remaining').click());assert.equal(cancelled,true);
  // Polling can finish cancellation before React settles the click on a busy machine.
  const cancelButton=f.container.querySelector('.toast-progress button');
  if(cancelButton)assert.equal(cancelButton.disabled,true);
  else assert.match(f.container.querySelector('.notification-stack').textContent,/Import cancelled/);
  await act(async()=>new Promise(resolve=>setTimeout(resolve,450)));
  assert.match(f.container.querySelector('.notification-stack').textContent,/Import cancelled/);assert.ok(f.container.querySelector('[role=tab][aria-selected=true]').textContent.includes(ready.name));assert.ok(document.activeElement===f.container.querySelector('[role=tab][aria-selected=true]'));
  assert.equal(f.container.querySelectorAll('.pending-source').length,0);assert.equal(f.container.querySelectorAll('.source-select').length,2);assert.equal(f.container.querySelector('dialog[open]'),null);
 }finally{await f.dispose();}
});

test('cancelling PDF preparation keeps the working text draft and avoids committing',async()=>{
 const doc={...notificationDoc('cancel-preview'),sourceKind:'text',kind:'text'};let cancelled=false,commits=0;
 const f=await notificationAppFixture([doc],async path=>{
  if(path.endsWith('/source'))return {text:'Original',kind:'text',encoding:'utf-8',warnings:[],layout:{paper:'A4',orientation:'portrait',fontSize:11,wrap:true}};
  if(path.endsWith('/prepare'))return {id:'cancel-preview'};
  if(path.endsWith('/cancel')){cancelled=true;return {};}
  if(path.endsWith('/commit')){commits++;return doc;}
  if(path==='/source-jobs/cancel-preview')return {done:cancelled,cancelled,error:''};return {};
 });
 try{
  await act(async()=>f.button('Edit text').click());const input=f.container.querySelector('.source-text-editor');
  await act(async()=>{Object.getOwnPropertyDescriptor(window.HTMLTextAreaElement.prototype,'value').set.call(input,'Keep my draft');input.dispatchEvent(new window.Event('input',{bubbles:true}));});
  await act(async()=>f.button('Update PDF preview').click());await act(async()=>new Promise(resolve=>setTimeout(resolve,280)));
  await act(async()=>f.button('Cancel preparation').click());await act(async()=>new Promise(resolve=>setTimeout(resolve,450)));
  assert.equal(commits,0);assert.ok(f.container.querySelector('.source-draft-notice'));assert.equal(f.container.querySelector('.source-text-editor').value,'Keep my draft');assert.match(f.container.querySelector('.notification-stack').textContent,/PDF preparation cancelled/);
 }finally{await f.dispose();}
});

test('background imports focus ready files early and defer password decisions',async()=>{
 const existing=notificationDoc('reading'),added=notificationDoc('added');let polls=0;
 const error={index:1,name:'locked.pdf',error:'This PDF needs a password. Enter its password and add it again.'};
 const f=await notificationAppFixture([existing],async path=>{
  if(path.startsWith('/import-jobs/'))return ++polls===1?
   {phase:'opening',current:'locked.pdf',index:2,total:2,completed:1,ready:1,done:false,documents:[added],errors:[],files:[{index:0,phase:'ready'},{index:1,phase:'opening'}]}:
   {phase:'complete',current:'locked.pdf',index:2,total:2,completed:2,ready:1,done:true,documents:[],errors:[error],files:[{index:0,phase:'ready'},{index:1,phase:'error'}]};
  return {};
 });
 globalThis.studioUpload=async()=>({id:'background'});
 try{
  await act(async()=>f.container.querySelector('[aria-label="Next page"]').click());
  const viewport=f.container.querySelector('.reader-pages'),canvas=f.container.querySelector('canvas'),search=f.container.querySelector('[data-reader-search]');
  viewport.scrollTop=120;viewport.scrollLeft=60;search.focus();
  await act(async()=>f.drop([new File(['pdf'],'added.pdf'),new File(['locked'],'locked.pdf')]));
  assert.ok(f.container.querySelector('[role=tab][aria-selected=true]').textContent.includes(added.name));
  assert.ok(document.activeElement===f.container.querySelector('[role=tab][aria-selected=true]'));
  assert.equal(f.container.querySelectorAll('.source-select').length,2);assert.equal(f.container.querySelectorAll('.pending-source').length,1);
  assert.equal(f.container.querySelector('.busy-overlay'),null);assert.equal(f.container.querySelector('dialog[open]'),null);
  await act(async()=>new Promise(resolve=>setTimeout(resolve,460)));
  assert.match(f.container.querySelector('.pending-source').textContent,/Password required/);assert.equal(f.container.querySelector('dialog[open]'),null);
  assert.ok(document.activeElement===f.container.querySelector('[role=tab][aria-selected=true]'));assert.match(f.container.querySelector('.toast-warning').textContent,/1 file ready · 1 need attention/);
  await act(async()=>f.button('View details').click());assert.match(f.container.querySelector('.toast-details').textContent,/locked.pdf/);
  await act(async()=>f.button('Enter password').click());assert.match(f.container.querySelector('dialog[open]').textContent,/locked.pdf/);
  await act(async()=>f.button('Cancel').click());assert.equal(f.container.querySelector('dialog[open]'),null);assert.ok(f.button('Enter password'));
 }finally{await f.dispose();}
});

test('choosing a workflow during the first import is preserved when the file becomes ready',async()=>{
 let polls=0;const doc=notificationDoc('first-ready');
 const f=await notificationAppFixture([],async()=>++polls===1?
  {phase:'converting',current:'first.docx',index:1,total:1,completed:0,ready:0,done:false,documents:[],errors:[],files:[{index:0,phase:'converting'}]}:
  {phase:'complete',current:'first.docx',index:1,total:1,completed:1,ready:1,done:true,documents:[doc],errors:[],files:[{index:0,phase:'ready'}]});
 globalThis.studioUpload=async()=>({id:'first-import'});
 try{
  await act(async()=>f.drop([new File(['pdf'],'first.pdf')]));
  await act(async()=>f.button('Tools').click());
  await act(async()=>new Promise(resolve=>setTimeout(resolve,460)));
  assert.equal(f.container.querySelector('nav [aria-current=page]').textContent,'Tools');
  assert.equal(f.container.querySelectorAll('.source-select').length,1);
  assert.equal(f.container.querySelector('dialog[open]'),null);
 }finally{await f.dispose();}
});

test('Save a copy goes straight to native Save As and keeps canceled or failed results available',async()=>{
 const saved=[];let outcome={cancelled:true};
 globalThis.studioNativeSave=async artifact=>{saved.push(artifact);if(outcome instanceof Error)throw outcome;return outcome;};
 const f=await notificationAppFixture([notificationDoc('save-source')],async()=>({id:'output',name:'edited.pdf',size:100,url:'/api/artifacts/output'}));
 try{
  await act(async()=>f.button('Edit / Fill').click());await act(async()=>f.button('Save a copy').click());
  assert.equal(saved.length,1);assert.equal(f.container.querySelector('dialog[open]'),null);assert.match(f.container.querySelector('.toast-info').textContent,/Save canceled/);
  assert.equal(f.container.querySelector('.toast-actions a').getAttribute('download'),'edited.pdf');
  outcome=new Error('The destination is not writable.');await act(async()=>f.button('Save As…').click());
  assert.equal(saved.length,2);assert.match(f.container.querySelector('.toast-error').textContent,/not writable/);assert.equal(f.container.querySelectorAll('.toast').length,1);
  outcome={cancelled:false,name:'chosen.pdf'};await act(async()=>f.button('Retry Save As…').click());
  assert.equal(saved.length,3);assert.match(f.container.querySelector('.toast-success').textContent,/chosen.pdf/);assert.ok(f.button('Save last result…'));
 }finally{await f.dispose();}
});

test('clean files close immediately while unsaved edits require a decision',async()=>{
 const f=await notificationAppFixture([notificationDoc('clean'),notificationDoc('edited')],async()=>({ok:true}));
 try{
  await closeFile(f,'clean.pdf');
  assert.equal(f.container.querySelector('dialog[open]'),null);assert.equal(f.container.querySelectorAll('.source-select').length,1);
  await act(async()=>f.button('Edit / Fill').click());
  await act(async()=>editorProps.onChange([newObject('text',1)],[]));
  await closeFile(f,'edited.pdf');
  assert.match(f.container.querySelector('dialog[open]').textContent,/Unsaved edits/);assert.equal(editorProps.objects.length,1);
  await act(async()=>f.button('Keep open').click());assert.equal(editorProps.objects.length,1);
 }finally{await f.dispose();}
});

test('toast timers pause for keyboard interaction and messages never take focus',async()=>{
 const container=document.createElement('div');document.body.append(container);const root=createRoot(container);
 const notice={id:'brief',tone:'success',title:'Files ready',duration:70};
 function Harness(){const [notices,setNotices]=React.useState([notice]);return React.createElement(React.Fragment,null,React.createElement('input',{'aria-label':'Continue typing'}),React.createElement(Notifications,{notices,onDismiss:id=>setNotices(items=>items.filter(item=>item.id!==id))}));}
 try{
  await act(async()=>root.render(React.createElement(Harness)));
  const input=container.querySelector('input');input.focus();assert.equal(document.activeElement,input);
  await act(async()=>container.querySelector('[aria-label="Dismiss Files ready"]').focus());
  await act(async()=>new Promise(resolve=>setTimeout(resolve,110)));assert.ok(container.querySelector('.toast-success'));
  await act(async()=>input.focus());await act(async()=>new Promise(resolve=>setTimeout(resolve,110)));
  assert.equal(container.querySelector('.toast'),null);assert.equal(document.activeElement,input);
 }finally{await act(async()=>root.unmount());container.remove();}
});

test('Left and Right turn pages from the document while file tabs, controls and dialogs keep their keys',async()=>{
 const f=await notificationAppFixture([notificationDoc('keyboard')],async()=>({}));
 const key=(target,name,options={})=>{const event=new window.KeyboardEvent('keydown',{key:name,bubbles:true,cancelable:true,...options});target.dispatchEvent(event);return event.defaultPrevented;};
 const page=()=>f.container.querySelector('.reader-controls input').value;
 try{
  const viewport=f.container.querySelector('.reader-pages');viewport.focus();
  await act(async()=>assert.equal(key(viewport,'ArrowRight'),true));assert.equal(page(),'2');
  await act(async()=>assert.equal(key(f.container.querySelector('.source-select'),'ArrowRight'),true));assert.equal(page(),'2');
  await act(async()=>key(viewport,'ArrowRight'));assert.equal(page(),'3');
  await act(async()=>assert.equal(key(viewport,'ArrowLeft'),true));assert.equal(page(),'2');
  for(const target of [f.container.querySelector('[data-reader-search]'),f.container.querySelector('[aria-label="Zoom"]')]){
   await act(async()=>assert.equal(key(target,'ArrowRight'),false));assert.equal(page(),'2');
  }
  await act(async()=>{assert.equal(key(viewport,'ArrowRight',{ctrlKey:true}),false);assert.equal(key(viewport,'ArrowRight',{shiftKey:true}),false);assert.equal(key(viewport,'ArrowDown'),false);});assert.equal(page(),'2');
  const editable=document.createElement('div'),child=document.createElement('span');editable.contentEditable='true';editable.setAttribute('contenteditable','true');editable.append(child);viewport.append(editable);
  await act(async()=>assert.equal(key(child,'ArrowRight'),false));assert.equal(page(),'2');editable.remove();
  await act(async()=>f.container.querySelector('[aria-label="Settings"]').click());
  await act(async()=>f.container.querySelector('[aria-label="Quit PDF Studio"]').click());
  await act(async()=>assert.equal(key(f.button('Keep working'),'ArrowRight'),false));assert.equal(page(),'2');
 }finally{await f.dispose();}
});

test('HTML opens in its original sandboxed reader and prepares PDF only after a user action',async()=>{
 const original={...notificationDoc('html-source'),kind:'html',sourceKind:'html',revision:0,pages:[],pdfReady:false};
 const prepared={...original,pages:notificationDoc('pages').pages,pdfReady:true,revision:1,url:'/prepared.pdf'};
 const calls=[];let committed=false;
 const f=await notificationAppFixture([original],async(path,body)=>{
  calls.push({path,body});
  if(path.endsWith('/source'))return {text:'<h1>Report</h1>',html:'<!doctype html><h1>Report</h1>',kind:'html',encoding:'utf-8',warnings:[],layout:{paper:'A4',orientation:'portrait',fontSize:11,wrap:true}};
  if(path.endsWith('/prepare'))return {id:'prepare-html'};
  if(path==='/source-jobs/prepare-html')return {done:true,error:''};
  if(path.endsWith('/commit')){committed=true;return prepared;}
  return {};
 });
 try{
  const iframe=f.container.querySelector('iframe');assert.ok(iframe);assert.equal(iframe.getAttribute('sandbox'),'');assert.match(iframe.srcdoc,/Report/);
  assert.equal(f.container.querySelector('.reader-pages'),null);assert.equal(calls.some(call=>call.path.endsWith('/prepare')),false);
  assert.equal(f.button('Edit / Fill').disabled,true);assert.equal(f.container.querySelector('dialog[open]'),null);
  await act(async()=>f.button('Prepare PDF').click());
  assert.equal(committed,true);assert.ok(f.container.querySelector('.reader-pages'));assert.equal(f.button('Edit / Fill').disabled,false);
  assert.equal(f.container.querySelector('.app-header').textContent.includes('Save as PDF'),false);assert.equal(f.container.querySelector('dialog[open]'),null);
  await act(async()=>f.button('Read original').click());assert.ok(f.container.querySelector('iframe'));
  await closeAllFiles(f);
  assert.equal(f.container.querySelector('dialog[open]'),null,'Preparing unchanged input is clean');
  assert.ok(calls.some(call=>call.path==='/documents/close-all'));
 }finally{await f.dispose();}
});

test('text drafts and layout changes persist across views and require a fresh PDF before saving',async()=>{
 const doc={...notificationDoc('draft-text'),kind:'text',sourceKind:'text',revision:0};let text='Original log text';const requests=[];
 globalThis.studioUpload=async()=>({id:'draft-import'});
 const f=await notificationAppFixture([],async(path,body)=>{
  requests.push({path,body});
  if(path.startsWith('/import-jobs/'))return {done:true,completed:1,total:1,documents:[doc],errors:[],files:[]};
  if(path.endsWith('/source'))return {text,html:'',kind:'text',encoding:'utf-8',warnings:[],layout:{paper:'A4',orientation:'portrait',fontSize:11,wrap:true}};
  if(path.endsWith('/prepare')){text=body.content;return {id:'text-job'};}
  if(path==='/source-jobs/text-job')return {done:true,error:''};
  if(path.endsWith('/commit'))return {...doc,revision:1};
  if(path==='/export/original')return {id:'saved-preview',name:'draft.pdf',url:'/preview.pdf',size:1};
  return {};
 });
 try{
  await act(async()=>f.drop([new File(['Original log text'],'draft-text.txt')]));
  assert.match(f.container.querySelector('.source-text').textContent,/Original log text/);
  await act(async()=>f.button('Edit text').click());
  const input=f.container.querySelector('[aria-label="Working text copy"]');
  await act(async()=>{Object.getOwnPropertyDescriptor(window.HTMLTextAreaElement.prototype,'value').set.call(input,'Edited working copy');input.dispatchEvent(new window.Event('input',{bubbles:true}));});
  assert.ok(f.container.querySelector('.source-draft-notice'));await act(async()=>f.container.querySelector('.source-select').dispatchEvent(new window.MouseEvent('contextmenu',{bubbles:true,cancelable:true})));assert.equal([...f.container.querySelectorAll('[role=menu] button')].find(b=>b.textContent==='Save as PDF…').disabled,true);await act(async()=>window.dispatchEvent(new window.Event('resize')));assert.equal(f.button('Edit / Fill').disabled,true);
  await act(async()=>[...f.container.querySelectorAll('.toast button')].find(button=>button.textContent==='Save as PDF…').click());
  assert.equal(requests.some(request=>request.path==='/export/original'),false,'A retained toast action also checks the current draft');
  await act(async()=>f.button('Tools').click());await act(async()=>f.button('Read').click());
  assert.equal(f.container.querySelector('[aria-label="Working text copy"]').value,'Edited working copy','The selected editable view is restored');
  await act(async()=>f.button('Read text').click());
  assert.match(f.container.querySelector('.source-text').textContent,/Edited working copy/);
  await closeFile(f,'draft-text.pdf');assert.match(f.container.querySelector('dialog[open]').textContent,/Unsaved edits/);
  await act(async()=>f.button('Keep open').click());
  await act(async()=>f.button('PDF layout').click());
  const orientation=[...f.container.querySelectorAll('.source-layout .field')].find(label=>label.textContent.startsWith('Orientation')).querySelector('select');
  await act(async()=>{orientation.value='landscape';orientation.dispatchEvent(new window.Event('change',{bubbles:true}));});
  await act(async()=>f.container.querySelector('.source-layout button.primary').click());
  const request=requests.find(call=>call.path.endsWith('/prepare'));assert.equal(request.body.content,'Edited working copy');assert.equal(request.body.options.orientation,'landscape');
  assert.equal(f.container.querySelector('.source-draft-notice'),null);await act(async()=>f.container.querySelector('[aria-label="More reading actions"]').click());assert.equal([...f.container.querySelectorAll('[role=menu] button')].find(b=>b.textContent==='Save as PDF…').disabled,false);assert.ok(f.container.querySelector('.reader-pages'));
  await act(async()=>[...f.container.querySelectorAll('[role=menu] button')].find(b=>b.textContent.startsWith('Save as PDF')).click());
  const checkUnsaved=async()=>{await closeAllFiles(f);assert.match(f.container.querySelector('dialog[open]')?.textContent||'',/draft-text.pdf/);await act(async()=>f.button('Keep files open').click());};
  await checkUnsaved();
  globalThis.studioNativeSave=async()=>{throw Error('destination unavailable');};
  await act(async()=>f.button('Save last result…').click());
  await checkUnsaved();
  globalThis.studioNativeSave=async()=>({cancelled:false,name:'saved.pdf'});
  await act(async()=>f.button('Save last result…').click());
  await closeAllFiles(f);
  assert.equal(f.container.querySelector('dialog[open]'),null);
  assert.ok(requests.some(request=>request.path==='/documents/close-all'));
 }finally{await f.dispose();}
});

test('uncertain text gets an optional per-file action and remembered encoding without a modal',async()=>{
 let uploaded=0;const options=[];const good={...notificationDoc('image'),kind:'image'};
 const legacy={...notificationDoc('legacy'),sourceKind:'text',kind:'text'};
 globalThis.studioUpload=async(files,password,progress,extra)=>{options.push({files,extra});return {id:'text-'+(++uploaded)};};
 const f=await notificationAppFixture([notificationDoc('continue-reading')],async path=>{
  if(path.startsWith('/import-jobs/text-1'))return {phase:'complete',done:true,ready:1,total:2,completed:2,index:2,current:'legacy.blob',documents:[good],errors:[{index:1,name:'legacy.blob',code:'open-as-text',error:'This may be text in another encoding.'}],files:[{index:0,phase:'ready'},{index:1,phase:'error'}]};
  if(path.startsWith('/import-jobs/'))return {phase:'complete',done:true,ready:1,total:1,completed:1,index:1,current:'legacy.blob',documents:[legacy],errors:[],files:[{index:0,phase:'ready'}]};
  if(path==='/documents/legacy/source')return {text:'legacy',html:'',encoding:'cp874',kind:'text',layout:{},warnings:[]};
  return {};
 });
 try{
  const files=[new File(['image'],'image.png'),new File(['legacy'],'legacy.blob')];await act(async()=>f.drop(files));
  assert.deepEqual(options[0].files,files);assert.equal(f.container.querySelector('dialog[open]'),null);assert.ok(f.button('Open as text'));
  const encoding=f.container.querySelector('[aria-label="Text encoding for legacy.blob"]');
  await act(async()=>{encoding.value='cp874';encoding.dispatchEvent(new window.Event('change',{bubbles:true}));});
  await act(async()=>f.container.querySelector('.text-fallback-options input[type=checkbox]').click());
  await act(async()=>f.button('Open as text').click());
  assert.equal(options[1].extra.forceText,true);assert.equal(options[1].extra.encoding,'cp874');assert.equal(JSON.parse(localStorage.getItem('pdfstudio.textDefaults'))['.blob'],'cp874');
  assert.equal(f.container.querySelector('dialog[open]'),null);assert.match(f.container.querySelector('[role=tab][aria-selected=true]').textContent,/legacy/);
  assert.ok([...f.container.querySelectorAll('.toast')].some(toast=>toast.textContent.includes('Opened as text')));
  await act(async()=>f.drop([new File(['more'],'another.blob')]));assert.equal(options[2].extra.textDefaults['.blob'],'cp874');
 }finally{await f.dispose();}
});

test('conversion tools keep HTML optional and export chosen PDFs separately',async()=>{
 const html={...notificationDoc('original-html'),sourceKind:'html',pages:[]},pdf=notificationDoc('ready');const saves=[],prepares=[],calls=[];
 const container=document.createElement('div');document.body.append(container);const root=createRoot(container);
 globalThis.studioApi=async(path,body)=>{calls.push({path,body});return {id:'separate',name:'converted.zip',size:100,url:'/converted.zip'};};
 try{
  await act(async()=>root.render(React.createElement(Tools,{doc:html,docs:[html,pdf],onImport:async()=>[],onSave:artifact=>saves.push(artifact),onPrepare:doc=>prepares.push(doc.id),run:async(_message,operation)=>operation()})));
  assert.equal(container.querySelectorAll('input[type=radio]').length,1);
  await act(async()=>[...container.querySelectorAll('.tool-tile')].find(button=>button.textContent.includes('Convert to PDF')).click());
  const boxes=[...container.querySelectorAll('.converted-files input[type=checkbox]')];assert.equal(boxes[0].disabled,true);assert.equal(boxes[1].disabled,false);assert.equal(prepares.length,0);
  await act(async()=>boxes[1].click());
  await act(async()=>[...container.querySelectorAll('button')].find(button=>button.textContent==='Save selected PDFs separately (ZIP)').click());
  assert.deepEqual(calls.at(-1),{path:'/export/separate',body:{ids:[pdf.id]}});assert.equal(saves[0].name,'converted.zip');
  await act(async()=>[...container.querySelectorAll('button')].find(button=>button.textContent==='Prepare PDF').click());assert.deepEqual(prepares,[html.id]);
 }finally{await act(async()=>root.unmount());container.remove();}
});

test('brand logos use small prepared assets with explicit dimensions and retina choices',async()=>{
 const container=document.createElement('div');document.body.append(container);const root=createRoot(container);
 try{
  for(const size of [24,40,72]){
   await act(async()=>root.render(React.createElement(BrandLogo,{size})));
   const img=container.querySelector('img');assert.equal(img.getAttribute('src'),`/branding/pdfstudio-${size}.png`);assert.equal(img.getAttribute('srcset'),`/branding/pdfstudio-${size*2}.png 2x`);
   assert.equal(img.width,size);assert.equal(img.height,size);assert.equal(img.alt,'');assert.equal(img.getAttribute('aria-hidden'),'true');
   assert.doesNotMatch(img.src,/master|docs|1254/);
  }
 }finally{await act(async()=>root.unmount());container.remove();}
});

test('feedback opens beside the document without remounting or changing its page',async()=>{
 const f=await notificationAppFixture([notificationDoc('feedback-reader')],async()=>({}));
 try{
  const reader=f.container.querySelector('.reader'),loads=globalThis.readerLoads;
  const next=f.container.querySelector('[aria-label="Next page"]');
  if(next)await act(async()=>next.click());
  const page=f.container.querySelector('.reader-controls input').value;
  const button=f.container.querySelector('[aria-label="Settings"]');
  await act(async()=>button.click());
  await act(async()=>f.button('Share feedback').click());
  const panel=f.container.querySelector('#pdfstudio-feedback');
  assert.equal(panel.hidden,false);
  assert.match(panel.textContent,/Connect your Microsoft Form/);
  assert.equal(panel.querySelector('iframe'),null);
  assert.equal(panel.querySelector('.forms-preview-submit').disabled,true);
  assert.equal(f.container.querySelector('.reader'),reader);assert.equal(globalThis.readerLoads,loads);
  const close=panel.querySelector('[aria-label="Close feedback"]');
  await act(async()=>close.dispatchEvent(new window.KeyboardEvent('keydown',{key:'ArrowRight',bubbles:true,cancelable:true})));
  assert.equal(f.container.querySelector('.reader-controls input').value,page);
  await act(async()=>close.click());
  assert.equal(panel.hidden,true);assert.equal(document.activeElement,button);
  assert.equal(f.container.querySelector('.reader'),reader);
  assert.equal(f.container.querySelector('.reader-controls input').value,page);
 }finally{await f.dispose();}
});

test('embedded feedback loads on first opening and keeps its iframe when hidden',async()=>{
 const container=document.createElement('div');document.body.append(container);const root=createRoot(container);
 let closed=0;const props={config:{url:'https://forms.office.com/Pages/ResponsePage.aspx?id=synthetic&embed=true'},onClose:()=>closed++,onConfigure(){}};
 try{
  await act(async()=>root.render(React.createElement(FeedbackPanel,{...props,open:false})));
  assert.equal(container.querySelector('iframe'),null);
  await act(async()=>root.render(React.createElement(FeedbackPanel,{...props,open:true})));
  const frame=container.querySelector('iframe');assert.ok(frame);
  assert.equal(frame.title,'PDF Studio feedback — Microsoft Forms');
  assert.ok(!frame.getAttribute('sandbox').includes('allow-top-navigation'));
  await act(async()=>root.render(React.createElement(FeedbackPanel,{...props,open:false})));
  assert.equal(container.querySelector('iframe'),frame);assert.equal(container.querySelector('aside').hidden,true);
  await act(async()=>root.render(React.createElement(FeedbackPanel,{...props,open:true})));
  assert.equal(container.querySelector('iframe'),frame);
  await act(async()=>container.querySelector('[aria-label="Close feedback"]').dispatchEvent(new window.KeyboardEvent('keydown',{key:'Escape',bubbles:true,cancelable:true})));
  assert.equal(closed,1);
 }finally{await act(async()=>root.unmount());container.remove();}
});

test('feedback stays off the landing page and is discoverable through Settings',async()=>{
 const f=await notificationAppFixture([],async()=>({}));
 try{
  assert.equal(f.container.querySelector('.app-header [aria-label="Feedback"]'),null);
  assert.equal(f.container.querySelector('#pdfstudio-feedback').hidden,true);
  const settings=f.container.querySelector('[aria-label="Settings"]');
  await act(async()=>settings.click());
  const share=[...f.container.querySelectorAll('button')].find(button=>button.textContent==='Share feedback');
  assert.ok(share);await act(async()=>share.click());
  assert.equal(f.container.querySelector('#pdfstudio-feedback').hidden,false);
  assert.equal(f.container.querySelector('dialog[open]'),null);
  await act(async()=>f.container.querySelector('[aria-label="Close feedback"]').click());
  assert.equal(document.activeElement,settings);
 }finally{await f.dispose();}
});


test('Windows launch shows the interface before import and preserves chosen workspace',async()=>{
 let finish;
 const pending=new Promise(resolve=>{finish=resolve;});
 const f=await notificationAppFixture([],path=>path==='/launch'?pending:Promise.resolve({}),undefined,true);
 try{
  assert.match(f.container.textContent,/Opening files/);
  assert.ok(f.container.querySelector('.app-version'));
  await act(async()=>f.button('Tools').click());
  assert.equal(f.container.querySelector('main').getAttribute('aria-label'),'Tools workspace');
  await act(async()=>finish({documents:[notificationDoc('launch-file')],errors:[]}));
  assert.equal(f.container.querySelectorAll('.source-select').length,1);
  assert.equal(f.container.querySelector('main').getAttribute('aria-label'),'Tools workspace');
  assert.doesNotMatch(f.container.textContent,/Opening files/);
 }finally{await f.dispose();}
});


test('Explorer handoff adds to the existing workspace and selects the incoming PDF',async()=>{
 let pending=true;
 const f=await notificationAppFixture([notificationDoc('existing')],async path=>{
  if(path==='/open-files')return {pending};
  if(path==='/open-files/take'){pending=false;return {documents:[notificationDoc('incoming')],errors:[]};}
  return {};
 },undefined,false,true);
 try{
  await act(async()=>f.button('Edit / Fill').click());
  await act(async()=>window.dispatchEvent(new window.Event('pdfstudio:open-files')));
  assert.equal(f.container.querySelectorAll('.source-select').length,2);
  assert.equal(f.container.querySelector('main').getAttribute('aria-label'),'Read workspace');
  assert.match(f.container.textContent,/Opened incoming.pdf/);
  assert.match(f.container.textContent,/existing.pdf/);
 }finally{await f.dispose();}
});


test('File tabs preserve vertical navigation and wrap with horizontal arrows',async()=>{
 const f=await notificationAppFixture([notificationDoc('one'),notificationDoc('two'),notificationDoc('three')],async()=>({}));
 try{
  const buttons=[...f.container.querySelectorAll('.source-select')];
  buttons.forEach(button=>button.scrollIntoView=()=>{});
  buttons[0].focus();
  const key=async value=>act(async()=>document.activeElement.dispatchEvent(new window.KeyboardEvent('keydown',{key:value,bubbles:true,cancelable:true})));
  await key('ArrowDown');assert.equal(document.activeElement,buttons[1]);assert.equal(buttons[1].getAttribute('aria-selected'),'true');
  await key('ArrowDown');await key('ArrowDown');assert.equal(document.activeElement,buttons[2]);await key('ArrowRight');assert.equal(document.activeElement,buttons[0]);await key('End');
  await key('ArrowUp');assert.equal(document.activeElement,buttons[1]);
  const search=f.container.querySelector('[data-reader-search]');search.focus();await key('ArrowDown');
  assert.equal(buttons[1].getAttribute('aria-selected'),'true');
 }finally{await f.dispose();}
});

test('File right-click opens the chosen PDF in another window and keeps this copy',async()=>{
 const requests=[];
 const f=await notificationAppFixture([notificationDoc('first'),notificationDoc('second')],async(path,body)=>{requests.push({path,body});return {opened:true};},undefined,false,false,true);
 try{
  const second=f.container.querySelector('[data-document-id="second"]');
  await act(async()=>second.dispatchEvent(new window.MouseEvent('contextmenu',{bubbles:true,cancelable:true})));
  const item=[...f.container.querySelectorAll('[role=menuitem]')].find(item=>item.textContent.includes('Open in new window'));
  assert.ok(item&&!item.disabled);await act(async()=>item.click());
  assert.equal(requests[0].path,'/windows/new');assert.equal(requests[0].body.id,'second');assert.equal(requests[0].body.drag,false);
  assert.equal(f.container.querySelectorAll('.source-select').length,2);
 }finally{await f.dispose();}
});

test('Dragging outside opens once; release inside, Escape and pointer cancellation do not',async()=>{
 const requests=[];
 const f=await notificationAppFixture([notificationDoc('drag')],async(path,body)=>{requests.push({path,body});return {opened:true};},undefined,false,false,true);
 try{
  const button=f.container.querySelector('.source-select');let captured=false;
  button.setPointerCapture=()=>{captured=true;};button.hasPointerCapture=()=>captured;button.releasePointerCapture=()=>{captured=false;};
  const pointer=async(type,x,y)=>act(async()=>{const event=new window.MouseEvent(type,{bubbles:true,cancelable:true,button:0,clientX:x,clientY:y});Object.defineProperties(event,{pointerId:{value:1},pointerType:{value:'mouse'}});button.dispatchEvent(event);});
  await pointer('pointerdown',30,30);await pointer('pointermove',60,60);await pointer('pointerup',60,60);assert.equal(requests.length,0);
  await pointer('pointerdown',30,30);await pointer('pointermove',-20,30);
  await act(async()=>window.dispatchEvent(new window.KeyboardEvent('keydown',{key:'Escape',bubbles:true,cancelable:true})));
  await pointer('pointerup',-20,30);assert.equal(requests.length,0);
  await pointer('pointerdown',30,30);await pointer('pointermove',-20,30);await pointer('pointercancel',-20,30);await pointer('pointerup',-20,30);assert.equal(requests.length,0);
  await pointer('pointerdown',30,30);await pointer('pointermove',-20,30);await pointer('pointerup',-20,30);
  assert.equal(requests.length,1);assert.equal(requests[0].body.drag,true);assert.equal(captured,false);
 }finally{await f.dispose();}
});


test('header stays compact and search, theme and exit remain reachable',async()=>{
 const f=await notificationAppFixture([notificationDoc('compact-header')],async()=>({}));
 try{
  const header=f.container.querySelector('.app-header');
  assert.equal(header.querySelector('[aria-label="Quit PDF Studio"]'),null);
  assert.equal(header.querySelector('[aria-label="Feedback"]'),null);
  assert.equal(header.querySelector('[aria-label="Use dark appearance"]'),null);
  const search=f.container.querySelector('[data-reader-search]');
  assert.equal(search.parentElement.hidden,true);
  await act(async()=>f.container.querySelector('[aria-label="More reading actions"]').click());
  await act(async()=>f.button('Find in PDF (Ctrl+F)').click());
  assert.equal(search.parentElement.hidden,false);
  await act(async()=>f.container.querySelector('[aria-label="Close search"]').click());
  assert.equal(search.parentElement.hidden,true);
  await act(async()=>f.container.querySelector('[aria-label="Settings"]').click());
  const toggle=f.container.querySelector('[aria-label="Use dark appearance"]')||f.container.querySelector('[aria-label="Use light appearance"]');
  const before=toggle.getAttribute('aria-label');
  await act(async()=>toggle.click());assert.notEqual(toggle.getAttribute('aria-label'),before);
  assert.ok(f.button('Share feedback'));assert.ok(f.button('Exit PDF Studio'));
 }finally{await f.dispose();}
});

test('pasted text retains source across documents, preview, canceled save and quit',async()=>{
 const requests=[];
 let saved=false;
 const f=await notificationAppFixture([notificationDoc('existing')],async(path,body)=>{
  requests.push({path,body});if(path==='/text-drafts/markdown')return {html:'<strong>Field guide</strong>'};return {saved};
 },{confirmQuit:false});
 try {
  assert.ok(f.button('Paste text'));
  await act(async()=>f.button('Paste text').click());
  const input=f.container.querySelector('textarea[aria-label="Pasted text source"]');
  assert.equal(document.activeElement,input);
  await act(async()=>{
   Object.getOwnPropertyDescriptor(window.HTMLTextAreaElement.prototype,'value').set.call(input,'**Field guide**');
   input.dispatchEvent(new window.Event('input',{bubbles:true}));
  });
  await act(async()=>f.button('Preview').click());
  assert.equal(f.container.querySelector('.paste-reader .markdown-section strong').textContent,'Field guide');
  await act(async()=>f.container.querySelector('[data-document-id="existing"]').click());
  await act(async()=>[...f.container.querySelectorAll('.source-select')].find(b=>b.textContent.startsWith('Pasted text')).click());
  await act(async()=>f.button('Source').click());
  assert.equal(f.container.querySelector('textarea').value,'**Field guide**');
  await act(async()=>window.dispatchEvent(new window.Event('pdfstudio:close-request')));
  assert.ok([...f.container.querySelectorAll('dialog button')].find(b=>b.textContent==='Save as…'));
  await act(async()=>[...f.container.querySelectorAll('dialog button')].find(b=>b.textContent==='Save as…').click());
  assert.equal(requests.some(r=>r.path==='/quit'),false);
  assert.ok(f.button('Keep working'));
  await act(async()=>f.button('Keep working').click());
  assert.equal(f.container.querySelector('textarea').value,'**Field guide**');
  saved=true;
  await closeFile(f,'Pasted text');
  await act(async()=>[...f.container.querySelectorAll('dialog button')].find(b=>b.textContent==='Save as…').click());
  assert.deepEqual(requests.at(-1),{path:'/text-drafts/save',body:{name:'Pasted text.md',text:'**Field guide**'}});
  assert.equal(f.container.querySelectorAll('.source-select').length,1);
 }finally{await f.dispose();}
});

test('pasting into an empty draft opens preview; subsequent source edits keep normal paste',async()=>{
 const f=await notificationAppFixture([],async()=>({html:'<p>Draft</p>'}));
 globalThis.Element=window.Element;
 function paste(target,text){
  const event=new window.Event('paste',{bubbles:true,cancelable:true});
  Object.defineProperty(event,'clipboardData',{value:{files:[],items:[],getData:type=>type==='text/plain'?text:''}});
  target.dispatchEvent(event);return event;
 }
 try{
  await act(async()=>f.button('Paste text').click());
  await act(async()=>assert.equal(paste(f.container.querySelector('textarea'),'A,Qty\nLabel,3').defaultPrevented,true));
  const select=f.container.querySelector('.paste-reader select');
  await act(async()=>{select.value='csv';select.dispatchEvent(new window.Event('change',{bubbles:true}));});
  assert.deepEqual([...f.container.querySelectorAll('.paste-reader td')].map(td=>td.textContent),['Label','3']);
  await act(async()=>f.button('Source').click());
  assert.equal(f.container.querySelector('textarea').value,'A,Qty\nLabel,3');
  await act(async()=>assert.equal(paste(f.container.querySelector('textarea'),'another cell').defaultPrevented,false));
  assert.equal(f.container.querySelectorAll('.source-select').length,1);
  await act(async()=>paste(f.container.querySelector('.app-header'),'Second'));
  assert.equal(f.container.querySelectorAll('.source-select').length,2);
  assert.ok(f.container.querySelector('.paste-reader .markdown-section'));
 }finally{await f.dispose();}
});

test('imported JSON opens formatted, shows exact source and preserves its original PDF controls',async()=>{
 const doc={...notificationDoc('record'),name:'record.JSON',sourceKind:'text',kind:'text'};
 const source='{"qty":3,"item":"label"}';
 const f=await notificationAppFixture([doc],async()=>({text:source,html:'',kind:'text',encoding:'utf-8',warnings:[],layout:{paper:'A4',orientation:'portrait',fontSize:11,wrap:true}}));
 try{
  assert.match(f.container.querySelector('.text-preview pre').textContent,/\n  "qty": 3/);
  await act(async()=>f.button('Source').click());assert.equal(f.container.querySelector('.source-text').textContent,source);
  await act(async()=>f.button('PDF preview').click());assert.ok(f.container.querySelector('.reader-pages'));
  await act(async()=>f.button('Preview').click());assert.ok(f.container.querySelector('.text-token-word'));
 }finally{await f.dispose();}
});

test('Markdown working previews retain their document identity and source text',async()=>{
 const doc={...notificationDoc('manual'),name:'manual.md',sourceKind:'markdown',kind:'markdown'};
 const original='## Manual\n![Label](label.png)';
 const calls=[];
 const f=await notificationAppFixture([doc],async(path,body)=>{
  calls.push({path,body});if(path.endsWith('/source'))return {text:original,html:'<h2>Manual</h2>',kind:'markdown',encoding:'utf-8',warnings:[],layout:{paper:'A4',orientation:'portrait',fontSize:11,wrap:true}};
  return {html:'<h2>Guide</h2>'};
 });
 try{
  assert.match(f.container.querySelector('.markdown-section h2').textContent,/Manual/);
  await act(async()=>f.button('Source').click());assert.equal(f.container.querySelector('.source-text').textContent,original);
  await act(async()=>f.button('Edit text').click());
  const input=f.container.querySelector('textarea');
  await act(async()=>{Object.getOwnPropertyDescriptor(window.HTMLTextAreaElement.prototype,'value').set.call(input,original.replace('Manual','Guide'));input.dispatchEvent(new window.Event('input',{bubbles:true}));});
  await act(async()=>f.button('Preview').click());
  assert.deepEqual(calls.at(-1),{path:'/text-drafts/markdown',body:{text:original.replace('Manual','Guide'),documentId:doc.id}});
  assert.match(f.container.querySelector('.markdown-section h2').textContent,/Guide/);
 }finally{await f.dispose();}
});

test('text tabs create independent drafts from plus and Ctrl+N and preserve the selected source',async()=>{
 const doc={...notificationDoc('notes'),name:'notes.txt',kind:'text',sourceKind:'text',pages:[]};
 const f=await notificationAppFixture([doc],async(path)=>path.endsWith('/source')?{text:'Saved note',kind:'text',encoding:'utf-8',warnings:[],layout:{paper:'A4',orientation:'portrait',fontSize:11,wrap:true}}:{});
 const tabs=()=>[...f.container.querySelectorAll('[role=tab]')];
 try{
  const add=f.container.querySelector('[aria-label="New text draft"]');assert.ok(add);
  await act(async()=>add.click());
  let editor=f.container.querySelector('textarea[aria-label="Pasted text source"]');
  await act(async()=>{Object.getOwnPropertyDescriptor(window.HTMLTextAreaElement.prototype,'value').set.call(editor,'first draft');editor.dispatchEvent(new window.Event('input',{bubbles:true}));});
  editor.setSelectionRange(2,6);editor.dispatchEvent(new window.Event('select',{bubbles:true}));
  const shortcut=new window.KeyboardEvent('keydown',{key:'n',ctrlKey:true,bubbles:true,cancelable:true});await act(async()=>editor.dispatchEvent(shortcut));
  assert.ok(shortcut.defaultPrevented);assert.equal(tabs().length,3);
  assert.equal(f.container.querySelector('textarea').value,'');
  await act(async()=>tabs().find(tab=>tab.textContent==='Pasted text').click());
  editor=f.container.querySelector('textarea');assert.equal(editor.value,'first draft');
  assert.equal(editor.selectionStart,2);assert.equal(editor.selectionEnd,6);
  const sourceTab=tabs().find(tab=>tab.textContent==='notes.txt');await act(async()=>sourceTab.click());
  assert.equal(sourceTab.getAttribute('aria-selected'),'true');
 }finally{await f.dispose();}
});

test('ordinary and actionable toasts expire with severity-specific delays and leave retry accessible',async()=>{
 const container=document.createElement('div');document.body.append(container);const root=createRoot(container);
 const original=window.setTimeout,timers=[],retried=[];
 window.setTimeout=(callback,ms,...args)=>{if(ms===6000||ms===12000){timers.push({callback,ms});return original(()=>{},100000);}return original(callback,ms,...args);};
 const rows=[{id:'ok',tone:'info',title:'Ready'},{id:'retry',tone:'error',title:'Save failed',action:{label:'Retry save',onClick:()=>retried.push(true)}}];
 function Harness(){const [items,setItems]=React.useState(rows);return React.createElement(Notifications,{notices:items,onDismiss:id=>setItems(all=>all.filter(item=>item.id!==id))});}
 try{
  await act(async()=>root.render(React.createElement(Harness)));
  assert.deepEqual(timers.map(t=>t.ms).sort((a,b)=>a-b),[6000,12000]);
  await act(async()=>timers.forEach(t=>t.callback()));
  assert.equal(container.querySelector('.toast'),null);
  await act(async()=>container.querySelector('button[aria-label="Recent notification actions"]').click());
  await act(async()=>[...container.querySelectorAll('button')].find(b=>b.textContent==='Retry save').click());
  assert.deepEqual(retried,[true]);
 }finally{window.setTimeout=original;await act(async()=>root.unmount());container.remove();}
});

test('large imported reader pages by Unicode offset, restores view, and avoids fetching full text when reading',async()=>{
 const doc={...notificationDoc('large-json'),name:'large.json',kind:'text',sourceKind:'text',pages:[]};
 const size=64*1024*1024,calls=[];
 const handle=async(path,body)=>{
   calls.push(path);
   const u=new URL(path,'http://localhost'),offset=Number(u.searchParams.get('offset')||0),limit=Number(u.searchParams.get('limit')||65536);
   if(!u.pathname.endsWith('/source'))return {};
   const text=offset===0?'{"start":123,"value":"'+ 'a'.repeat(limit-22):offset+limit>=size?'a'.repeat(limit-12)+'","tail":9}':'a'.repeat(limit);
   return {text,paged:true,totalChars:size,offset,nextOffset:offset+limit,html:'',encoding:'utf-8',kind:'text',warnings:[],layout:{paper:'A4',orientation:'portrait',fontSize:11,wrap:true},jsonContext:{inString:offset>0,escaped:false,depth:offset>0?1:0,previous:'"'}};
 };
 const f=await notificationAppFixture([doc],handle);
 try{
   assert.match(f.container.querySelector('.text-preview pre').textContent,/start/);
   await act(async()=>f.container.querySelector('[aria-label="Last section"]').click());
   assert.match(f.container.querySelector('.text-preview pre').textContent,/tail/);
   await act(async()=>f.button('Source').click());
   assert.match(f.container.querySelector('.source-text').textContent,/start/);
   await act(async()=>f.button('Preview').click());
   assert.match(f.container.querySelector('.text-preview pre').textContent,/tail/);
   assert.ok(calls.some(path=>path.includes('offset='+ (size-16384))));
   assert.ok(!calls.some(path=>path.includes('full=1')));
 }finally{await f.dispose();}
});

test('mixed attachment batch puts last success first and focuses it across existing files and drafts',async()=>{
 const first=notificationDoc('first-upload'),last=notificationDoc('last-upload');
 const prior=notificationDoc('previous');
 const fileRows=()=>[...f.container.querySelectorAll('.source-select')];
 const f=await notificationAppFixture([prior],async(path)=>{
  if(path.startsWith('/import-jobs/'))return {done:true,total:3,completed:3,documents:[first,last],files:[{index:0,phase:'ready',documentId:first.id},{index:1,phase:'error'},{index:2,phase:'ready',documentId:last.id}],errors:[{index:1,name:'invalid.bin',error:'Unsupported file'}]};
  return {};
 });
 globalThis.studioUpload=async()=>({id:'newest'});
 try{
  await act(async()=>f.button('Paste text').click());
  await act(async()=>f.drop([new File(['a'],'first-upload.pdf'),new File(['b'],'invalid.bin'),new File(['c'],'last-upload.pdf')]));
  assert.deepEqual(fileRows().map(row=>row.getAttribute('aria-label')),[last.name,first.name,'Pasted text',prior.name]);
  assert.ok(document.activeElement===fileRows()[0]);assert.equal(fileRows()[0].getAttribute('aria-selected'),'true');
  await act(async()=>fileRows()[0].dispatchEvent(new window.KeyboardEvent('keydown',{key:'ArrowDown',bubbles:true,cancelable:true})));
  assert.ok(document.activeElement===fileRows()[1]);assert.equal(fileRows()[1].getAttribute('aria-selected'),'true');
 }finally{await f.dispose();}
});
test('Close all files immediately closes a clean window, including an idempotent retry response',async()=>{
 const doc=notificationDoc('clean');
 const calls=[];
 const f=await notificationAppFixture([doc],async(path,body)=>{
   calls.push({path,body});return {closed:[]};
 });
 try{
   await closeAllFiles(f);
   assert.deepEqual(calls.filter(call=>call.path.includes('close-all')),[{path:'/documents/close-all',body:{ids:['clean']}}]);
   assert.equal(f.container.querySelector('dialog[open]'),null);
   assert.equal(f.container.querySelectorAll('.source-select').length,0);
   assert.equal(await closeAllDisabled(f),true);
 }finally{await f.dispose();}
});
test('Close all files names dirty PDFs and pasted drafts once; cancellation and server errors retain them',async()=>{
 const doc={...notificationDoc('composed'),readCommentsDirty:true};
 const calls=[];let fail=true;
 const f=await notificationAppFixture([doc],async(path,body)=>{
   if(path==='/documents/close-all'){calls.push(body);if(fail)throw Error('Import in progress');return {closed:[doc.id]};}
   return {};
 },{confirmCloseDocument:false});
 try{
   await act(async()=>f.button('Paste text').click());
   const field=f.container.querySelector('textarea[aria-label="Pasted text source"]');
   await act(async()=>{Object.getOwnPropertyDescriptor(window.HTMLTextAreaElement.prototype,'value').set.call(field,'keep these words');field.dispatchEvent(new window.Event('input',{bubbles:true}));});
   await closeAllFiles(f);
   assert.match(f.container.querySelector('dialog[open]').textContent,/composed.pdf/);
   assert.match(f.container.querySelector('dialog[open]').textContent,/Pasted text/);
   await act(async()=>f.button('Keep files open').click());
   assert.equal(calls.length,0);assert.equal(field.value,'keep these words');
   await closeAllFiles(f);await act(async()=>f.button('Discard changes and close all').click());
   assert.equal(f.container.querySelectorAll('.source-select').length,2);
   assert.match(f.container.textContent,/Import in progress/);
   fail=false;
   await closeAllFiles(f);await act(async()=>f.button('Discard changes and close all').click());
   assert.equal(f.container.querySelectorAll('.source-select').length,0);
   assert.equal(f.container.querySelector('.toast-error'),null);
 }finally{await f.dispose();}
});

function attachmentBridge(){
 const previous=window.chrome,previousDrop=window.pdfStudioHtmlDrop,listeners=new Set();
 let docs=[],activeId=null,requestId='';
 const send=data=>{for(const listener of listeners)listener({data});};
 const publish=()=>send({type:'html-workspace-state',documents:docs,activeId});
 window.pdfStudioHtmlDrop=true;
 window.chrome={webview:{
  addEventListener:(type,l)=>listeners.add(l),removeEventListener:(type,l)=>listeners.delete(l),
  postMessage:raw=>{const m=JSON.parse(raw);if(m.type==='html-workspace-hide')activeId=null;else if(m.type==='html-workspace-select')activeId=m.id;else if(m.type!=='html-workspace-sync')return;publish();},
  postMessageWithAdditionalObjects:(message,files)=>{requestId=message.split(':').at(-1);},
 }};
 return {
  show(items,selected){docs=items;activeId=selected;publish();},
  finish(ids){send({type:'html-workspace-drop-result',requestId,ids});},
  dispose(){window.chrome=previous;window.pdfStudioHtmlDrop=previousDrop;},
 };
}
test('native mixed chooser retains supplied order, repeats after cancel and releases Close all',async()=>{
 const bridge=attachmentBridge(),html=[{id:'h1',name:'first.html'},{id:'h2',name:'last.html'}],pdf=notificationDoc('middle');
 let calls=0;
 globalThis.studioUpload=async()=>({id:'native-batch'});
 const f=await notificationAppFixture([notificationDoc('old')],async path=>{
  if(path==='/choose-files'){
   if(++calls===1)return {native:true,files:[],order:[]};
   bridge.show(html,'h2');
   return {native:true,files:[{key:'middle',name:pdf.name}],order:[{html:'h1'},{file:0},{html:'h2'}]};
  }
  if(path.startsWith('/import-jobs/'))return {done:true,completed:1,total:1,documents:[pdf],files:[{index:0,phase:'ready',documentId:pdf.id}],errors:[]};
  return {};
 });
 try{
  await act(async()=>f.button('Add files').click());
  assert.equal(await closeAllDisabled(f),false);
  await act(async()=>f.button('Add files').click());
  assert.equal(calls,2);
  const rows=[...f.container.querySelectorAll('.source-select')];assert.deepEqual(rows.map(row=>row.dataset.documentId),['h2',pdf.id,'h1','old']);
  assert.ok(document.activeElement===rows[0]);assert.ok(f.container.querySelector('.html-workspace-pane'));assert.equal(rows[0].getAttribute('aria-selected'),'true');assert.equal(await closeAllDisabled(f),false);
 }finally{await f.dispose();bridge.dispose();}
});
test('late native drop receipt keeps manual choice while inserting the HTML at its original batch position',async()=>{
 const bridge=attachmentBridge(),pdf=notificationDoc('sheet'),html={id:'lesson',name:'lesson.html'};
 globalThis.studioUpload=async()=>({id:'mixed-drop'});
 const f=await notificationAppFixture([notificationDoc('old')],async path=>path.startsWith('/import-jobs/')?{done:true,total:1,completed:1,documents:[pdf],files:[{index:0,phase:'ready',documentId:pdf.id}],errors:[]}: {});
 try{
  await act(async()=>f.drop([new File(['pdf'],'sheet.pdf'),new File(['html'],'lesson.html')]));
  assert.equal(await closeAllDisabled(f),true);
  const old=f.container.querySelector('[data-document-id="old"]');
  await act(async()=>{old.focus();old.click();});
  await act(async()=>{bridge.show([html],html.id);bridge.finish([html.id]);});
  const rows=[...f.container.querySelectorAll('.source-select')];assert.deepEqual(rows.map(row=>row.dataset.documentId),[html.id,pdf.id,'old']);
  assert.equal(old.getAttribute('aria-selected'),'true');assert.ok(document.activeElement===old);
  assert.equal(await closeAllDisabled(f),false);
 }finally{await f.dispose();bridge.dispose();}
});
test('manual selection outranks later success in a slow multi-file import',async()=>{
 const old=notificationDoc('old'),one=notificationDoc('a'),two=notificationDoc('b');let polls=0;
 globalThis.studioUpload=async()=>({id:'slow'});
 const f=await notificationAppFixture([old],async path=>{if(!path.startsWith('/import-jobs/'))return {};
  const first=++polls===1;
  return {done:!first,total:2,completed:first?1:2,ready:first?1:2,documents:first?[one]:[two],errors:[],files:[{index:0,phase:'ready',documentId:one.id},{index:1,phase:first?'opening':'ready',documentId:two.id}]};
 });
 try{
  await act(async()=>f.drop([new File(['a'],'a.pdf'),new File(['b'],'b.pdf')]));
  const previous=f.container.querySelector('[data-document-id="old"]');
  await act(async()=>{previous.focus();previous.click();});
  await act(async()=>new Promise(resolve=>setTimeout(resolve,480)));
  assert.deepEqual([...f.container.querySelectorAll('.source-select')].map(n=>n.dataset.documentId),['b','a','old']);
  assert.equal(previous.getAttribute('aria-selected'),'true');assert.ok(document.activeElement===previous);
 }finally{await f.dispose();}
});
test('native and local Close all share one unsaved list, preserving draft and HTML if native commit fails',async()=>{
 const previous=window.chrome,handlers=new Set(),sent=[];
 const native={id:'html-1',name:'Brief.htm'};
 const send=data=>handlers.forEach(fn=>fn({data}));
 const bridge={addEventListener:(_,fn)=>handlers.add(fn),removeEventListener:(_,fn)=>handlers.delete(fn),postMessage:raw=>{
  const msg=JSON.parse(raw);sent.push(msg);
  if(msg.type==='html-workspace-sync')send({type:'html-workspace-state',documents:[native],activeId:null});
  if(msg.type==='html-workspace-close-all-inspect')send({type:'html-workspace-close-all-result',requestId:msg.requestId,dirty:[{id:native.id,key:'native-edit-1',name:'fragment.html'}],closed:[]});
  if(msg.type==='html-workspace-close-all-commit')send({type:'html-workspace-close-all-result',requestId:msg.requestId,error:'Native renderer changed.'});
 }};
 window.chrome={webview:bridge};
 const doc=notificationDoc('backend');
 const f=await notificationAppFixture([doc],async()=>({closed:[doc.id]}));
 try{
  await act(async()=>f.button('Paste text').click());
  const field=f.container.querySelector('textarea');
  await act(async()=>{Object.getOwnPropertyDescriptor(window.HTMLTextAreaElement.prototype,'value').set.call(field,'draft');field.dispatchEvent(new window.Event('input',{bubbles:true}));});
  await closeAllFiles(f);
  assert.match(f.container.querySelector('dialog[open]').textContent,/Brief.htm \(fragment.html\)/);
  await act(async()=>f.button('Keep files open').click());
  assert.equal(f.container.querySelectorAll('.source-select').length,3);
  await closeAllFiles(f);await act(async()=>f.button('Discard changes and close all').click());
  assert.equal(f.container.querySelectorAll('.source-select').length,2);
  assert.equal(f.container.querySelector('textarea').value,'draft');
  assert.deepEqual(sent.find(m=>m.type==='html-workspace-close-all-commit').approved,['native-edit-1']);
  assert.match(f.container.textContent,/Native renderer changed/);
 }finally{await f.dispose();window.chrome=previous;}
});
test('formatted captures keep the same editable structure from Read and the empty draft',async()=>{
 globalThis.Element=window.Element;
 const f=await notificationAppFixture([],async()=>({html:'<p>Example</p>'}));
 const plain='First\nSecond\nBenefit';
 const html='<ol><li><a href="https://example.org/file">First</a></li><li>Second</li></ol><ul><li><strong>Benefit</strong></li></ul>';
 try{
  for(const route of ['Read','Paste text']){
   if(route==='Paste text')await act(async()=>f.button(route).click());
   const target=f.container.querySelector(route==='Read'?'.app-header':'textarea');
   const event=new window.Event('paste',{bubbles:true,cancelable:true});
   Object.defineProperty(event,'clipboardData',{value:{files:[],items:[],getData:type=>type==='text/html'?html:plain}});
   await act(async()=>target.dispatchEvent(event));
   await act(async()=>f.button('Source').click());
   assert.equal(f.container.querySelector('textarea').value,'1. [First](https://example.org/file)\n2. Second\n\n- **Benefit**');
  }
 }finally{await f.dispose();}
});

test('one file strip controls the workspace across workflow modes',async()=>{
 const f=await notificationAppFixture([notificationDoc('panel')],async()=>({}));
 try{
  const strip=f.container.querySelector('[role=tablist][aria-label="Open files"]');
  assert.ok(strip,'all files share one tab list');
  assert.equal(f.container.querySelector('.main-nav input[type=checkbox]'),null);
  const reader=f.container.querySelector('.reader-pages');
  await act(async()=>f.container.querySelector('[aria-label="Enter focus view"]').click());
  assert.ok(strip.closest('[hidden]'));
  assert.equal(f.container.querySelector('.reader-pages'),reader);
  await act(async()=>f.container.querySelector('[aria-label="Exit focus view"]').click());
  assert.equal(strip.closest('[hidden]'),null);
  for(const mode of ['Read','Organize','Edit / Fill','Tools']){
   await act(async()=>f.button(mode).click());
   const tab=strip.querySelector('[role=tab][aria-selected=true]');
   assert.equal(tab.dataset.documentId,'panel');
   const panel=document.getElementById(tab.getAttribute('aria-controls'));
   assert.equal(panel.getAttribute('aria-labelledby'),tab.id);
   assert.equal(f.container.querySelectorAll('[role=tablist][aria-label="Open files"]').length,1);
  }
 }finally{await f.dispose();}
});

test('closing the final PDF returns to the remaining pasted draft',async()=>{
 const f=await notificationAppFixture([notificationDoc('only')],async()=>({}));
 try{
  await act(async()=>f.button('Paste text').click());
  await act(async()=>f.container.querySelector('[data-document-id="only"]').click());
  await closeFile(f,'only.pdf');
  assert.equal(f.container.querySelector('[role=tab][aria-selected=true]')?.getAttribute('aria-label'),'Pasted text');
  assert.ok(f.container.querySelector('textarea[aria-label="Pasted text source"]'));
 }finally{await f.dispose();}
});

test('the native HTML surface hides under Files and returns on dismissal',async()=>{
 const bridge=attachmentBridge(),layouts=[];
 const native=window.chrome.webview,send=native.postMessage;
 native.postMessage=raw=>{const message=JSON.parse(raw);if(message.type==='html-workspace-layout')layouts.push(message);send(raw);};
 const rect=window.HTMLElement.prototype.getBoundingClientRect;
 window.HTMLElement.prototype.getBoundingClientRect=function(){
  return this.matches('.html-workspace-pane')?{left:0,top:120,right:640,bottom:480}:rect.call(this);
 };
 const f=await notificationAppFixture([],async()=>({}));
 try{
  await act(async()=>bridge.show([{id:'form',name:'form.html'}],'form'));
  assert.equal(layouts.at(-1).width,640);
  await act(async()=>f.container.querySelector('[aria-label="Files"]').click());
  assert.equal(layouts.at(-1).width,0);
  await act(async()=>document.activeElement.dispatchEvent(new window.KeyboardEvent('keydown',{key:'Escape',bubbles:true,cancelable:true})));
  assert.equal(layouts.at(-1).width,640);
  assert.equal(f.container.querySelector('[role=tab][aria-selected=true]').dataset.documentId,'form');
 }finally{await f.dispose();window.HTMLElement.prototype.getBoundingClientRect=rect;bridge.dispose();}
});

test('new text draft waits for the connection on startup',async()=>{
 globalThis.localStorage=window.localStorage;
 let connect;
 globalThis.studioApi=path=>path==='/config'?new Promise(resolve=>{connect=resolve;}):Promise.resolve({});
 const container=document.createElement('div');document.body.append(container);
 const root=createRoot(container);
 try{
  await act(async()=>root.render(React.createElement(App)));
  const draftButton=container.querySelector('[aria-label="New text draft"]');
  assert.equal(draftButton.disabled,true);
  await act(async()=>draftButton.click());assert.equal(container.querySelector('[role=tab]'),null);
  await act(async()=>connect({version:'0.1.115',profiles:[],documents:[],maxOpenDocuments:100}));
  assert.equal(draftButton.disabled,false);
  await act(async()=>draftButton.click());assert.equal(container.querySelector('[role=tab]').textContent,'Pasted text');
 }finally{await act(async()=>root.unmount());container.remove();}
});

test('inactive image tab saves its own original PNG',async()=>{
 const calls=[];
 const f=await notificationAppFixture([{...notificationDoc('proof'),kind:'image'},notificationDoc('report')],async(path,body)=>{
  if(path==='/export/image'){calls.push(body);return {id:'out',name:'proof.png'};}
  return {};
 });
 try{
  await act(async()=>f.container.querySelector('[data-document-id="report"]').click());
  await act(async()=>f.container.querySelector('[data-document-id="proof"]').dispatchEvent(new window.MouseEvent('contextmenu',{bubbles:true,cancelable:true})));
  assert.ok(f.button('Paste folder settings…'));
  const save=f.button('Save image as PNG…');assert.ok(save);
  await act(async()=>save.click());
  assert.deepEqual(calls,[{id:'proof'}]);
 }finally{await f.dispose();}
});

test('capture settings keep a canceled folder choice off',async()=>{
 const f=await notificationAppFixture([],async(path)=>path==='/paste-folder/choose'?{path:'',enabled:false}:{});
 try{
  await act(async()=>f.container.querySelector('[aria-label="Settings"]').click());
  const toggle=[...f.container.querySelectorAll('label')].find(label=>label.textContent.includes('Save pasted images to folder'))?.querySelector('input');
  assert.ok(toggle);await act(async()=>toggle.click());assert.equal(toggle.checked,false);
  assert.equal(f.button('Open folder').disabled,true);
 }finally{await f.dispose();}
});

test('pasted comment photos supply original files for capture and dropped photos stay local to the comment',async()=>{
 const container=document.body.appendChild(document.createElement('div')),root=createRoot(container);
 const oldCanvas=window.HTMLCanvasElement.prototype.getContext,oldURL=window.HTMLCanvasElement.prototype.toDataURL;
 const oldBitmap=globalThis.createImageBitmap,seen=[];
 let releaseFirst;const first=new Promise(resolve=>{releaseFirst=resolve;});
 globalThis.createImageBitmap=async()=>{await first;return {width:7,height:3,close(){}};};
 window.HTMLCanvasElement.prototype.getContext=()=>({fillRect(){},drawImage(){}});
 window.HTMLCanvasElement.prototype.toDataURL=()=> 'data:image/jpeg;base64,eA==';
 const dialog=window.HTMLDialogElement.prototype.showModal;
 window.HTMLDialogElement.prototype.showModal=function(){this.setAttribute('open','');};
 try{
  await act(async()=>root.render(React.createElement(CommentComposer,{c:{draft:{page:1},setDraft(){}},onPastedImages:files=>seen.push(...files)})));
  const form=container.querySelector('form');
  for(const type of ['paste','paste','drop']){
   const event=new window.Event(type,{bubbles:true,cancelable:true});
   Object.defineProperty(event,type==='paste'?'clipboardData':'dataTransfer',{value:{files:[new File(['original'],'p.png',{type:'image/png'})]}});
   await act(async()=>form.dispatchEvent(event));
  }
  await act(async()=>releaseFirst());
  assert.equal(container.querySelectorAll('.read-image-input img').length,3);
  assert.equal(seen.length,2);assert.equal(await seen[0].text(),'original');
 }finally{
  await act(async()=>root.unmount());container.remove();
  window.HTMLCanvasElement.prototype.getContext=oldCanvas;window.HTMLCanvasElement.prototype.toDataURL=oldURL;
  globalThis.createImageBitmap=oldBitmap;window.HTMLDialogElement.prototype.showModal=dialog;
 }
});

test('rapid image pastes capture each document, a failed capture keeps its tab, and file imports skip capture',async()=>{
 globalThis.Element=window.Element;
 let seq=0;const captures=[],jobs=new Map();
 globalThis.studioUpload=async files=>{
  const id='job'+(++seq);jobs.set(id,files.map((_,i)=>({...notificationDoc(id+i),kind:'image'})));
  return {id};
 };
 const f=await notificationAppFixture([],async(path,body)=>{
  if(path==='/paste-folder/choose')return {path:'Pictures',enabled:true};
  if(path.startsWith('/import-jobs/')){
   const documents=jobs.get(path.split('/').at(-1).split('?')[0]);
   return {done:true,completed:documents.length,total:documents.length,documents,errors:[],files:[]};
  }
  if(path==='/paste-folder/capture'){
   captures.push(body.id);if(captures.length===1)throw Error('Folder unavailable');
   return {saved:true,name:'test.png'};
  }
  return {};
 });
 try{
  await act(async()=>f.container.querySelector('[aria-label="Settings"]').click());
  await act(async()=>[...f.container.querySelectorAll('label')].find(label=>label.textContent.includes('Save pasted images to folder')).querySelector('input').click());
  await act(async()=>f.button('Done').click());
  const image=new File(['original'],'p.png',{type:'image/png'});
  await act(async()=>{
   for(const files of [[image,image],[image]]){
    const event=new window.Event('paste',{bubbles:true,cancelable:true});
    Object.defineProperty(event,'clipboardData',{value:{files}});
    f.container.querySelector('main').dispatchEvent(event);
   }
  });
  assert.deepEqual(captures,['job10','job11','job20'], 'uploads '+seq+' '+f.container.textContent);
  assert.ok(f.container.querySelector('[data-document-id="job10"]'));
  assert.ok([...f.container.querySelectorAll('button')].some(b=>b.textContent.includes('Save image as PNG')));
  await act(async()=>f.drop([image]));
  assert.equal(jobs.size,3);assert.equal(captures.length,3);
 }finally{await f.dispose();}
});

test('Settings checks the chosen release folder and sends only the verified offer for installation',async()=>{
 const calls=[];
 const f=await notificationAppFixture([],async(path,body)=>{
  calls.push([path,body]);
  if(path==='/updates')return {folder:'C:/Releases',currentVersion:'0.1.116',nativeChooser:true};
  if(path==='/updates/check')return {status:'available',version:'0.1.117',offer:'verified'};
  if(path==='/updates/install')return {status:'canceled'};
  if(path==='/updates/folder')return {folder:'D:/Stable',currentVersion:'0.1.116',nativeChooser:true};
  return {};
 });
 try{
  await act(async()=>f.container.querySelector('[aria-label="Settings"]').click());
  const panel=f.container.querySelector('section[aria-label="Updates"]');
  assert.match(panel.textContent,/C:\/Releases/);
  assert.equal(calls.filter(([path])=>path==='/updates/check').length,0);
  await act(async()=>f.button('Check for updates').click());
  assert.match(panel.textContent,/0\.1\.117 is available/);
  await act(async()=>f.button('Install update…').click());
  assert.deepEqual(calls.find(([path])=>path==='/updates/install')[1],{offer:'verified'});
  assert.match(panel.textContent,/Installation canceled/);
  await act(async()=>f.button('Change release folder…').click());
  assert.match(panel.textContent,/D:\/Stable/);
  assert.doesNotMatch(panel.textContent,/Install update/);
 }finally{await f.dispose();}
});


test('Edit / Fill captures pasted assets and keeps their selected folder visible',async()=>{
 const placed=[],saved=[];
 globalThis.Element=window.Element;
 globalThis.testEditorHandle={addImage:async asset=>placed.push(asset.id)};
 const f=await notificationAppFixture([notificationDoc('proof')],async(path,body)=>{
  if(path==='/paste-folder/choose')return {enabled:true,path:'Pictures'};
  if(path==='/assets')return {id:'asset'+placed.length,name:'signature.png',url:'/image'};
  if(path==='/paste-folder/capture'){saved.push(body.assetId);return {name:'copy.png',saved:true};}
  return {};
 });
 try{
  await act(async()=>f.container.querySelector('[aria-label="Settings"]').click());
  await act(async()=>[...f.container.querySelectorAll('label')].find(label=>label.textContent.includes('Save pasted images to folder')).querySelector('input').click());
  await act(async()=>f.button('Done').click());await act(async()=>f.button('Edit / Fill').click());
  const image=new File(['example'],'image.png',{type:'image/png'});
  const event=new window.Event('paste',{bubbles:true,cancelable:true});
  Object.defineProperty(event,'clipboardData',{value:{files:[image,image]}});
  await act(async()=>f.container.querySelector('main').dispatchEvent(event));
  assert.deepEqual(placed,['asset0','asset1']);assert.deepEqual(saved,placed);
  assert.match(f.container.querySelector('.app-footer').textContent,/Pictures/);
  const input=f.container.querySelector('#image-input');
  Object.defineProperty(input,'files',{value:[image]});
  await act(async()=>input.dispatchEvent(new window.Event('change',{bubbles:true})));
  assert.equal(placed.length,3);assert.equal(saved.length,2);
 }finally{await f.dispose();delete globalThis.testEditorHandle;}
});
test('SharePoint settings show setup guidance and retain the saved local release folder',async()=>{
 const settings={folder:'C:/Releases',currentVersion:'0.1.117',nativeChooser:true,source:'sharepoint',sharepointConfigured:false};
 const f=await notificationAppFixture([],async(path,body)=>{
  if(path==='/updates')return settings;
  if(path==='/updates/source'&&body.source==='local')return {...settings,source:'local'};
  return {};
 });
 try{
  await act(async()=>f.container.querySelector('[aria-label="Settings"]').click());
  const panel=f.container.querySelector('section[aria-label="Updates"]');
  assert.equal(f.button('Check for updates').disabled,true);
  assert.match(panel.textContent,/contact.*IT/i);
  assert.doesNotMatch(panel.textContent,/C:\/Releases/);
  const source=panel.querySelector('select');
  assert.equal(source.value,'sharepoint');
  await act(async()=>{source.value='local';source.dispatchEvent(new window.Event('change',{bubbles:true}));});
  assert.match(panel.textContent,/C:\/Releases/);
  assert.equal(f.button('Check for updates').disabled,false);
 }finally{await f.dispose();}
});

test('SharePoint settings check without a local folder and clear the offer after switching sources',async()=>{
 const settings={folder:'',currentVersion:'0.1.117',nativeChooser:true,source:'sharepoint',sharepointConfigured:true};
 let checks=0;
 const f=await notificationAppFixture([],async(path,body)=>{
  if(path==='/updates')return settings;
  if(path==='/updates/source'&&body.source==='local')return {...settings,source:'local'};
  if(path==='/updates/check'){
   if(++checks===1)throw Error('Microsoft sign-in canceled.');
   return {status:'available',version:'0.1.118',offer:'sharepoint-offer'};
  }
  if(path==='/updates/install'&&body.offer==='sharepoint-offer')return {status:'canceled'};
  return {};
 });
 try{
  await act(async()=>f.container.querySelector('[aria-label="Settings"]').click());
  const panel=f.container.querySelector('section[aria-label="Updates"]');
  await act(async()=>f.button('Check for updates').click());
  assert.match(panel.textContent,/Microsoft sign-in canceled/);
  await act(async()=>f.button('Check for updates').click());
  assert.match(panel.textContent,/0\.1\.118 is available/);
  await act(async()=>f.button('Install update…').click());
  assert.match(panel.textContent,/Installation canceled/);
  const source=panel.querySelector('select');
  await act(async()=>{source.value='local';source.dispatchEvent(new window.Event('change',{bubbles:true}));});
  assert.doesNotMatch(panel.textContent,/Install update|Installation canceled/);
  assert.equal(f.button('Check for updates').disabled,true);
 }finally{await f.dispose();}
});

test('reordering a tab by pointer or keyboard keeps the active file and Files picker in sync',async()=>{
 const f=await notificationAppFixture([notificationDoc('a'),notificationDoc('b'),notificationDoc('c')],async()=>({}));
 try{
  const row=f.container.querySelector('[role=tablist]');
  const tabs=()=>Array.from(row.querySelectorAll('[role=tab]'));
  const ids=()=>tabs().map(t=>t.dataset.documentId);
  const active=()=>row.querySelector('[aria-selected=true]').dataset.documentId;
  const original=ids(),selected=active();
  const source=tabs().find(t=>t.dataset.documentId!==selected&&t!==tabs().at(-1));
  await act(async()=>source.dispatchEvent(new window.KeyboardEvent('keydown',{key:'F10',shiftKey:true,bubbles:true})));
  const move=f.button('Move right');assert.ok(move,'Move right in tab context menu');
  await act(async()=>move.click());
  const expected=[...original],at=expected.indexOf(source.dataset.documentId);
  [expected[at],expected[at+1]]=[expected[at+1],expected[at]];
  assert.deepEqual(ids(),expected);assert.equal(active(),selected);
  const moving=tabs().at(-1);
  row.getBoundingClientRect=()=>({left:0,right:300,top:0,bottom:35});
  tabs().forEach((tab,i)=>{tab.getBoundingClientRect=()=>({left:i*100,right:(i+1)*100,top:0,bottom:35,width:100});});
  moving.setPointerCapture=()=>{};moving.hasPointerCapture=()=>false;
  async function pointer(type,x){
   const event=new window.MouseEvent(type,{bubbles:true,clientX:x,clientY:15});
   Object.defineProperties(event,{pointerId:{value:1},pointerType:{value:'mouse'}});
   await act(async()=>moving.dispatchEvent(event));
  }
  await pointer('pointerdown',250);await pointer('pointermove',30);await pointer('pointerup',30);
  await act(async()=>moving.click());expected.unshift(expected.pop());
  assert.deepEqual(ids(),expected);assert.equal(active(),selected);
  await act(async()=>f.container.querySelector('[aria-label="Files"]').click());
  assert.deepEqual(Array.from(f.container.querySelectorAll('[role=menuitemradio]'),b=>b.textContent.trim()),tabs().map(t=>t.title));
  await act(async()=>document.activeElement.dispatchEvent(new window.KeyboardEvent('keydown',{key:'Escape',bubbles:true})));
  await act(async()=>f.button('Paste text').click());
  const draft=tabs()[0];
  assert.equal(draft.title,'Pasted text');assert.deepEqual(ids().slice(1),expected);
  await act(async()=>draft.dispatchEvent(new window.KeyboardEvent('keydown',{key:'F10',shiftKey:true,bubbles:true})));
  assert.equal(f.button('Move left').disabled,true);
  await act(async()=>f.button('Move right').click());
  assert.equal(ids()[1],draft.dataset.documentId);assert.equal(active(),draft.dataset.documentId);
  assert.ok(f.container.querySelector('textarea[aria-label="Pasted text source"]'));
 }finally{await f.dispose();}
});
