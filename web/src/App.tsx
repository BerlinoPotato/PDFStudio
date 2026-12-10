import {lazy,Suspense,useEffect,useLayoutEffect,useRef,useState} from 'react';
import {BookOpen,Layers,Pencil,Wrench,Plus,Files,X,Sun,Moon,Undo2,Redo2,Eye,Download,ChevronLeft,ChevronRight,AlertCircle,Loader2,LockKeyhole,ShieldCheck,Power,Settings,MessageSquare} from 'lucide-react';
import {api,nativeSave,setToken,uploadFiles,savePasteText} from './api';
import {Dialog,Empty,Field} from './ui';
import {BrandLogo} from './BrandLogo';
import {UpdateSettings} from './UpdateSettings';
import {confirmHtmlWorkspaceQuit,connectHtmlWorkspace,htmlCommand,htmlCloseBatch,type HtmlUnsaved,type HtmlState} from './htmlWorkspace';
import {HtmlWorkspacePane} from './HtmlWorkspacePane';
import type {TextChangeDelta} from './TextPreview';
import {PasteReader,pasteFilename,type TextViews,type PasteDraft} from './PasteReader';
import {FileStrip,type FileTab} from './FileStrip';
const Reader=lazy(()=>import('./Reader').then(module=>({default:module.Reader})));
const SourceReader=lazy(()=>import('./SourceReader').then(module=>({default:module.SourceReader})));
import {Notifications,type Notice} from './Notifications';
import {attachWorkspaceFileDrop,receiveNativeFileDrop,importDropFiles} from './fileDrop';
import {captureMarkdown,clipboardImages} from './clipboard';
import {importProblem} from './importPolicy';
import {useCloseWarning} from './useCloseWarning';
const Organize=lazy(()=>import('./Organize').then(module=>({default:module.Organize})));
const Editor=lazy(()=>import('./Editor').then(module=>({default:module.Editor})));
import {Inspector} from './Inspector';
const TemplateControls=lazy(()=>import('./Templates').then(module=>({default:module.TemplateControls})));
const Tools=lazy(()=>import('./Tools').then(module=>({default:module.Tools})));
import {FeedbackPanel,FeedbackSettings,type FeedbackConfig} from './Feedback';
import {applies,label,type Artifact,type Card,type DataSheet,type Doc,type Mode,type Profile,type StudioObject} from './types';

import type {EditorHandle,EditorTool} from './Editor';
import type {SourceDraft} from './SourceReader';

const modes:{name:Mode;icon:typeof BookOpen}[]=[{name:'Read',icon:BookOpen},{name:'Organize',icon:Layers},{name:'Edit / Fill',icon:Pencil},{name:'Tools',icon:Wrench}];
type AttachmentBatch={sequence:number;selection:number};
type AttachmentRank={sequence:number;index:number};
type PickerOrder=({html:string|null}|{file:number})[];
function rankDifference(a:AttachmentRank,b:AttachmentRank){return a.sequence-b.sequence||a.index-b.index;}
type WindowState={reading?:string|null;history?:History;cards?:Card[];page?:number;mode?:Mode;profile?:Profile};
type History={past:StudioObject[][];present:StudioObject[];future:StudioObject[][]};
const emptyHistory=():History=>({past:[],present:[],future:[]});
type ImportRow={key:string;file:File;phase:string;error?:string;code?:string;encoding?:string;remember?:boolean};
type ImportState={phase:string;current:string;index:number;total:number;completed:number;ready?:number;done:boolean;cancelled?:boolean;documents:Doc[];errors:{index:number;name:string;error:string;code?:string}[];files?:{index:number;name:string;phase:string;documentId?:string;error?:string}[]};
const defaultConfirmations={confirmQuit:true,confirmCloseDocument:true,confirmRefreshPdf:true};
const defaultPreferences={...defaultConfirmations,keepReadyInTray:true};
type StudioPreferences=typeof defaultPreferences;
type CancelAction={url:string;label:string;cancelling?:boolean};

