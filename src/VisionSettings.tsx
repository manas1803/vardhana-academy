import { useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";

type Account = { number:string; enabled:boolean; collection:boolean; saved:boolean };

export default function VisionSettings({uid}:{uid:string}) {
  const [account, setAccount] = useState<Account>();
  const [draft, edit] = useState<Account>();
  const [secret, authorize] = useState("");
  const [token, setToken] = useState("");
  const [password, setPassword] = useState("");
  const [busy, wait] = useState(false);
  const [notice, inform] = useState("");
  const [qr, display] = useState("");

  function reset() {
    edit(undefined);
    setToken("");
    setPassword("");
    display("");
    inform("");
  }

  function lock() {
    reset();
    authorize("");
    setAccount(undefined);
  }

  useEffect(() => {
    if (!account || busy) return;
    const timer = window.setTimeout(lock, 300000);
    return () => window.clearTimeout(timer);
  }, [account, busy, draft, token, password]);

  async function run(action:string) {
    wait(true);
    display("");
    inform("");
    const args = {action, uid, password:secret, params:draft ? {...draft, token:token.trim(), password} : null};
    try {
      if (action === "vision_login") {
        const result = await invoke<string>("messaging", args);
        if (result === "connected") inform("WhatsApp is connected.");
        else display(result);
      } else {
        const data = await invoke<Account>("messaging", args);
        reset();
        setAccount(data);
        if (action === "vision_save") inform("WhatsApp API settings saved.");
        if (!data.saved) edit(data);
      }
    } catch (error) { inform(String(error)); }
    finally { wait(false); }
  }

  const value = draft ?? account;
  const toggle = (key:"enabled"|"collection", label:string) => (
    <div role="group" aria-label={label}><strong>{label}</strong>
      {[true,false].map(on=><label key={String(on)}>
        <input type="radio" name={key} checked={value?.[key]===on}
          onChange={()=>draft && edit({...draft,[key]:on})}/>{on?"ON":"OFF"}
      </label>)}
    </div>
  );
  const mask = account?.saved ? "***************" : "";
  return <form className="wa-config vision" onSubmit={e=>{
    e.preventDefault();
    if (!busy && (!account || draft)) void run(account?"vision_save":"vision_get");
  }}>
    <h2>WhatsApp API settings</h2>
    {!value ? <>
      <label>Administrator password<input type="password" autoComplete="current-password"
        required value={secret} onChange={e=>authorize(e.target.value)}/></label>
      <button className="main" disabled={busy}>Unlock settings</button>
    </> : <>
      <fieldset disabled={!draft || busy}>
        <label>WhatsApp Token<input type="password" autoComplete="new-password" placeholder={mask}
          value={token} onChange={e=>setToken(e.target.value)}/></label>
        {toggle("enabled","WhatsApp Status")}
        <label>WhatsApp Number<input inputMode="numeric" required pattern="[0-9]{10,15}"
          value={value.number} onChange={e=>edit({...value,number:e.target.value})}/></label>
        <label>Password<input type="password" autoComplete="new-password" placeholder={mask}
          value={password} onChange={e=>setPassword(e.target.value)}/></label>
        {toggle("collection","Collection SMS")}
      </fieldset>
      {draft && account?.saved && <p>Leave masked fields blank to keep them. Changing the number requires both credentials.</p>}
      <p>WhatsApp Status controls login and delivery. Collection SMS is a saved preference only.</p>
      <div className="wa-check">
        {draft ? <>
          <button disabled={busy} className="main">Save</button>
          {account?.saved && <button type="button" disabled={busy} onClick={reset}>Cancel</button>}
        </> : <>
          <button type="button" disabled={busy || !value.enabled} onClick={()=>void run("vision_login")}>{qr?"Refresh QR":"WhatsApp Login"}</button>
          <button type="button" disabled={busy} className="main" onClick={()=>{reset();edit(value);}}>Edit</button>
        </>}
        <button type="button" disabled={busy} onClick={lock}>Lock</button>
      </div>
      {qr && <div><p>On your phone, open WhatsApp, choose Linked devices, then Link a device and scan this code.</p>
        <img width="260" src={qr} alt="WhatsApp device linking QR code"/></div>}
    </>}
    <div role="status">{busy?"Please wait...":notice}</div>
  </form>;
}
