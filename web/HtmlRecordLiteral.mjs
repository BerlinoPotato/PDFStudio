// Recognize one bounded grammar: a leading const data declaration containing
// a JSON array of flat Atlas string records. Offsets refer to original HTML.
const keys = new Set(['n','c','d','s','u','q','img']);
export function atlasRecords(script, offset) {
  const prefix=/^\s*const\s+data\s*=\s*\[\s*/.exec(script);
  if(!prefix)return [];
  let pos=prefix[0].length;
  const token=/(?:"(?:[^"\\\x00-\x1f]|\\(?:["\\/bfnrt]|u[0-9a-fA-F]{4}))*"|[{},:\]])/y;
  function next() {
    while(pos<script.length && /\s/.test(script[pos]))pos++;
    token.lastIndex=pos;
    const match=token.exec(script);
    if(!match)throw Error();
    pos=token.lastIndex;
    return match[0];
  }
  const records=[];
  try{
    do {
      if(next()!=='{')return [];
      const fields=Object.create(null);
      let separator;
      do {
        const key=JSON.parse(next());
        if(!keys.has(key)||fields[key]||next()!==':')return [];
        const raw=next();
        if(raw[0]!=='"')return [];
        fields[key]={value:JSON.parse(raw),start:offset+pos-raw.length,end:offset+pos};
        separator=next();
      }while(separator===',');
      if(separator!=='}'||Object.keys(fields).length!==keys.size)return [];
      records.push(fields);
      separator=next();
      if(separator===']')break;
      if(separator!==',')return [];
    }while(pos<script.length);
    return /^\s*;/.test(script.slice(pos))?records:[];
  }catch{return []}
}
