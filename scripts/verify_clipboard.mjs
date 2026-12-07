// Integration check using synthetic paste events and a separate local session.
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {readFile} from 'node:fs/promises';
import {chromium} from '../build/desktop-qa/node_modules/playwright-core/index.mjs';
const child=spawn(process.argv[2]||'python',[...(process.argv[2]?[]:['run.py']),'--no-browser','--port','0','--data-dir','tmp/clipboard-qa'],{windowsHide:true,stdio:['ignore','pipe','pipe']});
let browser;
try {
 const base=await new Promise((resolve,reject)=>{
  const timer=setTimeout(()=>reject(Error('Server startup timed out')),30000);
  child.stdout.on('data',chunk=>{const match=String(chunk).match(/http:\/\/127\.0\.0\.1:\d+/);if(match){clearTimeout(timer);resolve(match[0]);}});
  child.on('exit',code=>{clearTimeout(timer);reject(Error('Server exited: '+code));});
 });
 browser=await chromium.launch({channel:'msedge',headless:true});
 const page=await browser.newPage();
 const errors=[];page.on('pageerror',error=>errors.push(error.message));
 await page.goto(base);
 const version=(await readFile('pdfstudio/__init__.py','utf8')).match(/__version__ = "([^"]+)"/)[1];
 await page.locator('.app-version').filter({hasText:version}).waitFor();
 const paste=(target,mime='image/png')=>page.evaluate(({selector,mime})=>{
  const canvas=document.createElement('canvas');canvas.width=100;canvas.height=60;
  const context=canvas.getContext('2d');context.fillStyle='red';context.fillRect(0,0,100,60);
  const bytes=Uint8Array.from(atob(canvas.toDataURL(mime).split(',')[1]),c=>c.charCodeAt(0));
  const data=new DataTransfer();data.items.add(new File([bytes],mime==='image/webp'?'image.webp':'image.png',{type:mime}));
  const event=new ClipboardEvent('paste',{clipboardData:data,bubbles:true,cancelable:true});
  document.querySelector(selector).dispatchEvent(event);return event.defaultPrevented;
 },{selector:target,mime});
 assert.equal(await paste('main'),true);
 await page.locator('.source-select').waitFor();
 await page.locator('.pdf-page canvas').first().waitFor();
 assert.equal(await page.locator('.source-select').count(),1);
 // Intercept only the native dialog request; exercise the real PNG export/download.
 let saveRequests=0;
 await page.route('**/api/save',route=>{saveRequests++;return route.fulfill({json:{cancelled:true}});});
 const saveImage=async more=>{
  await page.getByRole('button',{name:more,exact:true}).click();
  const exported=page.waitForResponse(response=>response.url().endsWith('/api/export/image'));
  const saved=page.waitForResponse(response=>response.url().endsWith('/api/save'));
  await page.getByRole('menuitem',{name:/^Save image as PNG/}).click();
  const response=await exported;assert.equal(response.status(),200);
  const artifact=await response.json();assert.ok(artifact.name.endsWith('.png'));
  const data=await page.request.get(base+artifact.url),bytes=await data.body();
  assert.equal(bytes.subarray(0,8).toString('hex'),'89504e470d0a1a0a');
  assert.equal(bytes.readUInt32BE(16),100);assert.equal(bytes.readUInt32BE(20),60);
  await saved;
  await page.getByText('Save canceled',{exact:true}).first().waitFor();
  return bytes;
 };
 const originalImage=await saveImage('More reading actions');
 await page.getByRole('button',{name:'Edit / Fill',exact:true}).click();
 await page.locator('.canvas-toolbar').waitFor();
 assert.equal(await paste('main'),true);
 await page.locator('.object-list button').waitFor();
 assert.deepEqual(await saveImage('More editing actions'),originalImage);
 assert.equal(saveRequests,2);
 assert.equal(await page.locator('.source-select').count(),1);
 await page.getByRole('button',{name:'Undo edit',exact:true}).click();
 await page.waitForFunction(()=>!document.querySelector('.object-list button'));
 await page.getByRole('button',{name:'Redo edit',exact:true}).click();
 await page.locator('.object-list button').waitFor();
 assert.equal(await paste('.page-nav input'),false);
 await page.evaluate(()=>{const dialog=document.createElement('dialog');dialog.id='paste-test';document.body.append(dialog);dialog.showModal();});
 assert.equal(await paste('#paste-test'),false);
 await page.evaluate(()=>document.querySelector('#paste-test').remove());
 assert.equal(await page.locator('.object-list button').count(),1);
 const accepted=await page.locator('#image-input').getAttribute('accept');
 for(const suffix of ['.webp','.avif','.tiff','.jp2'])assert.ok(accepted.split(',').includes(suffix));
 assert.equal(await paste('main','image/webp'),true);
 await page.waitForFunction(()=>document.querySelectorAll('.object-list button').length===2);
 assert.deepEqual(errors,[]);
 console.log('PASS: image import, editor insertion, PNG Save As, byte preservation, cancellation, undo/redo, paste guards, expanded picker and WebP clipboard insertion; no browser errors.');
} finally {
 await browser?.close();
 child.kill();
}
