import "./messaging.css";
import PagedTable from "./PagedTable";
import { useEffect, useState } from "react";
import { invoke, isTauri } from "@tauri-apps/api/core";

type Settings = Record<string, string | boolean>;
type Entry = {id:number; created:string; channel:string; kind:string; receipt:string; last:string; state:string; result:string};
type Report = {initial:boolean; settings:Settings; locked:boolean; log:Entry[]};
const defaults = { welcome:"academy_welcome", expiring:"academy_expiring", last_day:"academy_last_day", version:"v23.0", language:"en", staff:"academy_staff", enquiry:"academy_enquiry", low:"academy_low", finished:"academy_finished" };
export default function Messaging({uid,onMode}:{uid:string;onMode:(v:{wa:boolean})=>void}) {
  const [password, authorize] = useState("");
  const [draft, set] = useState<Settings>(defaults);
  const [report, show] = useState<Report>();
  const [notice, inform] = useState("");
  const [busy, wait] = useState(false);
  const [tab, select] = useState("all");
  const [sender, setSender] = useState("");
  const [automatic, choose] = useState(false);
  async function run(action:string, params:unknown = null, init=false) {
    if (!isTauri()) return;
    if (action !== "status") wait(true);
    try {
      if (action === "check_sender") {
        inform("");
        setSender(await invoke<string>("messaging", {action, params, uid, password}));
        return;
      }
      const res = await invoke<Report>("messaging", {action, params, uid, password:action==="status" ? undefined : password});
      show(res);
      if (init || action === "save") {
        set({...defaults,...res.settings});
        choose(res.initial || !!res.settings.wa);
        onMode({wa:!!res.settings.wa});
      }
      if (action === "save") inform(res.settings.wa
        ? "Settings saved. Enabled channels process new messages while Vardhana is open."
        : "Free mode saved. Staff review and send WhatsApp messages manually.");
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
  const field = (key:string, title:string, secret=false) => (
    <label>{title}
      <input disabled={busy} required={!secret || !draft.tokenSaved} type={secret?"password":"text"} autoComplete={secret?"new-password":"off"}
        placeholder={secret && draft[key+"Saved"]?"Saved · leave blank to keep":""}
        value={String(draft[key] || "")} onChange={e=>{ setSender(""); inform(""); set({...draft,[key]:e.target.value.trim()}); }}/>
    </label>
  );
  return <>

    {report?.locked && <p role="alert">The saved keys belong to another Windows profile. Re-enter settings here.</p>}
      <form className="wa-config" onSubmit={e=>{
        e.preventDefault();
        if (!automatic) {
          if ((report?.settings.wa) && !confirm("Switch to manual WhatsApp and skip pending automatic messages?")) return;
          void run("save",{...report?.settings,wa:false});
          return;
        }
        if (!report?.settings.wa && !confirm("Enable registration, enquiry, package expiry, staff QR and session messages? Existing active packages within four days of expiry are included. Provider charges may apply.")) return;
        void run("save",{...draft,wa:true});
      }}>
        <div className="wa-heading">
          <div><strong>Automatic WhatsApp messages</strong>
          <p>{report ? report.settings.wa ? "Currently on - Meta WhatsApp Cloud API" : report.initial ? "Automatic by default. Complete sender setup to start delivery." : "Currently off - Manual sharing" : "Loading settings..."}</p></div>
          <button type="button" role="switch" aria-label="Automatic WhatsApp messages" aria-checked={automatic}
            disabled={!report || busy} onClick={()=>{choose(!automatic); inform("");}}>{automatic?"On":"Off"}</button>
        </div>
        <label>Administrator password for settings and queue actions<input type="password" autoComplete="current-password" value={password} onChange={e=>authorize(e.target.value)}/></label>
        {!automatic ? <p>Staff can open WhatsApp drafts and attach documents manually. Automatic session alerts are off in manual mode.</p> : <>
        <h3>Business sender</h3>
        <p>Use the phone number ID from Meta and the access token for the academy. No WhatsApp password is needed.</p>
        <div className="fields">
          {field("number","Meta phone number ID")}
          {field("token","Access token",true)}
        </div>
        <div className="wa-check">
          <button type="button" disabled={busy} onClick={()=>void run("check_sender",draft)}>Check sender</button>
          <span role="status">{sender ? "WhatsApp number returned by Meta - "+sender : "Looks up the number without sending a message."}</span>
        </div>
        <details><summary>API version and language</summary>
          <div className="fields">{field("version","Graph API version")}{field("language","Template language code")}</div>
        </details>
        <h3>Automatic messages</h3>
        <p>Enter approved template names. Confirm recipients have agreed to receive messages. Keep the app open and online.</p>
        <div className="fields">
          {field("welcome","Member registration template")}
          {field("expiring","1-4 days remaining template")}
          {field("last_day","Last package day template")}
          {field("staff","Staff QR template")}
          {field("enquiry","Enquiry acknowledgement template")}
          {field("low","Below five sessions template")}
          {field("finished","Sessions completed template")}
        </div>
        </>}
        <button className="main" disabled={!report || busy}>Save messaging settings</button>

    {automatic && <>
      <p>Your Windows account protects the token. Leave it blank to keep the saved token.</p>
      <details><summary>Required template variables</summary>
        <p>Staff uses an image header for the QR and two body values in order — name and staff ID. Enquiries use the name only.</p>
        <p>Registration uses name and MID. Expiry uses name, MID, course and days left once when 1-4 days remain. Last day uses name, MID and course.</p>
        <p>Low sessions uses name, MID, course and remaining sessions. Completion uses name, MID and course. Each milestone is sent once per receipt.</p>
      </details>
    </>}
    {notice && <p role="status">{notice}</p>}
    <p>Member cards and receipt PDFs are shared manually in both modes.</p>
    </form>
    {report?.settings.wa === true && <>
    <h2>Message queue</h2>
    <p>Accepted means the provider received the request. Check the provider dashboard for delivery. Times are in IST.</p>
    <label>Show
      <select value={tab} onChange={e=>select(e.target.value)}>
        {["all","queued","retry","sending","unknown","failed","accepted","skipped"].map(t=><option key={t}>{t}</option>)}
      </select>
    </label>
    {!report?.log.length && <p>No messages yet.</p>}
    <PagedTable key={tab} headers={["Created","Channel","Event","Reference","Phone","Status","Provider ID or note","Actions"]}
      rows={report?.log.filter(r=>tab==="all"||tab===r.state) ?? []}
      cells={r=>[r.created,r.channel,r.kind,r.receipt,"••••"+r.last,r.state,r.result,
        <>{["failed","unknown","retry"].includes(r.state) && <button disabled={busy} onClick={()=>{
          if (r.state!=="unknown" || confirm("Have you verified with the provider that this message was not accepted or delivered? Retry only if confirmed.")) void run("retry",r.id);
        }}>Retry</button>}
        {["failed","unknown","retry","queued"].includes(r.state) && <button disabled={busy} onClick={()=>void run("cancel",r.id)}>Cancel</button>}</>]} />
    <small>Up to 200 messages, with pending items first</small>
    </>}
  </>;
}
