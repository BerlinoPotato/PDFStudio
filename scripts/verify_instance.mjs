// Check the packaged forwarding path against an isolated existing engine/UI.
// Register a test session explicitly; never use the user's desktop-session file.
import assert from 'node:assert/strict';
import {spawn,execFileSync} from 'node:child_process';
import {mkdir,writeFile,readFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {chromium} from '../build/desktop-qa/node_modules/playwright-core/index.mjs';

const exe=resolve(process.argv[2]);
const directory=resolve('build/handoff-qa');
await mkdir(directory,{recursive:true});
const first=resolve(directory,'existing.pdf'),second=resolve(directory,'incoming.pdf');
execFileSync('python',['-c',"import fitz,sys;d=fitz.open();d.new_page().insert_text((40,60),'Synthetic existing document');d.save(sys.argv[1]);d.close();d=fitz.open();d.new_page().insert_text((40,60),'Synthetic incoming document');d.save(sys.argv[2]);d.close()",first,second]);
const original=await readFile(second);
const child=spawn(exe,[first,'--no-browser','--port','0','--data-dir',directory],{windowsHide:true});
let browser,forwarder;
try{
 const base=await new Promise((resolve,reject)=>{const timer=setTimeout(()=>reject(Error('Startup timeout')),60000);child.stdout.on('data',data=>{const match=String(data).match(/http:\/\/127\.0\.0\.1:\d+/);if(match){clearTimeout(timer);resolve(match[0]);}});child.on('exit',()=>{clearTimeout(timer);reject(Error('Engine exited'));});});
 browser=await chromium.launch({channel:'msedge',headless:true});
 const page=await browser.newPage();
 await page.route('**/api/config',async route=>{const response=await route.fetch();const data=await response.json();await route.fulfill({response,json:{...data,reuseWindow:true}});});
 await page.goto(base);
 await page.locator('.source-select').waitFor();
 await page.waitForFunction(()=>[...document.querySelectorAll('.textLayer span')].some(span=>span.textContent.includes('Synthetic existing')));
 const config=await page.evaluate(async()=>await(await fetch('/api/config')).json());
 await writeFile(resolve(directory,'desktop-session.json'),JSON.stringify({port:Number(new URL(base).port),token:config.token,pid:child.pid}));
 const started=performance.now();
 forwarder=spawn(exe,[second,'--data-dir',directory],{windowsHide:true});
 const code=await new Promise((resolve,reject)=>{const timer=setTimeout(()=>reject(Error('Second launch failed to forward')),20000);forwarder.on('exit',code=>{clearTimeout(timer);resolve(code);});});
 assert.equal(code,0);
 const handoffMs=Math.round(performance.now()-started);
 await page.waitForFunction(()=>document.querySelectorAll('.source-select').length===2);
 await page.waitForFunction(()=>[...document.querySelectorAll('.textLayer span')].some(span=>span.textContent.includes('Synthetic incoming')));
 assert.equal(child.exitCode,null);
 assert.deepEqual(await readFile(second),original);
 const result={handoffMs,firstPageMs:Math.round(performance.now()-started),existingDocumentsPreserved:true};
 await writeFile(resolve(directory,'result.json'),JSON.stringify(result,null,2));
 console.log('PASS: packaged second launch exits, existing session receives and displays PDF, original retained:',JSON.stringify(result));
}finally{
 await browser?.close();
 if(forwarder&&forwarder.exitCode===null)forwarder.kill();
 child.kill();
}
