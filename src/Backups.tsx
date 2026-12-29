import {useEffect,useState} from "react";
import {invoke,isTauri} from "@tauri-apps/api/core";
import {DatabaseBackup,ShieldCheck,RotateCcw} from "lucide-react";
import PagedTable from "./PagedTable";
import "./backup.css";

type Copy={id:string;bytes:number};
type Result={local:string;folder:string;files:Copy[];warning?:string;note?:string;safety?:string};
const dateLabel=(id:string)=>id.slice(9,19)+" "+id.slice(20,28).replace(/-/g,":");
const kind=(id:string)=>id.endsWith("_weekly.sqlite3")?"Weekly":id.endsWith("_daily.sqlite3")?"Daily":id.endsWith("_manual.sqlite3")?"Manual":"Before restore";

export default function Backups({uid,version,busy,setBusy,onSuccess}:{
  uid:string; onSuccess:()=>void; version:number;busy:boolean;setBusy:(value:boolean)=>void
}){
  const [info,show]=useState<Result>();
  const [password,enter]=useState("");
  const [folder,change]=useState("");
  const [error,fail]=useState("");
  const [selected,select]=useState("");
  const [working,mark]=useState("");
  async function run(action:string,value=""){
    if(!isTauri()||busy||working)return;
    if(action==="restore"&&!confirm("Replace the current academy data with "+value+"? This signs you out and pauses automatic WhatsApp messages."))return;
    mark(action);fail("");
    if(action!=="list")setBusy(true);
    try{
      const result=await invoke<Result>("manage_backups",{action,uid,password:action==="list"?"":password,value,expected:version});
      if(result.safety){
        alert("Restore complete. Safety copy saved to "+result.safety+". Sign in with a password from the backup and generate a new administrator recovery code. Review WhatsApp settings before enabling automatic messages.");
        window.location.reload();
        return;
      }
      if(action!=="list")onSuccess();
      show(result);change(result.folder===result.local?"":result.folder);select("");
    }catch(e){fail(String(e))}
    finally{enter("");mark("");if(action!=="list")setBusy(false)}
  }
  useEffect(()=>{void run("list")},[]);
  if(!isTauri())return <p>Open the Windows desktop app to manage database backups.</p>;
  const disabled=busy||!!working;
  const locked=disabled||!password;
  const latest=info?.files[0];
  return <div className="backups">
    <div className="backup-banner">
      <DatabaseBackup size={32}/>
      <div><strong>{latest?"Latest copy · "+dateLabel(latest.id):info?"No backups found":"Checking backups..."}</strong>
      <p>Automatic backups run on the first launch after seven days. The default folder keeps the latest 30 weekly copies. Manual and safety copies are kept until you remove them.</p></div>
      <button disabled={disabled} onClick={()=>run("list")}>Refresh</button>
    </div>
    {info?.warning&&<p role="alert">Backup warning · {info.warning}</p>}
    {error&&<p role="alert">{error}</p>}
    <div role="status">{working?"Please wait while the app checks your database...":!error&&info?.note}</div>
    {info&&<>
      <div className="backup-actions">
        <label>Administrator password<input type="password" value={password} disabled={disabled} autoComplete="off" onChange={e=>enter(e.target.value)}/></label>
        <button className="main" disabled={locked||!info.folder} onClick={()=>run("create")}><ShieldCheck size={16}/> Create backup</button>
      </div>
      <details><summary>Change backup folder</summary>
        <p>Choose an existing protected folder by entering its full path. Leave blank to return to the default folder. Changing folders creates a verified copy and leaves previous files in place.</p>
        <div className="backup-actions"><label>Folder path<input value={folder} disabled={disabled} onChange={e=>change(e.target.value)}/></label>
        <button disabled={locked} onClick={()=>run("folder",folder)}>Save folder</button></div>
        <p>Default and safety copies · {info.local}</p>
        <p>Files contain private academy data. Keep a separate protected copy off this computer. Custom folders have no automatic cleanup.</p>
      </details>
      <h2>Backup history</h2>
      <p>{info.folder ? (info.folder===info.local ? "Default folder for this Windows account" : "Custom folder") : "Folder unavailable"}<br/>{info.folder}</p>
      <PagedTable headers={["Created","Type","Size","Actions"]} rows={info.files}
        cells={item=>[dateLabel(item.id),kind(item.id),(item.bytes/1048576).toFixed(2)+" MB",
          <button disabled={disabled} onClick={()=>{select(item.id);fail("")}}><RotateCcw size={14}/> Restore</button>]}/>
      {selected&&<div className="backup-confirm">
        <strong>Restore {selected}?</strong>
        <p>This replaces all records, users and settings. A verified safety copy is made first. You will need an account from the selected backup. Automatic WhatsApp delivery will pause and pending messages will be skipped.</p>
        <p>Close any other copies of Vardhana. Enter your current administrator password above to continue.</p>
        <button className="danger" disabled={locked} onClick={()=>run("restore",selected)}>Confirm restore</button>
        <button disabled={disabled} onClick={()=>select("")}>Cancel</button>
      </div>}
    </>}
  </div>
}
