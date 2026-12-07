// Measure local-engine startup and first interface load in headless Edge.
// This excludes native WebView2 host initialization. Each run owns its session.
import {spawn} from 'node:child_process';
import {mkdir,writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {chromium} from '../build/desktop-qa/node_modules/playwright-core/index.mjs';

const executables=process.argv.slice(2);
if(!executables.length)throw Error('Pass one or more PDFStudio.exe paths');
const browser=await chromium.launch({channel:'msedge',headless:true});
const results=[];
try{
 for(const [index,executable] of executables.entries()){
  const started=performance.now();
  const child=spawn(resolve(executable),['--no-browser','--port','0','--data-dir',resolve('build/startup-browser-qa',String(index))],{windowsHide:true});
  let context;
  try{
   const base=await new Promise((resolve,reject)=>{
    const timer=setTimeout(()=>reject(Error('Startup timed out')),60000);
    child.stdout.on('data',data=>{const match=String(data).match(/http:\/\/127\.0\.0\.1:\d+/);if(match){clearTimeout(timer);resolve(match[0]);}});
    child.on('exit',()=>{clearTimeout(timer);reject(Error('Engine exited'));});
   });
   const engineMs=Math.round(performance.now()-started);
   context=await browser.newContext();const page=await context.newPage();const navigation=performance.now();
   await page.goto(base);await page.locator('.app-version').filter({hasText:/\d+\.\d+\.\d+/}).waitFor();
   const interfaceMs=Math.round(performance.now()-navigation);
   const details=await page.evaluate(()=>({version:document.querySelector('.app-version').textContent,
    scripts:performance.getEntriesByType('resource').filter(x=>x.name.includes('/assets/')&&x.name.endsWith('.js')).map(x=>({name:x.name.split('/').pop(),bytes:x.transferSize}))}));
   const result={...details,engineMs,interfaceMs};results.push(result);console.log(JSON.stringify(result));
  }finally{await context?.close();child.kill();}
 }
 await mkdir('build/startup-browser-qa',{recursive:true});
 await writeFile('build/startup-browser-qa/results.json',JSON.stringify(results,null,2));
}finally{await browser.close();}
