// Read only the image bytes supplied by the user's paste gesture.
export function clipboardImages(data: DataTransfer): File[] {
 const files = Array.from(data.files).filter(file => file.type.startsWith('image/'));
 const images = files.length ? files : Array.from(data.items)
  .filter(item => item.kind === 'file' && item.type.startsWith('image/'))
  .map(item => item.getAsFile()).filter((file): file is File => file !== null);
 return images.map((file, index) => {
  const extension = ({'image/jpeg':'jpg','image/png':'png','image/webp':'webp','image/gif':'gif','image/bmp':'bmp','image/tiff':'tiff'} as Record<string,string>)[file.type];
  return extension ? new File([file], `Clipboard-${Date.now()}-${index+1}.${extension}`, {type:file.type}) : file;
 });
}

// Templates keep copied elements inert, including images and stylesheet links.
export function captureMarkdown(data:DataTransfer,plain=data.getData('text/plain')){
 const fallback={text:plain,formatted:false};
 const html=data.getData('text/html');
 if(!html||html.length>8*1024*1024)return fallback;
 const template=document.createElement('template');
 template.innerHTML=html;
 const fragment=template.content;
 if(!fragment.querySelector('p,div,br,h1,h2,h3,h4,h5,h6,ol,ul,b,strong,i,em,a,code,pre,[style]'))return fallback;
 // Preserve the plain representation of structures outside this converter's scope.
 if(plain&&fragment.querySelector('table,math'))return fallback;
 let structured=!!fragment.querySelector('br,p~p,div~div');
 function children(node:Node,depth:number):string{
  let result='';
  for(const child of Array.from(node.childNodes)){
   let part=render(child,depth+1);
   if(part.startsWith('\n\n')&&/\n\n[ \t]*$/.test(result)){
    result=result.trimEnd()+'\n\n';part=part.slice(2);
   }
   result+=part;
  }
  return result;
 }
 function render(node:Node,depth:number):string{
  if(depth>128)throw new RangeError('Clipboard nesting limit');
  if(node.nodeType===3){
   // Entities preserve literal punctuation through the Markdown parser.
   return (node.textContent||'').replace(/[\t\r\n ]+/g,' ').replace(/[&<>\\*_`\[\]#!~|]/g,c=>'&#'+c.charCodeAt(0)+';');
  }
  if(node.nodeType!==1)return '';
  const el=node as HTMLElement,tag=el.localName;
  if(el.namespaceURI!=='http://www.w3.org/1999/xhtml'||el.hidden||/^(script|style|link|meta|head|title|template|iframe|object|embed|noscript|input|button|select|textarea|video|audio)$/.test(tag))return '';
  if(tag==='img')return '';
  if(tag==='br')return '\n';
  if(tag==='pre'||tag==='code'){
   structured=true;
   const value=el.textContent||'',ticks='`'.repeat((value.match(/`+/g)||[]).reduce((width,run)=>Math.max(width,run.length+1),tag==='pre'?3:1));
   if(tag==='pre')return '\n\n'+ticks+'\n'+value.replace(/\n$/,'')+'\n'+ticks+'\n\n';
   const pad=value.startsWith('`')||value.endsWith('`')?' ':'';
   return ticks+pad+value+pad+ticks;
  }
  if(tag==='ol'||tag==='ul'){
   structured=true;
   let n=Number(el.getAttribute('start')||1);
   const lines=Array.from(el.children).filter(item=>item.localName==='li').map(item=>{
    const marker=tag==='ol'?(n++)+'. ':'- ';
    const body=children(item,depth+1).trim().replace(/\n\s*\n(?=(?:- |\d+\. ))/g,'\n');
    return marker+body.replace(/\n/g,'\n    ');
   });
   return '\n\n'+lines.join('\n')+'\n\n';
  }
  let value=children(el,depth);
  const wrap=(marker:string)=>value.replace(/^(\s*)([\s\S]*?)(\s*)$/,(_,left,body,right)=>body?left+marker+body+marker+right:value);
  if(tag==='a'){
   const href=el.getAttribute('href')||'';
   if(/^(https?:\/\/|mailto:)/i.test(href)&&!/[\s<>\\]/.test(href)&&value.trim()){
    structured=true;value='['+value+']('+href.replace(/[()]/g,c=>c==='('?'%28':'%29')+')';
   }
  }
  if(tag==='strong'||tag==='b'||/^(bold|[6-9]00)$/.test(el.style.fontWeight)){structured=true;value=wrap('**');}
  if(tag==='em'||tag==='i'||el.style.fontStyle==='italic'){structured=true;value=wrap('*');}
  if(/^h[1-6]$/.test(tag)){structured=true;return '\n\n'+'#'.repeat(Number(tag[1]))+' '+value.trim()+'\n\n';}
  if(/^(p|div|article|section|blockquote)$/.test(tag))return '\n\n'+value.trim()+'\n\n';
  return value;
 }
 try{
  const text=children(fragment,0).trim();
  return text&&(structured||!plain)?{text,formatted:true}:fallback;
 }catch(error){if(error instanceof RangeError)return fallback;throw error;}
}
