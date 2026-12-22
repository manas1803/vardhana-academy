import { useEffect, useState } from "react";
import { invoke, isTauri } from "@tauri-apps/api/core";

type Settings = Record<string, string | boolean>;
type Entry = {id:number; created:string; channel:string; kind:string; receipt:string; last:string; state:string; result:string};
type Report = {settings:Settings; locked:boolean; log:Entry[]};
const defaults = { version:"v23.0", language:"en", welcome:"academy_welcome", renewal:"academy_renewal" };
export default function Messaging({onMode}:{onMode:(v:{wa:boolean;sms:boolean})=>void}) {
  const [draft, set] = useState<Settings>(defaults);
  const [report, show] = useState<Report>();
  const [notice, inform] = useState("");
  const [busy, wait] = useState(false);
  const [tab, select] = useState("all");
  const [automatic, choose] = useState(false);
  async function run(action:string, params:unknown = null, init=false) {
    if (!isTauri()) return;
    if (action !== "status") wait(true);
    try {
      const res = await invoke<Report>("messaging", {action, params});
      show(res);
      if (init || action === "save") {
        set({...defaults,...res.settings});
        choose(!!(res.settings.wa || res.settings.sms));
        onMode({wa:!!res.settings.wa,sms:!!res.settings.sms});
      }
      if (action === "save") inform(res.settings.wa || res.settings.sms
        ? "Settings saved. Enabled channels process new messages while Vardhana is open."
        : "Free mode saved. Staff review and send WhatsApp messages manually.");
      else if (action !== "status") inform("Queue updated.");
    } catch (e) { inform(String(e)); }
    finally { if (action !== "status") wait(false); }
  }
  useEffect(() => {
    void run("status",null,true);
    const timer = setInterval(()=>void run("status"),15000);
    return ()=>clearInterval(timer);
  },[]);
  if (!isTauri()) return <p>Free mode · Open WhatsApp from a receipt or attendance. Paid automation is available in the desktop app.</p>;
  const field = (key:string, title:string, secret=false) => (
    <label>{title}
      <input type={secret?"password":"text"} autoComplete={secret?"new-password":"off"}
        placeholder={secret && draft[key+"Saved"]?"Saved · leave blank to keep":""}
        value={String(draft[key] || "")} onChange={e=>set({...draft,[key]:e.target.value.trim()})}/>
    </label>
  );
  const toggle = (key:string, label:string) => <label className="later">
    <input type="checkbox" checked={draft[key]===true} onChange={e=>set({...draft,[key]:e.target.checked})}/> {label}
  </label>;
  return <>
    <p>{report ? (report.settings.wa || report.settings.sms ? "Automatic mode" : "Free mode") : "Checking settings…"} · WhatsApp {report?.settings.wa?"automatic":"manual"} · SMS {report?.settings.sms?"automatic":"off"}</p>
    {report?.locked && <p role="alert">The saved keys belong to another Windows profile. Re-enter settings here.</p>}
      <form onSubmit={e=>{
        e.preventDefault();
        if (!automatic) {
          if ((report?.settings.wa || report?.settings.sms) && !confirm("Switch to manual WhatsApp and skip pending automatic messages?")) return;
          void run("save",{...report?.settings,wa:false,sms:false});
          return;
        }
        if (!draft.wa && !draft.sms) return inform("Select at least one automatic channel.");
        if (((draft.wa && !report?.settings.wa) || (draft.sms && !report?.settings.sms)) &&
            !confirm("Enable live delivery of new messages? Provider charges may apply.")) return;
        void run("save",draft);
      }}>
        <label>Messaging mode
          <select disabled={!report || busy} value={automatic?"auto":"manual"} onChange={e=>choose(e.target.value==="auto")}>
            <option value="manual">Free · manual WhatsApp</option>
            <option value="auto">Automatic · paid providers</option>
          </select>
        </label>
        {!automatic ? <p>Staff open prefilled WhatsApp drafts, attach QR cards and press Send. No API credentials or SMS credits are needed.</p> : <>
        <p>Only opted-in contacts are eligible. Leave Vardhana open for automatic sends. Disabling a channel skips its pending messages.</p>
        <div className="fields">
          {toggle("wa","Enable Meta WhatsApp Cloud API")}
          {field("number","Phone number ID")}
          {field("token","Access token",true)}
          {field("version","Graph API version")}
          {field("language","Template language code")}
          {field("welcome","Welcome template")}
          {field("renewal","Renewal template")}
          {toggle("sms","Enable MSG91 SMS · attendance and daily countdown from 9 am IST through the last valid day")}
          {field("auth","MSG91 auth key",true)}
          {field("attendance","Attendance template ID")}
          {field("reminder","Reminder template ID")}
        </div>
        </>}
        <button className="main" disabled={!report || busy}>Save messaging settings</button>
      </form>
    {automatic && <>
      <p>Keys are protected by your Windows account. Leave a saved key blank to retain it.</p>
      <details><summary>Required template variables</summary>
        <p>WhatsApp welcome and renewal use a PNG image header and seven body values in order — name, MID, course, start, end, sessions, timing.</p>
        <p>MSG91 uses VAR1 for MID, VAR2 for days until expiry, VAR3 for end date and VAR4 for remaining sessions on attendance texts only.</p>
      </details>
    </>}
    {notice && <p role="status">{notice}</p>}
    {automatic && <>
    <h2>Message queue</h2>
    <p>Accepted means the provider received the request. Check the provider dashboard for delivery. Times are in IST.</p>
    <label>Show
      <select value={tab} onChange={e=>select(e.target.value)}>
        {["all","queued","retry","sending","unknown","failed","accepted","skipped"].map(t=><option key={t}>{t}</option>)}
      </select>
    </label>
    {!report?.log.length && <p>No messages yet.</p>}
    <div className="scroll"><table>
      <thead><tr>{["Created","Channel","Event","Receipt","Phone","Status","Provider ID or note","Actions"].map(t=><th key={t}>{t}</th>)}</tr></thead>
      <tbody>{report?.log.filter(r=>tab==="all"||tab===r.state).map(r=><tr key={r.id}>
        <td>{r.created}</td><td>{r.channel}</td><td>{r.kind}</td><td>{r.receipt}</td><td>••••{r.last}</td><td>{r.state}</td><td>{r.result}</td>
        <td>{["failed","unknown","retry"].includes(r.state) && <button disabled={busy} onClick={()=>{
          if (r.state!=="unknown" || confirm("Only retry after checking the provider. This could send a duplicate.")) void run("retry",r.id);
        }}>Retry</button>}
        {["failed","unknown","retry","queued"].includes(r.state) && <button disabled={busy} onClick={()=>void run("cancel",r.id)}>Cancel</button>}</td>
      </tr>)}</tbody>
    </table></div>
    <small>Up to 200 messages, with pending items first</small>
    </>}
  </>;
}
