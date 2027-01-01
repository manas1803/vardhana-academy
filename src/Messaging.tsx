import {catalog, editableTemplates, automaticKeys} from "./TemplatesEditor";
import VisionSettings from "./VisionSettings";
import "./messaging.css";
import PagedTable from "./PagedTable";
import { useEffect, useState } from "react";
import { invoke, isTauri } from "@tauri-apps/api/core";

type Settings = Record<string, string | boolean>;
type Entry = {id:number; created:string; channel:string; kind:string; receipt:string; last:string; state:string; result:string};
type Report = {initial:boolean; settings:Settings; locked:boolean; log:Entry[]};
export default function Messaging({company,uid,onMode}:{company:Record<string,any>;uid:string;onMode:(v:{wa:boolean})=>void}) {
  const [preview, setPreview] = useState("welcome");
  const options = [...editableTemplates,...Object.keys(company.waTemplates ?? {}).filter(k=>k.startsWith("custom:"))];
  const attachment = company.waImages?.[preview];
  const [password, authorize] = useState("");
  const [report, show] = useState<Report>();
  const [notice, inform] = useState("");
  const [busy, wait] = useState(false);
  const [tab, select] = useState("all");
  const [automatic, choose] = useState(false);
  async function run(action:string, params:unknown = null, init=false) {
    if (!isTauri()) return;
    if (action !== "status") wait(true);
    try {
      const res = await invoke<Report>("messaging", {action, params, uid, password:action==="status" ? undefined : password});
      show(res);
      if (init || action === "save") {
        choose(!!res.settings.wa);
        onMode({wa:!!res.settings.wa});
      }
      if (action === "save") inform(res.settings.wa
        ? "Settings saved. The WhatsApp API processes new messages while Vardhana is open."
        : "Manual mode saved. Staff review and send WhatsApp messages manually.");
      else if (action !== "status") inform("Queue updated.");
    } catch (e) { inform(String(e)); }
    finally { if (action !== "status") { wait(false); authorize(""); } }
  }
  useEffect(() => {
    void run("status",null,true);
    const timer = setInterval(()=>void run("status"),15000);
    return ()=>clearInterval(timer);
  },[]);
  if (!isTauri()) return <p>Open the Windows desktop app to configure automatic WhatsApp messages.</p>;
  return <div className="wa-settings">
        <div className="wa-heading">
          <div><strong>Automatic WhatsApp messages</strong>
          <p>{!report ? "Loading settings..." : automatic !== !!report.settings.wa ? "Save messaging settings to apply this change." : report.settings.wa ? "WhatsApp API enabled" : "Manual sharing"}</p></div>
          <button type="button" role="switch" aria-label="Automatic WhatsApp messages" aria-checked={automatic}
            disabled={!report || busy} onClick={()=>{choose(!automatic); inform("");}}>{automatic?"On":"Off"}</button>
        </div>
    <VisionSettings key={uid} uid={uid}/>
    {report?.locked && <p role="alert">The saved keys belong to another Windows profile. Re-enter settings here.</p>}
      <form className="wa-config wa-panel" onSubmit={e=>{
        e.preventDefault();
        if (!automatic) {
          if ((report?.settings.wa) && !confirm("Switch to manual WhatsApp and skip pending automatic messages?")) return;
          void run("save",{wa:false});
          return;
        }
        if (!report?.settings.wa && !confirm("Enable registration, enquiry, last-day reminders, staff QR and session messages? Session alerts are sent 2 hours and 30 minutes after attendance. Provider charges may apply.")) return;
        void run("save",{wa:true});
      }}>
        <h2>Automatic delivery</h2>
        <label>Administrator password for settings and queue actions<input type="password" autoComplete="current-password" value={password} onChange={e=>authorize(e.target.value)}/></label>
        <p>{automatic ? "The WhatsApp API sends saved templates and attachments while Vardhana is open. First enrollment includes the receipt and QR membership card. Staff receive an attendance QR." : "Staff can review drafts and attach files manually in WhatsApp."}</p>
        <button className="main" disabled={!report || busy}>Save messaging settings</button>

    {notice && <p role="status">{notice}</p>}

    </form>
    <section className="wa-config wa-panel">
      <h2>WhatsApp templates</h2>
      <label>Message template
        <select value={preview} onChange={e=>setPreview(e.target.value)}>
          {options.map(k=><option key={k} value={k}>{catalog[k]?.[0] ?? k.slice(7)}</option>)}
        </select>
      </label>
      <div className="wa-preview">
        <p style={{whiteSpace:"pre-wrap",overflowWrap:"anywhere"}}>{company.waTemplates?.[preview] ?? catalog[preview]?.[1]}</p>
        {attachment && (attachment.startsWith("data:application/pdf;") ?
          <a href={attachment} download="template.pdf">Download attached PDF</a> :
          <img src={attachment} alt="Template attachment"/>)}
      </div>
      <p>{automaticKeys.includes(preview) ? "Used for automatic WhatsApp messages." : "Manual template."} Edit text and attachments in the WhatsApp templates tab.</p>
    </section>
    {report && <section className="wa-config wa-panel wa-queue">
    <h2>Message queue</h2>
    <p>Accepted means the provider received the request. Check the provider dashboard for delivery. Times are in IST. Session reminders wait 2 hours and 30 minutes after check-in.</p>
    <label>Show
      <select value={tab} onChange={e=>select(e.target.value)}>
        {["all","queued","retry","sending","unknown","failed","accepted","skipped"].map(t=><option key={t}>{t}</option>)}
      </select>
    </label>
    {!report?.log.length && <p>No messages yet.</p>}
    <PagedTable key={tab} headers={["Created","Channel","Event","Reference","Phone","Status","Provider ID or note","Actions"]}
      rows={report?.log.filter(r=>tab==="all"||tab===r.state) ?? []}
      cells={r=>[r.created,r.channel,r.kind==="finished"?"Ends today":r.kind==="low"?"Below five sessions":r.kind,r.receipt,"••••"+r.last,r.state,r.result?.replace(/vision360/gi,"WhatsApp API"),
        <>{["failed","unknown","retry"].includes(r.state) && <button disabled={busy || !report.settings.wa} onClick={()=>{
          if (r.state!=="unknown" || confirm("Have you verified with the provider that this message was not accepted or delivered? Retry only if confirmed.")) void run("retry",r.id);
        }}>Retry</button>}
        {["failed","unknown","retry","queued"].includes(r.state) && <button disabled={busy} onClick={()=>void run("cancel",r.id)}>Cancel</button>}</>]} />
    <small>Up to 200 messages, with pending items first</small>
    </section>}
  </div>;
}
