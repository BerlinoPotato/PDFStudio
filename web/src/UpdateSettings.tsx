import {useEffect, useState} from 'react';
import {api} from './api';

type Settings = {folder:string; currentVersion:string; nativeChooser:boolean};
type Offer = {status:'available'; version:string; offer:string};

export function UpdateSettings(){
 const [settings,setSettings]=useState<Settings|null>(null);
 const [editing,setEditing]=useState(false);
 const [path,setPath]=useState('');
 const [busy,setBusy]=useState(false);
 const [offer,setOffer]=useState<Offer|null>(null);
 const [message,setMessage]=useState('');
 useEffect(()=>{
  let mounted=true;
  api<Settings>('/updates').then(value=>{if(mounted)setSettings(value);})
   .catch(error=>{if(mounted)setMessage(error.message);});
  return ()=>{mounted=false;};
 },[]);
 async function perform(action:()=>Promise<void>){
  setBusy(true);setMessage('');
  try{await action();}catch(error){setOffer(null);setMessage(error instanceof Error?error.message:'Update check failed.');}
  finally{setBusy(false);}
 }
 async function folder(body:{folder?:string}){
  const next=await api<Settings>('/updates/folder',body);
  setSettings(next);setOffer(null);setEditing(false);
 }
 async function check(){
  setOffer(null);
  const result=await api<Offer|{status:'current'}>('/updates/check',{});
  if(result.status==='available'){setOffer(result);setMessage('PDF Studio '+result.version+' is available.');}
  else setMessage('You have the latest version in this folder.');
 }
 async function install(){
  if(!offer)return;
  const result=await api<{status:string}>('/updates/install',{offer:offer.offer});
  if(result.status==='started'){setOffer(null);setMessage('Setup is open. Your current window stays open during installation.');}
  else setMessage('Installation canceled.');
 }
 return <section aria-label="Updates"><h3>Updates</h3>
  {settings&&<><p>Current version {settings.currentVersion}</p>
   <p>Release folder<br/><span style={{overflowWrap:'anywhere'}}>{settings.folder||'Choose a folder containing PDF Studio releases.'}</span></p>
   <fieldset disabled={busy} style={{border:0,padding:0,margin:0}}>
    {editing?<><label>Full release folder path <input value={path} onChange={event=>setPath(event.target.value)}/></label>
     <button disabled={!path.trim()} onClick={()=>void perform(()=>folder({folder:path}))}>Save folder</button>
     <button onClick={()=>setEditing(false)}>Cancel</button></>:<>
     <button onClick={()=>{if(settings.nativeChooser)void perform(()=>folder({}));else{setPath(settings.folder);setEditing(true);}}}>{settings.folder?'Change release folder…':'Choose release folder…'}</button>{' '}
     <button disabled={!settings.folder} onClick={()=>void perform(check)}>Check for updates</button></>}
    {offer&&!editing&&<> <button onClick={()=>void perform(install)}>Install update…</button></>}
   </fieldset></>}
  <p role="status">{busy?'Working…':message}</p>
 </section>;
}

