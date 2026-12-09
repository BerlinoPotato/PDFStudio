import type {TextFormat, Token} from './textFormats';

export const PAGE_CHARS = 16384;
export type JsonContext = {inString:boolean; escaped:boolean; depth:number; previous:string};
export type PageContext = {json:JsonContext; markdownFence:string; partialLine?:boolean};
export const initialContext = ():PageContext => ({json:{inString:false,escaped:false,depth:0,previous:''}, markdownFence:''});

// The same boundary function supplies both adjoining windows, even for astral characters.
function boundary(text:string, nominal:number) {
  if (nominal <= 0 || nominal >= text.length) return Math.min(Math.max(nominal,0),text.length);
  const searchStart=Math.max(0,nominal-512);
  const breakAt=text.slice(searchStart,nominal).lastIndexOf('\n');
  if (breakAt >= 0) return searchStart+breakAt+1;
  return /[\uDC00-\uDFFF]/.test(text.charAt(nominal)) ? nominal-1 : nominal;
}

export function pageBounds(text:string, page:number):[number,number] {
  return [boundary(text,page*PAGE_CHARS),boundary(text,(page+1)*PAGE_CHARS)];
}

function advanceJson(text:string, state:JsonContext) {
  let {inString,escaped,depth,previous}=state;
  for (let i=0;i<text.length;i++) {
    const char=text.charCodeAt(i);
    if (inString) {
      if (escaped) escaped=false;
      else if (char===92) escaped=true;
      else if (char===34) {inString=false;previous='"';}
    } else if (char===34) {inString=true;previous='"';}
    else if (char>32) {
      if (char===123||char===91) depth++;
      else if (char===125||char===93) depth=Math.max(0,depth-1);
      previous=text[i];
    }
  }
  return {inString,escaped,depth,previous};
}

function advanceFence(fence:string, line:string) {
  const marker=/^ {0,3}(\x60{3,}|~{3,})(.*)$/.exec(line);
  if (!marker) return fence;
  if (!fence) return marker[1]+marker[2];
  const delimiter=/^(?:\x60+|~+)/.exec(fence)?.[0]||'';
  return marker[1][0]===delimiter[0] && marker[1].length>=delimiter.length && !marker[2].trim() ? '' : fence;
}

export function markdownSection(text:string,context:PageContext):string {
  let fence=context.markdownFence;
  for(const marker of text.matchAll(/^ {0,3}(?:\x60{3,}|~{3,})[^\n]*/gm)){
    if(marker.index===0&&context.partialLine)continue;
    fence=advanceFence(fence,marker[0].trimEnd());
  }
  const closing=fence.match(/^(?:\x60+|~+)/)?.[0];
  return (context.markdownFence?context.markdownFence+'\n':'')+text+(closing?'\n'+closing:'');
}

// Cache one small state per visited page. Yield during distant seeks, never eagerly index on open.
export async function buildPageContext(text:string,page:number,format:TextFormat,cache:Map<number,PageContext>,signal?:AbortSignal):Promise<PageContext> {
  if (format!=='json'&&format!=='markdown') return initialContext();
  let start=page;
  while(start>0&&!cache.has(start)) start--;
  let state=cache.get(start)||initialContext(), pendingSince=performance.now();
  for(let i=start;i<page;i++){
    signal?.throwIfAborted();
    const [a,b]=pageBounds(text,i), chunk=text.slice(a,b);
    if(format==='json') state={...state,json:advanceJson(chunk,state.json)};
    else {
      let fence=state.markdownFence;
      for (const marker of chunk.matchAll(/^ {0,3}(?:\x60{3,}|~{3,})[^\n]*/gm)) {
        if (marker.index===0 && state.partialLine) continue;
        fence=advanceFence(fence,marker[0].trimEnd());
      }
      state={...state,markdownFence:fence,partialLine:!chunk.endsWith('\n')};
    }
    cache.set(i+1,state);
    if(performance.now()-pendingSince>9) {
      await new Promise(resolve=>setTimeout(resolve,0));
      pendingSince=performance.now();
    }
  }
  return state;
}

