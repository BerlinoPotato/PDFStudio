// Isolated packaged transfer + browser UI verification using synthetic files.
import assert from 'node:assert/strict';
import {spawn,execFileSync} from 'node:child_process';
import {mkdir,writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {chromium} from '../build/desktop-qa/node_modules/playwright-core/index.mjs';

const directory=resolve('build/window-features-qa');await mkdir(directory,{recursive:true});
const setup=`from pathlib import Path
import sys,fitz
from pdfstudio.storage import Workspace
from pdfstudio.window_transfer import create_transfer
w=Workspace(Path(sys.argv[1]))
p=fitz.open();p.new_page().insert_text((40,60),'Transfer verification');raw=p.tobytes();p.close()
d=w.import_bytes(raw,'Transferred.pdf')
obj=dict(id='annotation',type='text',name='Preserved annotation',page=1,scope='current',range='1',x=.1,y=.2,w=.4,h=.08,angle=0,color='#20365b',opacity=1,value='Still editable',font='Sarabun',fontSize=14,align='left',sourceType='constant')
state=dict(history=dict(past=[[]],present=[obj],future=[]),page=1,mode='Edit / Fill')
print(create_transfer(w,d.id,state));w.close()`;
const key=execFileSync('build/desktop-venv/Scripts/python.exe',['-c',setup,directory],{encoding:'utf8'}).trim();
const child=spawn(resolve(process.argv[2]),['--no-browser','--new-window','--window-transfer',key,'--data-dir',directory,'--port','0'],{windowsHide:true});
let browser;
try{
 const base=await new Promise((resolve,reject)=>{const timer=setTimeout(()=>reject(Error('Startup timeout')),60000);child.stdout.on('data',data=>{const match=String(data).match(/http:\/\/127\.0\.0\.1:\d+/);if(match){clearTimeout(timer);resolve(match[0]);}});child.on('exit',()=>{clearTimeout(timer);reject(Error('Engine exited'));});});
 child.stderr.on('data',()=>{});
 browser=await chromium.launch({channel:'msedge',headless:true});
 const page=await browser.newPage({viewport:{width:1280,height:900}}),errors=[];
 page.on('pageerror',error=>errors.push(error.message));
 await page.route('**/api/config',async route=>{const response=await route.fetch();await route.fulfill({response,json:{...await response.json(),newWindow:true}});});
 await page.goto(base);
 await page.locator('.source-select').waitFor();
 await page.getByText('Preserved annotation',{exact:true}).waitFor();
 await page.getByRole('button',{name:'Undo edit',exact:true}).click();
 await page.getByText('Preserved annotation',{exact:true}).waitFor({state:'hidden'});
 await page.getByRole('button',{name:'Redo edit',exact:true}).click();
 await page.getByText('Preserved annotation',{exact:true}).waitFor();
 const source=page.locator('.source-select');await source.click({button:'right'});
 await page.getByRole('menuitem',{name:'Open in new window'}).waitFor();
 await page.screenshot({path:resolve(directory,'file-menu.png')});
 await page.keyboard.press('Escape');
 let opens=0;
 await page.route('**/api/windows/new',async route=>{opens++;assert.equal(route.request().postDataJSON().state.history.present[0].value,'Still editable');await route.fulfill({json:{opened:true}});});
 await source.press('Shift+F10');await page.getByRole('menuitem',{name:'Open in new window'}).click();
 assert.equal(opens,1);
 const box=await source.boundingBox();await page.mouse.move(box.x+30,box.y+20);await page.mouse.down();await page.mouse.move(-20,box.y+20,{steps:5});await page.keyboard.press('Escape');await page.mouse.up();
 assert.equal(opens,1);
 await page.mouse.move(box.x+30,box.y+20);await page.mouse.down();await page.mouse.move(-20,box.y+20,{steps:5});await page.mouse.up();
 await page.waitForFunction(()=>document.body.textContent.includes('this copy stays open'));
 assert.equal(opens,2);assert.equal(await source.count(),1);assert.deepEqual(errors,[]);
 await writeFile(resolve(directory,'result.json'),JSON.stringify({transfer:true,editableAnnotations:true,undoRedo:true,contextMenu:true,dragCancellation:true,dragOutside:true},null,2));
 console.log('PASS: packaged transfer, editable annotation, Undo/Redo, keyboard menu, drag cancellation and outside release; original stays open. Native launch boundary is mocked in this browser check.');
}finally{await browser?.close();child.kill();}