type CloseBatch={
 docs:string[];drafts:string[];html:string[];failedRows:string[];nativeDirty:HtmlUnsaved[];names:string[];committing?:boolean;
};
export default function App(){
 const [pasteFolder,setPasteFolder]=useState({path:'',enabled:false});
 const [folderBusy,setFolderBusy]=useState(false),pasteQueue=useRef(Promise.resolve());
 const closeBatch=useRef<CloseBatch|null>(null);
 const [bulkPhase,setBulkPhase]=useState<'idle'|'checking'|'review'|'closing'>('idle');
 const [choosingFiles,setChoosingFiles]=useState(false),chooserPending=useRef(false);
 const [commentWriting,setCommentWriting]=useState(false),commentWrites=useRef(new Set<string>());
 const [mode,setMode]=useState<Mode>('Read'),[docs,setDocs]=useState<Doc[]>([]),[cards,setCards]=useState<Card[]>([]),[activeId,setActiveId]=useState(''),[page,setPage]=useState(1),[busy,setBusy]=useState(''),[status,setStatus]=useState('Ready · add files to begin'),[connected,setConnected]=useState(false),[dragging,setDragging]=useState(false),[lastArtifact,setLastArtifact]=useState<Artifact|null>(null),[preview,setPreview]=useState<Doc|null>(null),[histories,setHistories]=useState<Record<string,History>>({}),[version,setVersion]=useState(0),[selected,setSelected]=useState<StudioObject|null>(null),[selectedId,setSelectedId]=useState(''),[tool,setTool]=useState<EditorTool>('select'),[defaults,setDefaults]=useState<Partial<StudioObject>>({color:'#20365b',scope:'current',range:'1',strokeWidth:2,fontSize:14,font:'Sarabun',opacity:1}),[profiles,setProfiles]=useState<{id:string;name:string}[]>([]),[profileMeta,setProfileMeta]=useState<Record<string,Profile>>({}),[data,setData]=useState<DataSheet|null>(null),[passwordRetry,setPasswordRetry]=useState<ImportRow|null>(null),[password,setPassword]=useState(''),[closeDoc,setCloseDoc]=useState<Doc|null>(null),[theme,setTheme]=useState(()=>localStorage.getItem('pdfstudio.theme')||'light');
 const [pasteDrafts,setPasteDrafts]=useState<PasteDraft[]>([]),[pasteId,setPasteId]=useState(''),[pasteSaving,setPasteSaving]=useState(false);
 const [pasteClose,setPasteClose]=useState<{id:string;quit:boolean;remaining:string[]}|null>(null);
 const pasteSequence=useRef(0),pasteSavingRef=useRef(false),pasteSelection=useRef('');
 const textPositions=useRef(new Map<string,TextViews>()),focusPaste=useRef('');
 function positionsFor(id:string){
  let positions=textPositions.current.get(id);
  if(!positions){positions={source:{current:0},preview:{current:0}};textPositions.current.set(id,positions);}
  return positions;
 }
 const sequence=useRef(0),ranks=useRef(new Map<string,AttachmentRank>()),latestAuto=useRef<AttachmentRank>({sequence:-1,index:-1});
 const nativePending=useRef(0),desiredHtml=useRef<string|null>(null),nativeDrops=useRef(new Map<string,{batch:AttachmentBatch;slots:number[]}>());
 const [fileMenuOpen,setFileMenuOpen]=useState(false);
 const [focusRequest,setFocusRequest]=useState<{id:string;selection:number}|null>(null);
 function beginBatch():AttachmentBatch{return {sequence:++sequence.current,selection:selectionRevision.current};}
 function recordAttachment(id:string,batch:AttachmentBatch,index:number){
  const rank={sequence:batch.sequence,index},old=ranks.current.get(id);
  if(!old||rankDifference(rank,old)>0)ranks.current.set(id,rank);
  if(batch.selection!==selectionRevision.current||rankDifference(rank,latestAuto.current)<0)return false;
  latestAuto.current=rank;return true;
 }
 function focusFile(id:string){setFocusRequest({id,selection:selectionRevision.current});}
 useLayoutEffect(()=>{
  if(!focusRequest)return;
  if(focusRequest.selection!==selectionRevision.current||document.querySelector('dialog[open]')){setFocusRequest(null);return;}
  const button=Array.from(document.querySelectorAll<HTMLButtonElement>('.source-select[data-document-id]')).find(item=>item.dataset.documentId===focusRequest.id);
  if(button){if(document.activeElement!==button)button.focus({preventScroll:true});button.scrollIntoView?.({block:'nearest'});setFocusRequest(null);}
 });
 const currentPaste=pasteDrafts.find(draft=>draft.id===pasteId);
 function selectPaste(id:string,focus=false){
  focusPaste.current=focus?id:'';
  selectionRevision.current++;desiredHtml.current=null;if(nativeSelection.current)htmlCommand('hide');
  setHtml(state=>state.activeId?{...state,activeId:null}:state);
  pasteSelection.current=id;setPasteId(id);setMode('Read');setReaderFocus(false);
 }
 function clearPasteSelection(){pasteSelection.current='';setPasteId('');}
 const maxDraftBytes=64*1024*1024;
 function fitsPaste(bytes:number){
  if(bytes<=maxDraftBytes)return true;
  setError('Each text draft can hold up to 64 MiB. Paste a smaller section.');return false;
 }
 function addPaste(text='',formatted=false){
  if(!connected||closeBatch.current)return;
  const bytes=text.length>maxDraftBytes?text.length:new Blob([text]).size;
  if(!fitsPaste(bytes))return;
  if(docsRef.current.length+pasteDrafts.length+html.documents.length>=maxFiles){setError('Close a file before adding another draft.');return;}
  const number=++pasteSequence.current,id=crypto.randomUUID();
  const draft:PasteDraft={id,name:number===1?'Pasted text':'Pasted text '+number,text,bytes,savedText:'',format:'markdown',formatted,preview:!!text};
  recordAttachment(id,beginBatch(),0);setPasteDrafts(items=>[...items,draft]);selectPaste(id,true);if(text)focusFile(id);
 }
 function updatePaste(id:string,patch:Partial<PasteDraft>,delta?:TextChangeDelta){
  if(patch.text!==undefined){
   const draft=pasteDrafts.find(item=>item.id===id);
   if(!draft||!fitsPaste(patch.text.length))return false;
   const bytes=delta?draft.bytes-new Blob([delta.previous]).size+new Blob([delta.replacement]).size:new Blob([patch.text]).size;
   if(!fitsPaste(bytes))return false;
   patch={...patch,bytes};
  }
  setPasteDrafts(items=>items.map(item=>item.id===id?{...item,...patch}:item));
  return true;
 }
 async function savePaste(draft:PasteDraft){
  if(pasteSavingRef.current||closeBatch.current)return false;
  pasteSavingRef.current=true;setPasteSaving(true);
  try{
   const result=await savePasteText(pasteFilename(draft),draft.text);
   if(result.saved){updatePaste(draft.id,{savedText:draft.text});setStatus('Saved '+draft.name);}
   return result.saved;
  }catch(error){setError((error as Error).message);return false;}
  finally{pasteSavingRef.current=false;setPasteSaving(false);}
 }
 function removePaste(id:string){
  textPositions.current.delete(id);
  setPasteDrafts(items=>items.filter(item=>item.id!==id));
  if(pasteSelection.current===id){const next=pasteDrafts.find(item=>item.id!==id);if(next)selectPaste(next.id);else clearPasteSelection();}
 }
 function closePaste(draft:PasteDraft){
  if(draft.text!==draft.savedText)setPasteClose({id:draft.id,quit:false,remaining:[]});
  else removePaste(draft.id);
 }
 async function decidePasteClose(save:boolean){
  if(!pasteClose||pasteSavingRef.current)return;
  const draft=pasteDrafts.find(item=>item.id===pasteClose.id);
  if(save&&draft&&!await savePaste(draft))return;
  if(!pasteClose.quit){removePaste(pasteClose.id);setPasteClose(null);return;}
  const [id,...remaining]=pasteClose.remaining;
  if(id){setPasteClose({id,remaining,quit:true});return;}
  setPasteClose(null);confirmQuit();
 }
 const input=useRef<HTMLInputElement>(null),imageInput=useRef<HTMLInputElement>(null),editor=useRef<EditorHandle>(null);const active=currentPaste?null:docs.find(d=>d.id===activeId)||docs[0]||null,history=active?(histories[active.id]||emptyHistory()):emptyHistory(),objects=history.present;const editing=['Edit / Fill','Templates'].includes(mode);
 const [html,setHtml]=useState<HtmlState>({documents:[],activeId:null});
 const htmlWorkspaceConnected=useRef(false),nativeSelection=useRef<string|null>(null),selectionRevision=useRef(0);
 const activeHtml=html.documents.find(doc=>doc.id===html.activeId);
 useEffect(()=>{
  const bridge=window.chrome?.webview;
  if(!bridge?.addEventListener||!bridge.postMessage)return;
  return connectHtmlWorkspace(bridge,state=>{
   htmlWorkspaceConnected.current=true;
   nativeSelection.current=state.activeId;
   const added=state.documents.filter(doc=>!ranks.current.has(doc.id));
   if(nativePending.current){
    setHtml({...state,activeId:desiredHtml.current});return;
   }
   if(added.length){
    const batch=beginBatch();
    added.forEach((doc,i)=>recordAttachment(doc.id,batch,i));
    desiredHtml.current=state.activeId;
    if(state.activeId)focusFile(state.activeId);
   }else if(desiredHtml.current&&!state.documents.some(doc=>doc.id===desiredHtml.current)){
    // The host selects a surviving HTML file when its active viewer closes.
    desiredHtml.current=state.activeId;
   }
   setHtml({...state,activeId:desiredHtml.current});
   if(desiredHtml.current){clearPasteSelection();setMode('Read');setReaderFocus(false);}

  },(requestId,ids)=>{
   const pending=nativeDrops.current.get(requestId);if(!pending)return;
   nativeDrops.current.delete(requestId);nativePending.current--;setChoosingFiles(chooserPending.current||nativeDrops.current.size>0);
   settleHtmlAttachments(ids,pending.slots,pending.batch);
  });
 },[]);
 const [readerFocus,setReaderFocus]=useState(false);
 const [readerControlsVisible,setReaderControlsVisible]=useState(true);
 const [readerActionsRow,setReaderActionsRow]=useState<HTMLDivElement|null>(null);
 const readingControls={visible:readerControlsVisible,onMount:setReaderActionsRow};
 const [imageAccept,setImageAccept]=useState('.png,.jpg,.jpeg');
 const [reuseWindow,setReuseWindow]=useState(false),[newWindow,setNewWindow]=useState(false);
 const [feedbackOpen,setFeedbackOpen]=useState(false),[feedbackConfig,setFeedbackConfig]=useState<FeedbackConfig>({url:''});
 const settingsButton=useRef<HTMLButtonElement>(null);
 function closeFeedback(){setFeedbackOpen(false);settingsButton.current?.focus({preventScroll:true});}
 const activeRef=useRef(active?.id);activeRef.current=active?.id;
 const [sourceDrafts,setSourceDrafts]=useState<Record<string,SourceDraft>>({}),[preparingId,setPreparingId]=useState(''),[prepareDecision,setPrepareDecision]=useState<{doc:Doc;draft?:SourceDraft}|null>(null);
 const preparedEdits=useRef(new Map<string,symbol>());
 const savedContent=useRef(new WeakMap<Artifact,{id:string;generation:symbol}>());
 const prepareRef=useRef<(doc:Doc,draft?:SourceDraft)=>void>(()=>{}),sourceDraftsRef=useRef(sourceDrafts);sourceDraftsRef.current=sourceDrafts;
 const [textDefaults,setTextDefaults]=useState<Record<string,string>>(()=>{try{return JSON.parse(localStorage.getItem('pdfstudio.textDefaults')||'{}');}catch{return {};}});
 const [preferences,setPreferences]=useState(defaultPreferences),[settingsOpen,setSettingsOpen]=useState(false),[preferenceSaving,setPreferenceSaving]=useState(false),[rememberQuit,setRememberQuit]=useState(false),[rememberClose,setRememberClose]=useState(false),[rememberRefresh,setRememberRefresh]=useState(false),[quitPending,setQuitPending]=useState(false),[exitInProgress,setExitInProgress]=useState(false);
 const preferencesRef=useRef(preferences),quitRequest=useRef<()=>void>(()=>{});preferencesRef.current=preferences;
 const [importCancel,setImportCancel]=useState<CancelAction|null>(null),[sourceCancel,setSourceCancel]=useState<CancelAction|null>(null);
 const cancelledJobs=useRef(new Set<string>());
 function dirtyDocument(id:string){return !!histories[id]?.present.length||!!sourceDrafts[id]||!!docs.find(d=>d.id===id)?.readCommentsDirty;}
 function changeSourceDraft(id:string,draft:SourceDraft|undefined){setSourceDrafts(items=>{const next={...items};if(draft)next[id]=draft;else delete next[id];return next;});}
 const [maxFiles,setMaxFiles]=useState(100),[importProgress,setImportProgress]=useState<{title:string;value:number|null;max:number;detail:string}|null>(null),[elapsed,setElapsed]=useState(0),[importRows,setImportRows]=useState<ImportRow[]>([]),[notices,setNotices]=useState<Notice[]>([]),[saving,setSaving]=useState(false);
 const docsRef=useRef(docs),busyRef=useRef(false),importing=useRef(false),savingRef=useRef(false);docsRef.current=docs;
 useEffect(()=>{const changed=(event:Event)=>{const id=(event as CustomEvent<{id:string}>).detail.id;setDocs(old=>old.map(d=>d.id===id?{...d,readCommentsDirty:true}:d));};window.addEventListener('pdfstudio:comments-changed',changed);return()=>window.removeEventListener('pdfstudio:comments-changed',changed);},[]);
 function notify(notice:Omit<Notice,'id'>&{id?:string}){const id=notice.id||crypto.randomUUID();setNotices(items=>{const previous=items.find(item=>item.id===id||(!notice.id&&item.title===notice.title&&item.message===notice.message));const next={...notice,id:previous?.id||id};return previous?items.map(item=>item===previous?next:item):[...items,next];});}
 function dismissNotice(id:string){setNotices(items=>items.filter(item=>item.id!==id));}
 function setError(message:string){if(message)notify({tone:'error',title:'Couldn’t finish that operation',message});}
 function dismissPassword(){setPasswordRetry(null);setPassword('');}

 const [quitting,setQuitting]=useState(false),[stopped,setStopped]=useState(false),[appVersion,setAppVersion]=useState('');
 useEffect(()=>{
  const requestClose=()=>quitRequest.current();
  Object.assign(window,{__pdfStudioReady:true});
  window.addEventListener('pdfstudio:close-request',requestClose);
  return()=>{Object.assign(window,{__pdfStudioReady:false});window.removeEventListener('pdfstudio:close-request',requestClose);};
 },[]);
 useEffect(()=>{document.documentElement.classList.toggle('dark',theme==='dark');document.documentElement.style.colorScheme=theme;localStorage.setItem('pdfstudio.theme',theme);},[theme]);
 useEffect(()=>{api('/config').then(c=>{setToken(c.token);if(c.pasteFolder)setPasteFolder(c.pasteFolder);setReuseWindow(!!c.reuseWindow);setNewWindow(!!c.newWindow);setImageAccept(c.imageAccept||'.png,.jpg,.jpeg');setFeedbackConfig(c.feedback||{url:''});setPreferences({...defaultPreferences,...c.preferences});setAppVersion(c.version.replace(/\.(\d+)$/,(_:string,n:string)=>'.'+n.padStart(3,'0')));setProfiles(c.profiles);setMaxFiles(c.maxOpenDocuments||100);addDocuments(c.documents||[],beginBatch(),undefined,!!c.launchedWithFiles);if(c.launchedWithFiles&&c.documents?.length){setMode('Read');setStatus('Opened '+c.documents[c.documents.length-1].name);}if(c.launchErrors?.length)setError(c.launchErrors.map((item:{name:string;error:string})=>item.name+': '+item.error).join('\n'));setConnected(true);if(c.launchPending)void openLaunchFiles();}).catch(e=>setError(e.message));},[]);
 useCloseWarning((!exitInProgress&&!stopped&&pasteDrafts.some(draft=>draft.text!==draft.savedText))||preferences.confirmQuit&&!exitInProgress&&!stopped&&(html.documents.length>0||docs.length>0||importRows.length>0||!!importProgress||saving||!!lastArtifact||!!busy||Object.keys(sourceDrafts).length>0||Object.values(histories).some(h=>h.present.length>0)));
 useEffect(()=>{
  if(!window.pdfStudioTrayAvailable||!settingsOpen||preferenceSaving)return;
  let latest=0;
  async function refresh(){
   const request=++latest;
   try{
    const saved=await api<StudioPreferences>('/preferences');
    if(request===latest)setPreferences(saved);
   }catch(error){if(request===latest)setError((error as Error).message);}
  }
  void refresh();
  window.addEventListener('focus',refresh);
  return()=>{latest++;window.removeEventListener('focus',refresh);};
 },[settingsOpen,preferenceSaving]);
 async function updatePreferences(patch:Partial<StudioPreferences>){setPreferenceSaving(true);try{const saved=await api<StudioPreferences>('/preferences',patch);preferencesRef.current={...preferencesRef.current,...patch,...saved};setPreferences(preferencesRef.current);}finally{setPreferenceSaving(false);}}
 async function changePreference(patch:Partial<StudioPreferences>){try{await updatePreferences(patch);notify({tone:'success',title:patch.keepReadyInTray===undefined?'Reminder preferences saved':'Window closing preference saved',duration:6000});}catch(error){setError((error as Error).message);}}
 async function quitApplication(remember=false){if(quitPending)return;setQuitPending(true);try{if((htmlWorkspaceConnected.current||window.pdfStudioHtmlDrop)&&!await confirmHtmlWorkspaceQuit(window.chrome?.webview)){setQuitting(false);return;}if(remember)await updatePreferences({confirmQuit:false});setExitInProgress(true);await api('/quit',{});setQuitting(false);setStopped(true);setConnected(false);setStatus('PDF Studio stopped');}catch(error){setExitInProgress(false);setError((error as Error).message);}finally{setQuitPending(false);}}
 function requestQuit(){
  if(pasteSavingRef.current||closeBatch.current)return;
  const [first,...rest]=pasteDrafts.filter(draft=>draft.text!==draft.savedText);
  if(first){setPasteClose({id:first.id,remaining:rest.map(item=>item.id),quit:true});return;}
  confirmQuit();
 }
 function confirmQuit(){if(preferencesRef.current.confirmQuit){setRememberQuit(false);setQuitting(true);}else void quitApplication();}
 quitRequest.current=requestQuit;
 async function cancelCurrentOperation(){const target=busy?sourceCancel:importCancel;if(!target||target.cancelling)return;const setTarget=busy?setSourceCancel:setImportCancel;cancelledJobs.current.add(target.url);setTarget(value=>value?.url===target.url?{...value,cancelling:true}:value);try{await api(target.url+'/cancel',{});}catch(error){if(cancelledJobs.current.delete(target.url)){setTarget(value=>value?.url===target.url?{...value,cancelling:false}:value);setError((error as Error).message);}}}
 async function run<T>(message:string,operation:()=>Promise<T>,noticeId='operation-'+crypto.randomUUID()):Promise<T|undefined>{
  if(closeBatch.current)return undefined;
  if(busyRef.current){notify({tone:'info',title:'An operation is already running',message:'You can keep reading while it finishes.',duration:6000});return undefined;}
  busyRef.current=true;setBusy(message);
  try{const result=await operation();dismissNotice(noticeId);return result;}catch(e){notify({id:noticeId,tone:'error',title:'Couldn’t finish that operation',message:(e as Error).message||'The operation could not finish.',action:{label:'Retry',onClick:()=>{void run(message,operation,noticeId);}}});return undefined;}finally{busyRef.current=false;setBusy('');}
 }
 function addDocuments(incoming:Doc[],batch=beginBatch(),slots?:number[],attach=true){
  if(!incoming.length)return;
  const existing=new Set(docsRef.current.map(d=>d.id)),added=incoming.filter(d=>!existing.has(d.id));
  let winner:Doc|undefined;
  for(const [i,doc] of added.entries()){
   if(recordAttachment(doc.id,batch,slots?.[i]??i))winner=doc;
  }
  docsRef.current=[...docsRef.current,...added];setDocs(docsRef.current);
  if(winner&&attach){activateDocument(winner);setMode('Read');setReaderFocus(false);focusFile(winner.id);}
  setCards(prev=>{const next=[...prev];for(const doc of added){let n=next.length;while(next.some(c=>c.label===label(n)))n++;next.push({key:crypto.randomUUID(),id:doc.id,label:label(n),pages:doc.pages.map(p=>p.number),rotations:{},memo:''});}return next;});
 }
 function addDocument(doc:Doc){addDocuments([doc]);}
 async function openLaunchFiles(){
  const batch=beginBatch();
  void import('./Reader');
  importing.current=true;
  setImportProgress({title:'Opening files',value:null,max:1,detail:'Preparing the files opened from Windows'});
  try{
   const result=await api<{documents:Doc[];errors:{name:string;error:string}[];windowState?:WindowState}>('/launch',{});
   addDocuments(result.documents,batch);
   const transferred=result.documents[0],state=result.windowState;
   if(transferred&&state){
    if(state.reading)localStorage.setItem('pdfstudio.read.'+(transferred.fingerprint||transferred.name+':'+transferred.size),state.reading);
    if(state.history)setHistories(items=>({...items,[transferred.id]:state.history!}));
    if(state.cards?.length)setCards(state.cards.map(card=>({...card,id:transferred.id,key:crypto.randomUUID()})));
    if(state.profile)setProfileMeta(items=>({...items,[transferred.id]:state.profile!}));
    setPage(Math.max(1,Math.min(transferred.pages.length,state.page||1)));
    if(state.mode&&['Read','Organize','Edit / Fill','Templates','Tools'].includes(state.mode))setMode(state.mode);
   }
   setStatus(result.documents.length+' file(s) ready');
   if(result.errors.length)setError(result.errors.map(item=>item.name+': '+item.error).join('\n'));
   const notes=result.documents.flatMap(doc=>(doc.warnings||[]).map(note=>doc.name+': '+note));
   if(notes.length)notify({tone:'info',title:'Image import notes',details:notes.join('\n')});
  }catch(error){setError((error as Error).message);}
  finally{importing.current=false;setImportProgress(null);}
 }
 const externalOpen=useRef<()=>Promise<void>>(async()=>{}),externalChecking=useRef(false);
 externalOpen.current=async()=>{
  if(closeBatch.current||importing.current||busyRef.current||externalChecking.current)return;
  externalChecking.current=true;let claimed=false;
  const batch=beginBatch();
  try{
   const state=await api<{pending:boolean}>('/open-files');
   if(!state.pending||closeBatch.current||importing.current||busyRef.current)return;
   importing.current=true;claimed=true;
   void import('./Reader');
   setImportProgress({title:'Opening files',value:null,max:1,detail:'Opening in this window'});
   const result=await api<{documents:Doc[];errors:{name:string;error:string}[]}>('/open-files/take',{});
   if(result.documents.length){addDocuments(result.documents,batch);setStatus('Opened '+result.documents[result.documents.length-1].name);}
   if(result.errors.length)setError(result.errors.map(item=>item.name+': '+item.error).join('\n'));
  }catch(error){setError((error as Error).message);}
  finally{externalChecking.current=false;if(claimed){importing.current=false;setImportProgress(null);}}
 };
 useEffect(()=>{
  if(!connected||!reuseWindow)return;
  const check=()=>{void externalOpen.current();};
  const timer=window.setInterval(check,1500);
  window.addEventListener('pdfstudio:open-files',check);
  return()=>{window.clearInterval(timer);window.removeEventListener('pdfstudio:open-files',check);};
 },[connected,reuseWindow]);
 async function importFiles(files:File[],pass='',textOptions:{forceText?:boolean;encoding?:string}={},attachmentBatch?:AttachmentBatch,slots?:number[]):Promise<Doc[]>{
  if(closeBatch.current||!files.length)return [];
  const problem=importProblem(docsRef.current.length+pasteDrafts.length,files.length,maxFiles,importing.current);
  if(problem){setError(problem);return [];}
  const intent=attachmentBatch||beginBatch();
  const batch=crypto.randomUUID(),rows=files.map((file,index)=>({key:batch+'-'+index,file,phase:'uploading'}));
  setImportRows(items=>[...items,...rows]);
  importing.current=true;const started=Date.now();setElapsed(0);const timer=window.setInterval(()=>setElapsed(Math.floor((Date.now()-started)/1000)),1000);
  const opened:Doc[]=[];let jobId='',after=0;
  try{
   setImportProgress({title:'Adding files',value:0,max:100,detail:'Transferring to the local app — 0%'});
   const job=await uploadFiles(files,pass,percent=>setImportProgress({title:'Adding files',value:percent,max:100,detail:`Transferring to the local app — ${percent}%`}),{...textOptions,textDefaults});jobId=job.id;setImportCancel({url:'/import-jobs/'+job.id,label:files.length===1?'Cancel conversion':'Cancel remaining'});
   let state:ImportState;
   do{state=await api<ImportState>('/import-jobs/'+job.id+'?after='+after);
    const positions=state.documents.map((doc,i)=>{
     const file=state.files?.find(row=>row.documentId===doc.id);
     const index=file?.index??(opened.length+i);
     return slots?.[index]??index;
    });
    addDocuments(state.documents,intent,positions);opened.push(...state.documents);after=state.ready??after+state.documents.length;
    setImportRows(items=>items.flatMap(row=>{
     const index=rows.findIndex(item=>item.key===row.key);if(index<0)return [row];
     const fileState=state.files?.find(file=>file.index===index),error=state.errors.find(error=>error.index===index);
     if(fileState?.phase==='ready'||fileState?.phase==='cancelled'||(state.done&&!error))return [];
     return [{...row,phase:error?'error':fileState?.phase||(index+1===state.index?state.phase:'queued'),error:error?.error,code:error?.code}];
    }));
    setImportProgress({title:`${state.completed} of ${state.total} files processed`,value:state.completed,max:state.total,detail:state.phase==='converting'?`Preparing preview: ${state.current}`:state.current||'Preparing previews on this device'});
    if(!state.done)await new Promise(resolve=>setTimeout(resolve,400));
   }while(!state.done);
   const notes=opened.flatMap(doc=>(doc.warnings||[]).map(note=>doc.name+': '+note));
   const title=`${state.cancelled?'Import cancelled · ':''}${opened.length} file${opened.length===1?'':'s'} ready${state.errors.length?` · ${state.errors.length} need attention`:''}`;
   setStatus(title);
   notify({id:'import-'+batch,tone:state.errors.length||notes.length?'warning':'success',title,
    message:state.errors.length?'Retry, unlock, or open affected files as text in the file list.':state.cancelled?'Unfinished files were skipped. Original files are preserved.':notes.length?'Some files have preview notes.':undefined,
    details:[...state.errors.map(item=>item.name+': '+item.error),...notes].join('\n')||undefined,
    action:opened.length===1&&opened[0].pages.length&&opened[0].kind!=='pdf'?{label:opened[0].kind==='image'?'Save image as PNG…':'Save as PDF…',onClick:()=>opened[0].kind==='image'?saveImage({id:opened[0].id}):saveDocument(opened[0])}:undefined});
   const textFiles=opened.filter(doc=>doc.sourceKind==='text');
   if(textFiles.length)notify({tone:'info',duration:6000,title:textFiles.length===1?'Opened as text':`${textFiles.length} files opened as text`,message:textFiles.length===1?textFiles[0].name:undefined,details:textFiles.length>1?textFiles.map(doc=>doc.name).join('\n'):undefined,action:{label:'Read file',onClick:()=>{selectDocument(textFiles[0]);setMode('Read');}}});
   return opened;
  }catch(e){
   // Never re-upload blindly after losing a progress response: the job may have succeeded.
   setImportRows(items=>items.map(row=>rows.some(item=>item.key===row.key)?{...row,phase:'error',error:jobId?'Status unavailable. Refresh the file list before trying again.':(e as Error).message}:row));
   notify({tone:'error',title:'Couldn’t finish adding files',message:(e as Error).message,action:{label:jobId?'Refresh file list':'Retry',onClick:()=>{
    if(jobId)void run('Refreshing files…',async()=>{const config=await api('/config');addDocuments(config.documents||[],beginBatch(),undefined,false);setImportRows(items=>items.filter(row=>!rows.some(item=>item.key===row.key)));});
    else{setImportRows(items=>items.filter(row=>!rows.some(item=>item.key===row.key)));void importFiles(files,pass,textOptions);}
   }}});return opened;
  }finally{importing.current=false;setImportProgress(null);setImportCancel(null);if(jobId)cancelledJobs.current.delete('/import-jobs/'+jobId);window.clearInterval(timer);}
 }
 function sceneChange(visible:StudioObject[],visibleIds:string[]){if(!active)return;setHistories(prev=>{const h=prev[active.id]||emptyHistory(),ids=new Set(visibleIds),updates=new Map(visible.map(o=>[o.id,o]));const next=h.present.flatMap(o=>updates.has(o.id)?[updates.get(o.id)!]:ids.has(o.id)?[]:[o]);const existing=new Set(h.present.map(o=>o.id));next.push(...visible.filter(o=>!existing.has(o.id)));if(JSON.stringify(next)===JSON.stringify(h.present))return prev;return {...prev,[active.id]:{past:[...h.past,h.present].slice(-60),present:next,future:[]}};});}
 useEffect(()=>{const choose=()=>{void chooseFiles();};window.addEventListener('pdfstudio:add-files',choose);return()=>window.removeEventListener('pdfstudio:add-files',choose);});
 function settleHtmlAttachments(ids:(string|null)[],slots:number[],batch:AttachmentBatch){
  let winner:string|null=null;
  ids.forEach((id,i)=>{if(id&&recordAttachment(id,batch,slots[i]??i))winner=id;});
  if(winner){activateHtml(winner);focusFile(winner);}
  else if(nativeSelection.current!==desiredHtml.current){
   if(desiredHtml.current)htmlCommand('select',desiredHtml.current);else htmlCommand('hide');
  }
  setHtml(state=>({...state,activeId:desiredHtml.current}));
 }
 async function chooseFiles(){
  if(closeBatch.current||chooserPending.current)return;
  chooserPending.current=true;setChoosingFiles(true);
  try{
   const batch=beginBatch();
   nativePending.current++;
   let result:{native:boolean;files:{key:string;name:string}[];order?:PickerOrder};
   try{result=await api('/choose-files',{});}
   catch(error){setError((error as Error).message);return;}
   finally{nativePending.current--;}
   if(!result.native){input.current?.click();return;}
   const slots:number[]=[],nativeIds:(string|null)[]=[],nativeSlots:number[]=[];
   result.order?.forEach((entry,i)=>{if('html' in entry){nativeIds.push(entry.html);nativeSlots.push(i);}else slots[entry.file]=i;});
   if(nativeIds.length)settleHtmlAttachments(nativeIds,nativeSlots,batch);
   if(result.files.length)await importFiles(result.files.map(item=>Object.assign(new File([],item.name),{nativeKey:item.key})), '',{},batch,slots);
  }finally{chooserPending.current=false;setChoosingFiles(nativeDrops.current.size>0);}
 }
 function dropFiles(files:File[],batch=beginBatch()){
  if(closeBatch.current)return;
  const bridge=window.chrome?.webview,requestId=crypto.randomUUID();
  const htmlSlots=files.flatMap((file,i)=>/\.html?$/i.test(file.name)?[i]:[]);
  const openHtml=window.pdfStudioHtmlDrop&&bridge?.postMessageWithAdditionalObjects
   ? (items:File[])=>{
     nativePending.current++;nativeDrops.current.set(requestId,{batch,slots:htmlSlots});setChoosingFiles(true);
     bridge.postMessageWithAdditionalObjects('pdfstudio:html-drop:'+requestId,items);
    }:undefined;
  try{
   const {accepted}=importDropFiles(files,openHtml);
   const slots=openHtml?files.flatMap((_,i)=>htmlSlots.includes(i)?[]:[i]):undefined;
   if(accepted.length)void importFiles(accepted,'',{},batch,slots);
  }catch{
   if(nativeDrops.current.delete(requestId)){nativePending.current--;setChoosingFiles(chooserPending.current||nativeDrops.current.size>0);}
   setError('Interactive HTML could not open. Opening the selected files in the static reader.');
   void importFiles(files,'',{},batch);
  }
 }
 const fileDropRef=useRef(dropFiles);
 fileDropRef.current=dropFiles;
 const blockFileDrop=useRef(false);
 blockFileDrop.current=!connected||stopped||quitPending||exitInProgress;
 useEffect(()=>{
  let mounted=true;
  const blocked=()=>!mounted||blockFileDrop.current||!!closeBatch.current||!!document.querySelector('dialog[open]');
  const detach=attachWorkspaceFileDrop(window,blocked,files=>fileDropRef.current(files),setDragging);
  const bridge=window.chrome?.webview;
  if(!bridge)return detach;
  const receive=(event:MessageEvent & {additionalObjects?: FileSystemFileHandle[]})=>{
   if(event.data?.type!=='studio-file-drop'||blocked())return;
   if(event.data.error){setError(event.data.error);return;}
   const batch=beginBatch();
   void receiveNativeFileDrop(event.additionalObjects||[],blocked,files=>fileDropRef.current(files,batch),setError);
  };
  // A windowed WebView2 receives OS drops before DOM listeners in a sandboxed frame.
  // Leave native browser drag behavior enabled everywhere else, including modal attachments.
  let frameDrop=false;
  const sync=()=>{
   const needed=!!document.querySelector('iframe.source-html')&&!document.querySelector('dialog[open]');
   if(needed===frameDrop)return;
   frameDrop=needed;bridge.postMessage(JSON.stringify({type:'studio-frame-drop',active:needed}));
  };
  const observer=new window.MutationObserver(sync);
  observer.observe(document.body,{childList:true,subtree:true,attributes:true,attributeFilter:['open']});
  bridge.addEventListener('message',receive);
  sync();
  return ()=>{
   mounted=false;detach();observer.disconnect();bridge.removeEventListener('message',receive);
   if(frameDrop)bridge.postMessage(JSON.stringify({type:'studio-frame-drop',active:false}));
  };
 },[]);
 async function changePasteFolder(action:'choose'|'enable'|'open',value=false){
  setFolderBusy(true);
  try{
   const result=await api('/paste-folder/'+action,action==='choose'?{enable:value}:{enabled:value});
   if(action!=='open')setPasteFolder(result);
  }catch(error){setError((error as Error).message);}
  finally{setFolderBusy(false);}
 }
 async function captureCommentImages(files:File[]){
  for(const file of files){
   try{
    const form=new FormData();form.append('file',file);
    const asset=await api('/assets',form);
    await captureImage({assetId:asset.id,name:asset.name});
   }catch(error){setError('Could not prepare the pasted PNG for '+pasteFolder.path+'. '+(error as Error).message);}
  }
 }
 async function captureImage(image:{id:string}|{assetId:string;name:string}){
  try{
   const result=await api('/paste-folder/capture',{...image,expectedFolder:pasteFolder.path});
   if(result.saved)setStatus('Saved '+result.name+' to '+pasteFolder.path);
  }catch(error){
   notify({id:'capture-'+crypto.randomUUID(),tone:'error',title:'Pasted image is available in Studio',
    message:(error as Error).message+' Paste folder: '+pasteFolder.path,
    action:{label:'Save image as PNG…',onClick:()=>saveImage(image)}});
  }
 }
 function pasteImages(files:File[],target:EditorHandle|null){
  const batch=beginBatch();
  pasteQueue.current=pasteQueue.current.then(async()=>{
   if(target){
    if(editor.current!==target){setError('Select the destination page and paste the image again.');return;}
    await addEditorImages(files,false,pasteFolder.enabled);
   }else{
    const opened=await importFiles(files,'',{},batch);
    if(pasteFolder.enabled)for(const doc of opened)if(doc.kind==='image')await captureImage({id:doc.id});
   }
  }).catch(error=>setError((error as Error).message));
  return pasteQueue.current;
 }
 async function pasteClipboardImage(){
  const target=editor.current;
  try{
   if(!navigator.clipboard?.read)throw Error('Clipboard access is unavailable here. Close the menu and press Ctrl+V to paste an image.');
   const items=await navigator.clipboard.read(),files:File[]=[];
   for(const item of items){const type=item.types.find(value=>value.startsWith('image/'));if(type){const blob=await item.getType(type);files.push(new File([blob],'Clipboard.'+(type==='image/jpeg'?'jpg':type.split('/')[1]),{type}));}}
   if(!files.length)throw Error('No image was found on the clipboard. Copy an image or screenshot, then press Ctrl+V.');
   if(!target||editor.current!==target)throw Error('Select the destination page and paste the image again.');
   await pasteImages(files,target);
  }catch(error){setError((error as Error).name==='NotAllowedError'?'Clipboard access was not allowed. Close the menu and press Ctrl+V to paste the image.':(error as Error).message);}
 }
 async function addEditorImages(files:File[],replace=false,capture=false){
  const target=editor.current;
  if(!target)return;
  await run('Adding image...',async()=>{
   for(const [index,file] of files.entries()){
    if(editor.current!==target)throw Error('Select the destination page and paste or add the image again.');
    const form=new FormData();form.append('file',file);
    const asset=await api('/assets',form);
    if(editor.current!==target)throw Error('Select the destination page and paste or add the image again.');
    await target.addImage(asset,replace&&index===0);
    setStatus(files.length===1?'Image added to page':'Images added to page');
    if(capture)await captureImage({assetId:asset.id,name:asset.name});
    if(asset.warnings?.length)notify({tone:'info',title:'Image added',message:asset.warnings.join(' ')});
   }
  });
 }
 useEffect(()=>{
  const paste=(event:ClipboardEvent)=>{
   const target=event.target;
   if(event.defaultPrevented||!connected||stopped||document.querySelector('dialog[open]')||
    (target instanceof Element&&target.closest('input,textarea,select,[contenteditable]:not([contenteditable="false"])')))return;
   if(!event.clipboardData)return;
   const images=clipboardImages(event.clipboardData);
   if(!images.length){
    if(editing)return;
    const capture=captureMarkdown(event.clipboardData);
    if(capture.text){event.preventDefault();addPaste(capture.text,capture.formatted);}
    return;
   }
   event.preventDefault();
   void pasteImages(images,editing?editor.current:null);
  };
  window.addEventListener('paste',paste);
  return()=>window.removeEventListener('paste',paste);
 });

 function undo(redo=false){if(!active)return;setSelected(null);setSelectedId('');setHistories(prev=>{const h=prev[active.id]||emptyHistory();if(redo){if(!h.future.length)return prev;return {...prev,[active.id]:{past:[...h.past,h.present],present:h.future[0],future:h.future.slice(1)}};}if(!h.past.length)return prev;return {...prev,[active.id]:{past:h.past.slice(0,-1),present:h.past[h.past.length-1],future:[h.present,...h.future]}};});setVersion(v=>v+1);}
 useEffect(()=>{const handler=(e:KeyboardEvent)=>{const target=e.target as HTMLElement;if(document.querySelector('dialog[open]')||target.closest?.('input,textarea,select,[contenteditable]:not([contenteditable="false"])'))return;if(editing&&(e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='z'){e.preventDefault();undo(e.shiftKey);}if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='o'){e.preventDefault();void chooseFiles();}};window.addEventListener('keydown',handler);return()=>window.removeEventListener('keydown',handler);},[active?.id,editing]);
 useEffect(()=>{
  function newDraft(event:KeyboardEvent){
   if((event.ctrlKey||event.metaKey)&&!event.altKey&&!event.shiftKey&&event.key.toLowerCase()==='n'&&!event.repeat&&connected&&!stopped&&!document.querySelector('dialog[open]')){
    event.preventDefault();addPaste();
   }
  }
  window.addEventListener('keydown',newDraft);
  return()=>window.removeEventListener('keydown',newDraft);
 });
 function openNewWindow(doc:Doc,drag=false){
  if(sourceDraftsRef.current[doc.id]){setError('Update the PDF preview before opening pending text changes in another window.');return;}
  void run('Opening new window?',async()=>{
   const state:WindowState={reading:localStorage.getItem('pdfstudio.read.'+(doc.fingerprint||doc.name+':'+doc.size)),history:histories[doc.id]||emptyHistory(),cards:cards.filter(card=>card.id===doc.id),page:active?.id===doc.id?page:1,mode:active?.id===doc.id?mode:'Read',profile:profileMeta[doc.id]};
   const result=await api<{opened:boolean}>('/windows/new',{id:doc.id,state,drag});
   if(result.opened)setStatus('Opening '+doc.name+' in a new window ? this copy stays open');
  });
 }
 function saveImage(image:{id:string}|{assetId:string;name:string}){void run('Preparing PNG for saving...',async()=>saveResult(await api<Artifact>('/export/image',image)));}
 function saveDocument(doc:Doc){if(sourceDraftsRef.current[doc.id]){setError('Update the PDF preview before saving pending text or layout changes.');return;}void run('Preparing PDF for saving…',async()=>saveResult(await api('/export/original',{id:doc.id}),doc.id));}
 async function requestSave(a:Artifact){
  if(closeBatch.current)return;
  if(savingRef.current){notify({id:'save-'+a.id,tone:'info',title:'Your result is ready',message:a.name,action:{label:'Save As…',onClick:()=>{void requestSave(a);}},download:a});return;}
  savingRef.current=true;setSaving(true);setLastArtifact(a);
  const id='save-'+a.id;
  try{
   const result=await nativeSave(a);
   if(result.cancelled)notify({id,tone:'info',title:'Save canceled',message:a.name+' is still available.',action:{label:'Save As…',onClick:()=>{void requestSave(a);}},download:a});
   else{const snapshot=savedContent.current.get(a);if(snapshot&&preparedEdits.current.get(snapshot.id)===snapshot.generation)preparedEdits.current.delete(snapshot.id);setStatus('Saved '+result.name);notify({id,tone:'success',title:'PDF Studio saved your file',message:result.name});}
  }catch(e){notify({id,tone:'error',title:'Couldn’t save your file',message:(e as Error).message,action:{label:'Retry Save As…',onClick:()=>{void requestSave(a);}},download:a});}
  finally{savingRef.current=false;setSaving(false);}
 }
 function saveResult(a:Artifact,documentId?:string){
  const generation=documentId&&preparedEdits.current.get(documentId);
  if(documentId&&generation)savedContent.current.set(a,{id:documentId,generation});
  setLastArtifact(a);setStatus('Result ready · '+a.name);void requestSave(a);}
 function refreshProfiles(){void api('/profiles').then(r=>setProfiles(r.profiles)).catch(e=>setError(e.message));}
 function loadProfile(profile:Profile,doc:Doc){if(!docs.some(d=>d.id===doc.id))addDocument(doc);else selectDocument(doc);setProfileMeta(p=>({...p,[doc.id]:profile}));setHistories(p=>({...p,[doc.id]:{...emptyHistory(),present:profile.objects}}));setSelected(null);setSelectedId('');setVersion(v=>v+1);setMode('Templates');setPage(1);setStatus('Profile opened · review bindings before generating');}
 async function exportEdits(previewOnly=false){if(!active)return;await run(previewOnly?'Rendering edited PDF preview…':'Applying changes to a new PDF…',async()=>{const result=await api<Artifact>('/export/edit',{id:active.id,objects});if(previewOnly)setPreview({...active,id:result.id,url:result.url,name:'Preview - '+active.name});else saveResult(result,active.id);});}
 const modeRequest=useRef(0);
 async function switchMode(next:Mode){selectionRevision.current++;const request=++modeRequest.current;try{if(next!=='Read'){for(const doc of (next==='Organize'?docs:active?[active]:[])){if(request!==modeRequest.current)return;if(doc.pages.length)await api('/documents/'+doc.id+'/working-copy',{});}}if(request!==modeRequest.current)return;if(next!=='Read'&&activeHtml){desiredHtml.current=null;setHtml(state=>({...state,activeId:null}));htmlCommand('hide');}if(next!=='Read'&&currentPaste)clearPasteSelection();setMode(next);setSelected(null);setSelectedId('');setTool('select');}catch(error){if(request===modeRequest.current)setError((error as Error).message);}}
 function chooseEditorTool(next:EditorTool){setTool(next);if(['pencil','rect','redact','cover'].includes(next)){setSelected(null);setSelectedId('');}if(next==='redact')setDefaults(value=>({...value,color:'#000000',opacity:1}));}
 function removeImportRow(key:string){
  setImportRows(items=>items.filter(row=>row.key!==key));
  const batch=key.slice(0,key.lastIndexOf('-'));
  if(!importRows.some(row=>row.key!==key&&row.key.startsWith(batch+'-')))dismissNotice('import-'+batch);
 }
 function retryImport(row:ImportRow,pass=''){
  const problem=importProblem(docsRef.current.length+pasteDrafts.length,1,maxFiles,importing.current);
  if(problem){setError(problem);return;}
  if(row.remember&&row.code==='open-as-text'){const ext=row.file.name.match(/\.[^.]+$/)?.[0].toLowerCase();if(ext){const next={...textDefaults,[ext]:row.encoding||'cp1252'};setTextDefaults(next);localStorage.setItem('pdfstudio.textDefaults',JSON.stringify(next));}}
  removeImportRow(row.key);void importFiles([row.file],pass,row.code==='open-as-text'?{forceText:true,encoding:row.encoding||'cp1252'}:{});
 }
 useEffect(()=>{
  const track=(event:Event)=>{
   const {id,pending}=(event as CustomEvent<{id:string;pending:boolean}>).detail;
   if(pending)commentWrites.current.add(id);else commentWrites.current.delete(id);
   setCommentWriting(commentWrites.current.size>0);
  };
  window.addEventListener('pdfstudio:comment-write',track);
  return ()=>window.removeEventListener('pdfstudio:comment-write',track);
 },[]);
 function bulkDirtyNames(){
  const order=new Map(docs.map((doc,index)=>[doc.id,index]));
  const changed=new Set<string>();
  // The Organize board can hold duplicate cards, omit a document, or reorder pages/files.
  for(const [index,card] of cards.entries()){
   const doc=docs.find(item=>item.id===card.id);
   if(!doc)continue;
   if(card.memo||Object.values(card.rotations).some(value=>value%360!==0)||card.pages.length!==doc.pages.length||card.pages.some((page,i)=>page!==i+1))changed.add(card.id);
   for(const previous of cards.slice(0,index))if((order.get(previous.id)??-1)>(order.get(card.id)??-1)){changed.add(previous.id);changed.add(card.id);}
  }
  return docs.filter(doc=>dirtyDocument(doc.id)||preparedEdits.current.has(doc.id)||changed.has(doc.id)||cards.filter(card=>card.id===doc.id).length!==1)
   .map(doc=>doc.name).concat(pasteDrafts.filter(d=>d.text!==d.savedText).map(d=>d.name));
 }
 function finishBulk(){closeBatch.current=null;setBulkPhase('idle');}
 function removeBulkDocuments(ids:string[]){
  const docIds=new Set(ids);
  for(const id of docIds){textPositions.current.delete(id);preparedEdits.current.delete(id);}
  const remaining=docsRef.current.filter(doc=>!docIds.has(doc.id));
  docsRef.current=remaining;setDocs(remaining);
  setCards(items=>items.filter(item=>!docIds.has(item.id)));
  setHistories(items=>Object.fromEntries(Object.entries(items).filter(([id])=>!docIds.has(id))));
  setSourceDrafts(items=>Object.fromEntries(Object.entries(items).filter(([id])=>!docIds.has(id))));
  setProfileMeta(items=>Object.fromEntries(Object.entries(items).filter(([id])=>!docIds.has(id))));
  if(!activeRef.current||docIds.has(activeRef.current))setActiveId(remaining[0]?.id||'');
  setPage(1);setSelected(null);setSelectedId('');setData(null);setPreview(null);
  setLastArtifact(null);setNotices([]);setPrepareDecision(null);setCloseDoc(null);
 }
 function removeBulkDrafts(batch:CloseBatch){
  const draftIds=new Set(batch.drafts);
  for(const id of draftIds)textPositions.current.delete(id);
  setPasteDrafts(items=>items.filter(item=>!draftIds.has(item.id)));
  if(draftIds.has(pasteSelection.current))clearPasteSelection();
  setImportRows(items=>items.filter(row=>!batch.failedRows.includes(row.key)));
  setSourceCancel(null);setImportCancel(null);setPassword('');setPasswordRetry(null);
  setPasteClose(null);setTool('select');setReaderFocus(false);setMode('Read');setVersion(value=>value+1);
 }
 async function commitBulk(batch:CloseBatch){
  if(closeBatch.current!==batch||batch.committing)return;
  batch.committing=true;setBulkPhase('closing');
  let backendClosed=false;
  try{
   if(batch.docs.length){await api('/documents/close-all',{ids:batch.docs});backendClosed=true;}
   if(batch.html.length)await htmlCloseBatch(window.chrome?.webview,'commit',batch.html,batch.nativeDirty.map(item=>item.key));
   removeBulkDocuments(batch.docs);removeBulkDrafts(batch);setStatus('Closed all files');
  }catch(error){
   if(backendClosed){removeBulkDocuments(batch.docs);setMode('Read');}
   setError((backendClosed?'Closed the PDF and source documents. Review the remaining files. ':'')+(error as Error).message);
  }finally{finishBulk();}
 }
 async function requestBulkClose(){
  if(closeBatch.current||!connected||busyRef.current||importing.current||chooserPending.current||nativeDrops.current.size>0||savingRef.current||pasteSavingRef.current||commentWrites.current.size)return;
  const batch:CloseBatch={docs:docsRef.current.map(doc=>doc.id),drafts:pasteDrafts.map(doc=>doc.id),html:html.documents.map(doc=>doc.id),failedRows:importRows.map(row=>row.key),nativeDirty:[],names:bulkDirtyNames()};
  if(!batch.docs.length&&!batch.drafts.length&&!batch.html.length&&!batch.failedRows.length)return;
  closeBatch.current=batch;setBulkPhase('checking');modeRequest.current++;selectionRevision.current++;
  try{
   if(batch.html.length){
    const result=await htmlCloseBatch(window.chrome?.webview,'inspect',batch.html);
    batch.nativeDirty=result.dirty;
    for(const item of result.dirty){
     const file=html.documents.find(doc=>doc.id===item.id)?.name||item.name;
     batch.names.push(file===item.name?file:file+' ('+item.name+')');
    }
   }
   if(batch.names.length)setBulkPhase('review');
   else await commitBulk(batch);
  }catch(error){finishBulk();setError((error as Error).message);}
 }
 function requestCloseDocument(doc:Doc){if(dirtyDocument(doc.id)&&preferencesRef.current.confirmCloseDocument){setRememberClose(false);setCloseDoc(doc);}else void closeDocument(doc);}
 async function closeDocument(doc:Doc,remember=false){
  await run('Closing document…',async()=>{
   if(remember)await updatePreferences({confirmCloseDocument:false});
   await api('/documents/'+doc.id,undefined,'DELETE');
   textPositions.current.delete(doc.id);preparedEdits.current.delete(doc.id);
   docsRef.current=docsRef.current.filter(item=>item.id!==doc.id);setDocs(docsRef.current);
   setCards(items=>items.filter(card=>card.id!==doc.id));
   setHistories(items=>{const copy={...items};delete copy[doc.id];return copy;});
   if(activeRef.current===doc.id){setActiveId(docsRef.current[0]?.id||'');setPage(1);setSelected(null);setSelectedId('');}
   changeSourceDraft(doc.id,undefined);setCloseDoc(null);setStatus('Closed '+doc.name);
  });
 }
 function prepareDocument(doc:Doc,draft?:SourceDraft,confirmed=false){
  if(preparingId||busyRef.current){notify({tone:'info',title:'A preview is already preparing',message:'You can continue reading while it finishes.',duration:6000});return;}
  const arranged=cards.some(card=>card.id===doc.id&&(card.pages.length!==doc.pages.length||card.pages.some((page,i)=>page!==i+1)||Object.keys(card.rotations).length>0));
  if(!confirmed&&preferencesRef.current.confirmRefreshPdf&&(histories[doc.id]?.present.length||arranged)){setRememberRefresh(false);setPrepareDecision({doc,draft});return;}
  setPreparingId(doc.id);
  void run('Preparing PDF preview…',async()=>{
   setPreparingId(doc.id);
   let jobUrl='';
   try{
    const job=await api('/documents/'+doc.id+'/prepare',{content:doc.sourceKind==='html'?undefined:draft?.content,options:draft?.options});
    jobUrl='/source-jobs/'+job.id;setSourceCancel({url:jobUrl,label:'Cancel preparation'});
    let state:{done:boolean;error?:string;document:Doc;cancelled?:boolean};
    do{state=await api('/source-jobs/'+job.id);if(!state.done)await new Promise(resolve=>setTimeout(resolve,400));}while(!state.done);
    if(state.cancelled||cancelledJobs.current.has(jobUrl)){notify({tone:'info',title:'PDF preparation cancelled',message:'Your text draft and previous preview are preserved.',duration:6000});return;}
    if(state.error)throw Error(state.error);
    setSourceCancel(null);
    const prepared=await api<Doc>('/source-jobs/'+job.id+'/commit',{});
    if(draft)preparedEdits.current.set(doc.id,Symbol());
    docsRef.current=docsRef.current.map(item=>item.id===doc.id?prepared:item);setDocs(docsRef.current);
    setCards(items=>items.map(card=>card.id===doc.id?{...card,key:crypto.randomUUID(),pages:prepared.pages.map(page=>page.number),rotations:{}}:card));
    setHistories(items=>{const next={...items};delete next[doc.id];return next;});changeSourceDraft(doc.id,undefined);
    if(activeRef.current===doc.id){setPage(1);setSelected(null);setSelectedId('');}
    dismissNotice('prepare-'+doc.id);notify({tone:'success',title:'PDF preview ready',message:prepared.name});
   }catch(error){notify({id:'prepare-'+doc.id,tone:'error',title:'Couldn’t prepare PDF preview',message:(error as Error).message,action:{label:'Retry',onClick:()=>{const current=docsRef.current.find(item=>item.id===doc.id);if(current)prepareRef.current(current,sourceDraftsRef.current[doc.id]);}}});}
   finally{setPreparingId('');setSourceCancel(null);if(jobUrl)cancelledJobs.current.delete(jobUrl);}
  });
 }
 prepareRef.current=prepareDocument;
 async function confirmRefresh(){if(!prepareDecision)return;try{if(rememberRefresh)await updatePreferences({confirmRefreshPdf:false});const request=prepareDecision;setPrepareDecision(null);prepareDocument(request.doc,request.draft,true);}catch(error){setError((error as Error).message);}}
 const cancelAction=saving?null:busy?sourceCancel:importProgress?importCancel:null;
 function activateHtml(id:string){
  desiredHtml.current=id;clearPasteSelection();setMode('Read');setReaderFocus(false);
  setHtml(state=>({...state,activeId:id}));htmlCommand('select',id);
 }
 function selectHtmlDocument(id:string){selectionRevision.current++;activateHtml(id);}
 function activateDocument(doc:Doc){
  desiredHtml.current=null;clearPasteSelection();if(nativeSelection.current)htmlCommand('hide');
  setHtml(state=>state.activeId?{...state,activeId:null}:state);
  setActiveId(doc.id);setPage(1);setSelected(null);setSelectedId('');
 }
 function selectDocument(doc:Doc){selectionRevision.current++;activateDocument(doc);}
 const [tabOrder,setTabOrder]=useState<string[]>([]);
 const attachments=[...docs.map(doc=>({type:'document' as const,doc})),...html.documents.map(doc=>({type:'html' as const,doc})),...pasteDrafts.map(doc=>({type:'draft' as const,doc}))];
 const unranked={sequence:0,index:0};
 attachments.sort((a,b)=>rankDifference(ranks.current.get(b.doc.id)||unranked,ranks.current.get(a.doc.id)||unranked));

 // Keep newly arriving documents in their attachment slots, including late batch results.
 const byId=new Map(attachments.map(row=>[row.doc.id,row]));
 const ordered=tabOrder.filter(id=>byId.has(id));
 const pinned=new Set(ordered);
 let nextOrdered=0;
 const lane=attachments.map(row=>pinned.has(row.doc.id)?byId.get(ordered[nextOrdered++])!:row);
 function moveFile(id:string,targetId:string,after:boolean){
  if(id===targetId)return;
  const ids=lane.map(row=>row.doc.id).filter(key=>key!==id);
  const target=ids.indexOf(targetId);
  if(target<0||!byId.has(id))return;
  ids.splice(target+Number(after),0,id);
  setTabOrder(ids);
 }

 const previousOpen=useRef(new Set<string>());
 useEffect(()=>{
  const surviving=new Set([...docs,...html.documents,...pasteDrafts].map(doc=>doc.id));
  for(const id of previousOpen.current)if(!surviving.has(id))ranks.current.delete(id);
  previousOpen.current=surviving;
 },[docs,html.documents,pasteDrafts]);
 const selectedFileId=activeHtml?.id||currentPaste?.id||active?.id;
 const fileActionsBusy=!!busy||!!importProgress;
 const fileTabs:FileTab[]=lane.map(row=>{
  const {id,name}=row.doc;
  if(row.type==='document'){
   const doc=row.doc;
   const canOpenWindow=newWindow&&!!doc.pages.length&&!fileActionsBusy;
   const close=()=>requestCloseDocument(doc);
   return {id,name,onSelect:()=>{
    if(active?.id===id&&!activeHtml){selectionRevision.current++;return;}
    selectDocument(doc);
    if(editing&&(!doc.pages.length||sourceDrafts[doc.id]||preparingId===id))setMode('Read');
   },onDragOut:canOpenWindow?()=>openNewWindow(doc,true):undefined,onClose:fileActionsBusy?undefined:close,
    actions:[
     ...(doc.kind==='image'?[{label:'Save image as PNG…',disabled:fileActionsBusy||saving,run:()=>saveImage({id})},{label:'Paste folder settings…',run:()=>setSettingsOpen(true)}]:[]),
     {label:'Open in new window',disabled:!canOpenWindow,run:()=>openNewWindow(doc)},
     {label:'Save as PDF…',disabled:fileActionsBusy||saving||!doc.pages.length||preparingId===id||!!sourceDrafts[id],run:()=>saveDocument(doc)},
     {label:'Close file',disabled:fileActionsBusy,run:close},
    ]};
  }
  if(row.type==='html'){
   const close=()=>htmlCommand('close',id);
   return {id,name,onSelect:()=>selectHtmlDocument(id),onClose:close,actions:[{label:'Close file',run:close}]};
  }
  const draft=row.doc,close=()=>closePaste(draft);
  return {id,name,onSelect:()=>selectPaste(id),onClose:close,actions:[
   {label:'Save text…',disabled:pasteSaving,run:()=>void savePaste(draft)},
   {label:'Close file',run:close},
  ]};
 });
 // Closing the last local document can leave a native file or a pasted draft open.
 useLayoutEffect(()=>{
  if(mode==='Read'&&!selectedFileId&&bulkPhase==='idle'&&!nativePending.current&&fileTabs.length){
   fileTabs[0].onSelect();
   focusFile(fileTabs[0].id);
  }
 });
 const closeAllDisabled=!connected||bulkPhase!=='idle'||fileActionsBusy||saving||pasteSaving||choosingFiles||commentWriting||!(fileTabs.length+importRows.length);
 return <div className={'studio'+(readerFocus?' reading-focus':'')+(feedbackOpen?' feedback-open':'')}>
 <header className="app-header" inert={readerFocus||bulkPhase!=='idle'}><div className="brand"><BrandLogo className="brand-mark"/><div><h1>PDF Studio</h1></div></div><div className="header-actions">{lastArtifact&&<button disabled={saving} onClick={()=>void requestSave(lastArtifact)}><Download size={16}/>Save last result…</button>}<button ref={settingsButton} className="icon ghost" aria-label="Settings" disabled={!connected} onClick={()=>setSettingsOpen(true)}><Settings size={18} aria-hidden="true"/></button><button disabled={!connected} onClick={()=>addPaste()}>Paste text</button><button className="primary" disabled={!connected} onClick={()=>void chooseFiles()}><Plus size={17}/>Add files</button></div></header>
 <nav inert={readerFocus||bulkPhase!=='idle'} className="main-nav" aria-label="PDF workflows">{modes.map(item=><button key={item.name} aria-current={mode===item.name?'page':undefined} disabled={item.name==='Edit / Fill'&&(!!activeHtml||!active?.pages.length||preparingId===active.id||!!sourceDrafts[active.id])} onClick={()=>switchMode(item.name)}><item.icon size={17}/>{item.name}</button>)}
 </nav>
 <div className="open-files-controls" hidden={readerFocus} inert={readerFocus||bulkPhase!=='idle'}>
  <FileStrip onMove={moveFile} items={fileTabs} activeId={selectedFileId} onAdd={()=>addPaste()} addDisabled={!connected} onCloseAll={()=>void requestBulkClose()} closeAllDisabled={closeAllDisabled} readerControls={readerActionsRow?{visible:readerControlsVisible,onChange:setReaderControlsVisible}:undefined} onMenuChange={setFileMenuOpen}/>
  {importRows.length>0&&<div className="pending-files" aria-label="File import status" role="region">{importRows.map(row=>{const locked=/password/i.test(row.error||'')&&/\.pdf$/i.test(row.file.name),asText=row.code==='open-as-text',failed=row.phase==='error';return <div className={'source pending-source '+(failed?'source-failed':'')} key={row.key}>
  <div className="pending-file-heading">{failed?(locked?<LockKeyhole size={17} aria-hidden="true"/>:<AlertCircle size={17} aria-hidden="true"/>):<Loader2 size={17} className="spin" aria-hidden="true"/>}<span>{row.file.name}<small>{asText?'Text format needs a choice':locked?'Password required':failed?'Couldn’t open':row.phase==='converting'?'Preparing preview…':row.phase==='opening'?'Opening…':row.phase==='uploading'?'Adding…':'Queued'}</small></span></div>
  {asText&&<div className="text-fallback-options"><label>Text encoding<select aria-label={'Text encoding for '+row.file.name} value={row.encoding||'cp1252'} onChange={e=>setImportRows(items=>items.map(item=>item.key===row.key?{...item,encoding:e.target.value}:item))}><option value="cp1252">Western text</option><option value="cp874">Thai (Windows)</option><option value="utf-8">UTF-8</option><option value="utf-16">UTF-16</option></select></label><label className="check"><input type="checkbox" checked={!!row.remember} onChange={e=>setImportRows(items=>items.map(item=>item.key===row.key?{...item,remember:e.target.checked}:item))}/>Remember this extension</label></div>}
  {failed&&<div className="pending-file-actions">{!row.error?.startsWith('Status unavailable')&&<button className="link" disabled={!!importProgress} onClick={()=>locked?setPasswordRetry(row):retryImport(row)}>{asText?'Open as text':locked?'Enter password':'Retry'}</button>}<button className="icon ghost" aria-label={'Dismiss '+row.file.name} onClick={()=>removeImportRow(row.key)}><X size={14} aria-hidden="true"/></button></div>}
 </div>;})}</div>}</div>
 <div className="application-body" inert={bulkPhase!=='idle'}><main className="workspace-layout" aria-label={mode+' workspace'}>
 <div id="file-workspace" role={selectedFileId?'tabpanel':undefined} aria-labelledby={selectedFileId?'file-tab-'+selectedFileId:undefined} className={'workspace'+(mode==='Read'&&selectedFileId?' document-workspace':'')}><Suspense fallback={<div className="empty" role="status">Loading workspace...</div>}>{activeHtml&&mode==='Read'?<HtmlWorkspacePane doc={activeHtml} hidden={!!(fileMenuOpen||settingsOpen||quitting||preview||passwordRetry||prepareDecision||closeDoc||pasteClose||bulkPhase!=='idle'||dragging||stopped)}/>:currentPaste&&mode==='Read'?<PasteReader key={currentPaste.id} draft={currentPaste} positions={positionsFor(currentPaste.id)} autoFocus={focusPaste.current===currentPaste.id} onChange={(patch,delta)=>updatePaste(currentPaste.id,patch,delta)} onSave={()=>void savePaste(currentPaste)} saving={pasteSaving}/>:mode==='Tools'?<Tools doc={active} docs={docs.map(doc=>({...doc,draftPending:!!sourceDrafts[doc.id]}))} onPrepare={doc=>prepareDocument(doc,sourceDrafts[doc.id])} onRead={doc=>{selectDocument(doc);setMode('Read');}} onImport={files=>importFiles(files)} onSave={saveResult} run={run}/>:!active?<Empty title="Open your documents"><p>Drop PDFs, images, Office documents, HTML, Markdown or text files here.</p><p>Use <strong>Add files</strong> at the top right, or press <strong>Ctrl+V</strong> to paste text or an image.</p><p className="muted">Your files are processed on this device.</p></Empty>:mode==='Read'?(active.sourceKind?<SourceReader readingControls={readingControls} key={active.id} doc={active} onPastedImages={pasteFolder.enabled?captureCommentImages:undefined} positions={positionsFor(active.id)} onSavePdf={()=>saveDocument(active)} saveDisabled={saving||preparingId===active.id||!!sourceDrafts[active.id]} draft={sourceDrafts[active.id]} onDraft={draft=>changeSourceDraft(active.id,draft)} onPrepare={draft=>prepareDocument(active,draft)} preparing={preparingId===active.id} onError={setError} onFocusChange={setReaderFocus}/>:<Reader readingControls={readingControls} key={active.id} doc={active} onPastedImages={pasteFolder.enabled?captureCommentImages:undefined} onSavePdf={()=>saveDocument(active)} saveDisabled={saving} onSaveImage={()=>saveImage({id:active.id})} focusAvailable onFocusChange={setReaderFocus}/>):mode==='Organize'?<Organize docs={docs.map(doc=>({...doc,draftPending:!!sourceDrafts[doc.id]}))} preparingId={preparingId} onPrepare={doc=>prepareDocument(doc,sourceDrafts[doc.id])} onRead={doc=>{selectDocument(doc);setMode('Read');}} cards={cards} setCards={setCards} active={active} onSave={saveResult} run={run}/>:<div className="editing-workspace"><div className="editing-toolbar"><div className="page-nav"><button className="icon" disabled={page<=1} aria-label="Previous editor page" onClick={()=>{setPage(n=>n-1);setSelected(null);setSelectedId('');}}><ChevronLeft size={17}/></button><label>Page <input type="number" min={1} max={active.pages.length} value={page} onChange={e=>{setPage(Math.min(active.pages.length,Math.max(1,+e.target.value||1)));setSelected(null);}}/> / {active.pages.length}</label><button className="icon" aria-label="Next editor page" disabled={page>=active.pages.length} onClick={()=>{setPage(n=>n+1);setSelected(null);setSelectedId('');}}><ChevronRight size={17}/></button></div><div className="actions"><button className="icon" aria-label="Undo edit" disabled={!history.past.length} onClick={()=>undo()}><Undo2 size={17}/></button><button className="icon" aria-label="Redo edit" disabled={!history.future.length} onClick={()=>undo(true)}><Redo2 size={17}/></button><button onClick={()=>exportEdits(true)}><Eye size={16}/>Preview</button>{mode!=='Templates'&&<button className="primary" onClick={()=>exportEdits(false)}><Download size={16}/>Save a copy</button>}</div></div><div className="mode-grid editor-mode"><section className="editor-panel"><Editor key={`${active.id}-${page}-${version}`} ref={editor} doc={active} page={page} objects={objects} tool={tool} defaults={defaults} selectedId={selectedId} onChange={sceneChange} onSelect={setSelected} onTool={chooseEditorTool} onColor={color=>{setDefaults(d=>({...d,color}));editor.current?.update({color});}} onError={setError} onPasteImage={()=>void pasteClipboardImage()} onSaveImage={(assetId,name)=>saveImage({assetId,name})} template={mode==='Templates'}/></section><aside className="inspector">{mode==='Templates'&&<><TemplateControls doc={active} objects={objects} profiles={profiles} profile={profileMeta[active.id]||{name:active.name.replace(/\.pdf$/i,'')+' profile',objects}} onProfile={profile=>setProfileMeta(p=>({...p,[active.id]:profile}))} onLoad={loadProfile} onRefresh={refreshProfiles} onData={setData} data={data} run={run} onSave={saveResult}/><hr/></>}<Inspector selected={selected} defaults={defaults} onDefaults={patch=>setDefaults(v=>({...v,...patch}))} onUpdate={patch=>editor.current?.update(patch)} template={mode==='Templates'} columns={data?.columns} tool={tool}/>{objects.length>0&&<><hr/><h3>Objects · {objects.length}</h3><div className="object-list">{objects.map(o=><button key={o.id} className={selected?.id===o.id?'selected':''} onClick={()=>{setPage(o.page);setSelectedId(o.id);}}><span>{o.name}</span><small>p{o.page} · {o.scope==='range'?o.range:o.scope}</small></button>)}</div></>}</aside></div></div>}</Suspense></div></main><FeedbackPanel open={feedbackOpen&&!readerFocus} config={feedbackConfig} onClose={closeFeedback} onConfigure={()=>setSettingsOpen(true)}/></div>
 <footer className="app-footer" inert={readerFocus}><span>{saving?'Choose a destination in Save As…':busy||importProgress?.title||status}</span><span id="recent-notification-actions"/><span className="app-version" title="PDF Studio version">PDF Studio{appVersion&&` · v${appVersion}`}</span></footer>
 <input ref={input} type="file" multiple hidden onChange={e=>{void importFiles(Array.from(e.target.files||[]));e.target.value='';}}/><input id="image-input" ref={imageInput} type="file" accept={imageAccept} hidden onChange={e=>{const file=e.target.files?.[0];if(file)void addEditorImages([file],!!(selected?.type==='image'&&!selected.assetId));e.target.value='';}}/>
 {dragging&&<div className="drop-overlay"><Files size={44}/><strong>Drop files to add them</strong><span>PDF, images, Office, HTML, Markdown and readable text</span></div>}
 {stopped&&<div className="stopped-overlay" role="status"><ShieldCheck size={32}/><h2>PDF Studio has stopped</h2><p>You can close this tab. Launch PDF Studio again when you need it.</p></div>}
 {bulkPhase==='review'&&closeBatch.current&&<Dialog title="Close all files?" onClose={finishBulk}><p>Closing these files will discard unsaved changes in this window.</p><ul className="bulk-unsaved-list">{closeBatch.current.names.map((name,i)=><li key={i}>{name}</li>)}</ul><div className="dialog-actions"><button onClick={finishBulk}>Keep files open</button><button className="primary" onClick={()=>{if(closeBatch.current)void commitBulk(closeBatch.current);}}>Discard changes and close all</button></div></Dialog>}
 {pasteClose&&<Dialog title="Save pasted text?" onClose={()=>{if(!pasteSaving)setPasteClose(null);}}><p>Save changes to {pasteDrafts.find(item=>item.id===pasteClose.id)?.name} before {pasteClose.quit?'quitting':'closing it'}?</p><div className="dialog-actions">
  <button disabled={pasteSaving} onClick={()=>setPasteClose(null)}>{pasteClose.quit?'Keep working':'Keep open'}</button>
  <button disabled={pasteSaving} onClick={()=>void decidePasteClose(false)}>Discard</button>
  <button className="primary" disabled={pasteSaving} onClick={()=>void decidePasteClose(true)}>Save as…</button></div></Dialog>}
 {quitting&&<Dialog title="Quit PDF Studio" onClose={()=>{if(!quitPending)setQuitting(false);}}><p>Save any results you want to keep before quitting. Temporary documents and unsaved edits will be cleared.</p><label className="check remember-choice"><input type="checkbox" checked={rememberQuit} disabled={quitPending} onChange={e=>setRememberQuit(e.target.checked)}/><span>Don’t show this quit reminder again<small>Future exits skip the general quit reminder. Unsaved pasted text has its own save prompt. You can restore this reminder in Settings.</small></span></label><div className="dialog-actions"><button disabled={quitPending} onClick={()=>setQuitting(false)}>Keep working</button><button className="primary" disabled={!connected||quitPending} onClick={()=>void quitApplication(rememberQuit)}>{quitPending?'Quitting…':'Quit PDF Studio'}</button></div></Dialog>}
 {settingsOpen&&<Dialog title="Settings" onClose={()=>{if(!preferenceSaving)setSettingsOpen(false);}}><h3>Paste folder</h3>
 <label className="check"><input type="checkbox" checked={pasteFolder.enabled} disabled={folderBusy} onChange={e=>void changePasteFolder(e.target.checked&&!pasteFolder.path?'choose':'enable',e.target.checked)}/>Save pasted images to folder</label>
 <p style={{overflowWrap:'anywhere'}}>{pasteFolder.path||'Choose where PNG copies will be saved.'}</p>
 <div className="actions"><button disabled={folderBusy} onClick={()=>void changePasteFolder('choose')}>Change folder</button><button disabled={folderBusy||!pasteFolder.path} onClick={()=>void changePasteFolder('open')}>Open folder</button></div>
 <p className="muted">Studio remembers this folder. Automatic saving starts off in each new window.</p><hr/><h3>Appearance</h3><button aria-label={theme==='light'?'Use dark appearance':'Use light appearance'} onClick={()=>setTheme(t=>t==='light'?'dark':'light')}>{theme==='light'?<Moon size={19}/>:<Sun size={19}/>} {theme==='light'?'Use dark appearance':'Use light appearance'}</button><hr/><section className="feedback-settings-entry"><h3>Feedback</h3><p>Share an idea, report a problem or tell us what works well.</p><button onClick={()=>{setSettingsOpen(false);setFeedbackOpen(true);}}><MessageSquare size={16} aria-hidden="true"/>Share feedback</button><FeedbackSettings config={feedbackConfig} onChange={setFeedbackConfig}/></section><hr/><UpdateSettings/>
 {window.pdfStudioTrayAvailable&&<><hr/><h3>Closing the last window</h3>
 <label className="check"><input type="checkbox" checked={preferences.keepReadyInTray} disabled={preferenceSaving} onChange={e=>void changePreference({keepReadyInTray:e.target.checked})}/>Keep PDF Studio ready in the tray when I close the last window</label></>}
 <hr/><h3>Confirmation reminders</h3><p>Choose when PDF Studio asks before clearing temporary work. These preferences stay on this device.</p><fieldset className="confirmation-settings" disabled={preferenceSaving}>{([{key:'confirmQuit',label:'Ask before quitting',hint:'Unsaved pasted text has its own save prompt.'},{key:'confirmCloseDocument',label:'Ask before discarding document edits',hint:'Applies to imported documents. Unsaved pasted text has its own save prompt.'},{key:'confirmRefreshPdf',label:'Ask before resetting PDF edits during refresh',hint:'When off, refreshing resets annotations, page selections and rotations immediately.'}] as const).map(item=><label className="check remember-choice" key={item.key}><input type="checkbox" checked={preferences[item.key]} onChange={e=>void changePreference({[item.key]:e.target.checked})}/><span>{item.label}<small>{item.hint}</small></span></label>)}</fieldset><div className="dialog-actions"><button aria-label="Quit PDF Studio" disabled={!connected||quitPending} onClick={()=>{setSettingsOpen(false);requestQuit();}}><Power size={18}/>Exit PDF Studio</button><button disabled={preferenceSaving} onClick={()=>void changePreference(defaultConfirmations)}>Restore all reminders</button><button className="primary" disabled={preferenceSaving} onClick={()=>setSettingsOpen(false)}>Done</button></div></Dialog>}
 <Notifications notices={notices} onDismiss={dismissNotice} progress={saving?{title:'Choose a destination in Save As…'}:busy?{title:cancelAction?.cancelling?'Cancelling…':busy}:importProgress?{...importProgress,title:cancelAction?.cancelling?'Cancelling…':importProgress.title,elapsed}:null} cancel={cancelAction?{label:cancelAction.cancelling?'Cancelling…':cancelAction.label,disabled:!!cancelAction.cancelling,onClick:()=>void cancelCurrentOperation()}:undefined}/>
 {preview&&<Dialog title="Export preview" wide onClose={()=>setPreview(null)}><Suspense fallback={<p role="status">Loading preview...</p>}><Reader doc={preview}/></Suspense></Dialog>}
 {passwordRetry&&<Dialog title="Password-protected PDF" onClose={()=>{dismissPassword();}}><p>Enter the password for {passwordRetry.file.name}.</p><Field label="PDF password"><input type="password" autoComplete="off" value={password} onChange={e=>setPassword(e.target.value)}/></Field><div className="dialog-actions"><button onClick={()=>{dismissPassword();}}>Cancel</button><button className="primary" onClick={()=>{const row=passwordRetry,pass=password;dismissPassword();retryImport(row,pass);}}>Open PDF</button></div></Dialog>}
 {prepareDecision&&<Dialog title="Refresh PDF preview" onClose={()=>{if(!preferenceSaving)setPrepareDecision(null);}}><p>Refreshing {prepareDecision.doc.name} will reset its PDF annotations, page selections and rotations. The text draft and original file are preserved.</p><label className="check remember-choice"><input type="checkbox" disabled={preferenceSaving} checked={rememberRefresh} onChange={e=>setRememberRefresh(e.target.checked)}/><span>Don’t ask again before resetting PDF edits<small>This applies only to PDF preview refreshes. Restore the reminder in Settings.</small></span></label><div className="dialog-actions"><button disabled={preferenceSaving} onClick={()=>setPrepareDecision(null)}>Keep current preview</button><button className="primary" disabled={preferenceSaving} onClick={()=>void confirmRefresh()}>Refresh preview</button></div></Dialog>}
 {closeDoc&&<Dialog title="Close document" onClose={()=>{if(!preferenceSaving)setCloseDoc(null);}}><p>Close {closeDoc.name}? Unsaved edits in this workspace will be discarded. Saved profiles and source files are preserved.</p><label className="check remember-choice"><input type="checkbox" disabled={preferenceSaving} checked={rememberClose} onChange={e=>setRememberClose(e.target.checked)}/><span>Don’t ask again before discarding document edits<small>This applies only to closing documents. Restore the reminder in Settings.</small></span></label><div className="dialog-actions"><button disabled={preferenceSaving} onClick={()=>setCloseDoc(null)}>Keep open</button><button className="primary" disabled={preferenceSaving} onClick={()=>void closeDocument(closeDoc,rememberClose)}>Discard edits &amp; close</button></div></Dialog>}
 </div>;
}