function jsonWindow(text:string,state:JsonContext,pretty:boolean):Token[] {
  const result:Token[]=[];
  let {inString,escaped,depth,previous}=state;
  const newline=()=>'\n'+'  '.repeat(Math.max(0,Math.min(depth,32)));
  for(let pos=0;pos<text.length;){
    const start=pos;
    const char=text[pos];
    if(!inString && /\s/.test(char)){
      while(pos<text.length && /\s/.test(text[pos])) pos++;
      if(!pretty)result.push({value:text.slice(start,pos)});
      continue;
    }
    const colon=!inString&&char===':';
    const closing=!inString&&(char===']'||char==='}');
    if(pretty&&!inString){
      if(closing) {depth=Math.max(0,depth-1);if(previous!=='['&&previous!=='{')result.push({value:newline()});}
      else if(['[','{',','].includes(previous)) result.push({value:newline()});
    }
    let kind:Token['kind'];
    if(inString||char==='"'){
      if(!inString){inString=true;pos++;}
      while(pos<text.length){
        const current=text[pos++];
        if(escaped) escaped=false;
        else if(current==='\\') escaped=true;
        else if(current==='"'){inString=false;break;}
      }
      let next=pos;while(next<text.length && /\s/.test(text[next]))next++;
      kind=text[next]===':'?'word':'literal';previous='"';
    }else if(/[[\]{},:]/.test(char)){
      pos++;previous=char;
      if(char==='['||char==='{')depth++;
    }else{
      while(pos<text.length&&!/[\s[\]{}":,]/.test(text[pos]))pos++;
      kind='literal';previous='v';
    }
    result.push({value:text.slice(start,pos)+(pretty&&colon?' ':''),kind});
  }
  return result;
}

function highlighted(text:string,pattern:RegExp,kind:(s:string)=>Token['kind']):Token[]{
  const tokens:Token[]=[]; let at=0;
  for(const match of text.matchAll(pattern)){
    if(match.index>at)tokens.push({value:text.slice(at,match.index)});
    tokens.push({value:match[0],kind:kind(match[0])});
    at=match.index+match[0].length;
  }
  if(at<text.length)tokens.push({value:text.slice(at)});
  return tokens;
}

export function windowSyntax(text:string,format:TextFormat,context:PageContext,pretty:boolean):Token[]{
  if(format==='json')return jsonWindow(text,context.json,pretty);
  if(format==='markdown'){
    let fence=context.markdownFence;
    return text.split(/(?<=\n)/).flatMap(line=>{
      const trimmed=line.trimEnd();
      const next=advanceFence(fence,trimmed);
      if(next!==fence){fence=next;return [{value:line,kind:'tag'}];}
      if(fence)return [{value:line,kind:'literal'}];
      return highlighted(line,/^ {0,3}#{1,6}(?:[ \t]+[^\r\n]*)?|^ *(?:>|[-+*]|\d+[.)])(?=\s)|\x60+[^\x60\n]*\x60+|\*\*[^*\n]+\*\*|__[^_\n]+__|[*_][^*_\n]+[*_]|!?\[[^\]\n]*\]\([^\n)]*\)/g,s=>s.startsWith('#')?'tag':s.startsWith('\x60')?'literal':'word');
    });
  }
  if(format==='xml')return highlighted(text,/<!--[\s\S]*?(?:-->|$)|<!\[CDATA\[[\s\S]*?(?:\]\]>|$)|<(?:[^>"']|"[^"]*"|'[^']*')*(?:>|$)/g,s=>s.startsWith('<!--')?'comment':'tag');
  if(format==='sql')return highlighted(text,/--[^\r\n]*|\/\*[\s\S]*?(?:\*\/|$)|'(?:''|[^'])*(?:'|$)|\b(?:select|from|where|join|on|as|insert|delete|with|into|values|update|group|by|order|having|limit|and|or|case|when|then|else|end|union|all|distinct|create|table|set|null|true|false)\b/gi,s=>s.startsWith('--')||s.startsWith('/*')?'comment':s.startsWith("'")?'literal':'word');
  if(format==='vtt')return highlighted(text,/^WEBVTT[^\r\n]*|^[^\r\n]*-->[^\r\n]*/gm,()=>'word');
  if(format==='csv')return highlighted(text,/"(?:""|[^"])*(?:"|$)|,/g,s=>s===','?'tag':'literal');
  return [{value:text}];
}

