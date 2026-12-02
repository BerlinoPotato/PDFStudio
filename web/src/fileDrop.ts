// Content validation belongs to the local importer, shared by drops and the picker.
export function importDropFiles<T extends {name:string}>(files:T[], openHtml?:(files:T[])=>void){
  const accepted:T[] = [];
  const html:T[] = [];
  for(const file of files){
    if(openHtml && /\.html?$/i.test(file.name)) html.push(file);
    else accepted.push(file);
  }
  if(html.length) openHtml?.(html);
  return {accepted, ignored:[] as T[]};
}
