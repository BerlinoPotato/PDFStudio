import {build} from 'vite';
import {resolve, dirname, basename} from 'node:path';
import {fileURLToPath} from 'node:url';
const target = resolve(process.argv[2]);
await build({configFile:false, publicDir:false, build:{
  lib:{entry:fileURLToPath(new URL('HtmlEditModel.mjs',import.meta.url)),name:'HtmlEdit',formats:['iife'],fileName:()=>basename(target)},
  outDir:dirname(target), emptyOutDir:false, minify:true
}});
