import { useEffect, useRef, useState } from "react";
import { Settings2, X } from "lucide-react";
import { invoke, isTauri } from "@tauri-apps/api/core";

const states: Record<string,string> = {
  queued: "SMS queued",
  sending: "Sending SMS…",
  accepted: "SMS accepted by MSG91",
  failed: "SMS failed. Ask an administrator to check MSG91.",
  retry: "SMS pending. The app will retry automatically.",
  skipped: "SMS skipped",
  unknown: "SMS status unknown. Check the MSG91 delivery report."
};

export default function AttendanceSms({admin, enabled, onEnabled, event, receipt}: {
  admin:boolean; enabled:boolean; onEnabled:()=>void; event?:string; receipt?:string;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [status,setStatus] = useState("");
  const [saving,setSaving] = useState(false);
  const [error,setError] = useState("");
  const desktop = isTauri();
  useEffect(()=>{
    setStatus("");
    if (!event || !desktop || !enabled) return;
    let closed = false;
    let timer = 0;
    async function refresh() {
      try {
        const state = await invoke<string|null>("messaging", {
          action:"attendance_status", params:{event,receipt}
        });
        if (closed) return;
        setStatus(state ? states[state] || state : "SMS not queued. Check the member’s phone number and SMS settings.");
        if (state && ["queued","sending","retry"].includes(state))
          timer = window.setTimeout(refresh, state === "retry" ? 15000 : 3000);
      } catch {
        if (!closed) setStatus("Could not check SMS status.");
      }
    }
    void refresh();
    return ()=>{ closed=true; clearTimeout(timer); };
  },[event,receipt,desktop,enabled]);
  const indicator = <><i className={enabled ? "enabled" : ""}/>SMS {enabled ? "on" : "off"}</>;
  return <>
    {status && <span className="sms-delivery" aria-live="polite">{status}</span>}
    {admin && desktop ? <button type="button" className="sms-indicator" title="Attendance SMS settings"
      aria-label={`Attendance SMS settings, SMS ${enabled ? "on" : "off"}`}
      onClick={()=>dialog.current?.showModal()}>{indicator}<Settings2 size={16}/></button>
      : <span className="sms-indicator" title={desktop ? "Managed by an administrator" : "SMS requires the desktop app"}>{indicator}</span>}
    {admin && desktop && <dialog className="sms-dialog" ref={dialog} aria-labelledby="sms-title"
      onClose={()=>{dialog.current?.querySelector("form")?.reset();setError("");document.getElementById("scan")?.focus();}}>
      <div className="attendance-heading">
        <h2 id="sms-title">Attendance SMS settings</h2>
        <button type="button" aria-label="Close SMS settings" onClick={()=>dialog.current?.close()}><X size={18}/></button>
      </div>
      <p>Send one SMS for each new check-in, including repeat visits and manually entered dates. Provider charges apply. Keep Vardhana open for retries.</p>
      <p>Use an approved MSG91 template with VAR1 for MID, VAR2 for days until expiry, VAR3 for expiry date and VAR4 for sessions remaining.</p>
      <form onSubmit={async e=>{
        e.preventDefault();
        const form=e.currentTarget;
        const values=new FormData(form);
        const auth=String(values.get("auth")).trim();
        const attendance=String(values.get("attendance")).trim();
        if(!auth || !attendance) return setError("Enter the MSG91 key and template ID.");
        setSaving(true); setError("");
        try {
          await invoke("messaging",{action:"attendance_setup", params:{auth,attendance}});
          form.reset();
          onEnabled();
          dialog.current?.close();
        } catch(e) {setError("Unable to save SMS settings. "+String(e));}
        finally {setSaving(false);}
      }}>
        <div className="fields">
          <label>MSG91 auth key<input name="auth" required type="password" autoComplete="new-password"/></label>
          <label>Attendance template ID<input name="attendance" required autoComplete="off"/></label>
        </div>
        <button className="main" disabled={saving}>Save and enable automatic SMS</button>
        {error && <p role="alert">{error}</p>}
      </form>
    </dialog>}
  </>;
}
