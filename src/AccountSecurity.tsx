import {useState} from "react";

type Row = Record<string,any>;
export type AccountProof = {action:"generate"|"recover"|"reset"|"change"|"manage"; actor:string; target:string; secret:string};

async function issueCode(record:Row, digest:(value:string,salt:string)=>Promise<string>) {
  const hex = Array.from(crypto.getRandomValues(new Uint8Array(16)), byte=>byte.toString(16).padStart(2,"0")).join("").toUpperCase();
  record.recoverySalt = crypto.randomUUID();
  record.recoveryHash = await digest(hex,record.recoverySalt);
  return hex.match(/.{4}/g)!.join("-");
}

export function CodeNotice({code,done}:{code:string;done:()=>void}) {
  return <div className="recovery-notice" role="status">
    <strong>Save your one-time administrator recovery code</strong>
    <code>{code}</code>
    <p>Keep this code somewhere private, away from this computer. You cannot view it again after leaving this screen. It replaces any previous code.</p>
    <button type="button" onClick={done}>I saved the code</button>
  </div>;
}

export function AccountSecurity({action,actor,target,users,digest,save,cancel,busy}:{
  action:AccountProof["action"];actor?:Row;target?:Row;users:Row[];
  digest:(value:string,salt:string)=>Promise<string>;
  save:(record:Row,proof:AccountProof,code:string)=>Promise<void>;
  cancel:()=>void;busy:boolean;
}) {
  const [error,fail]=useState("");
  const [working,wait]=useState(false);
  const recovery=action==="recover", generate=action==="generate", reset=action==="reset";
  const title=recovery?"Recover administrator account":generate?"Generate recovery code":reset?"Reset staff password":"Change password";
  return <form className="account-security" onSubmit={async e=>{
    e.preventDefault();
    if(busy || working)return;
    const fields=new FormData(e.currentTarget);
    const read=(key:string)=>String(fields.get(key)??"");
    const account=recovery ? users.find(u=>u.login===read("login").trim().toUpperCase() && u.role==="Admin") : target;
    const owner=recovery?account:actor;
    const secret=recovery?read("secret").replace(/[\s-]/g,"").toUpperCase():read("secret");
    const password=read("password");
    if(!generate && password!==read("confirm"))return fail("Passwords must match.");
    wait(true);fail("");
    try {
      const salt=recovery?owner?.recoverySalt:owner?.salt;
      const hash=recovery?owner?.recoveryHash:owner?.hash;
      if(!owner || !account || !salt || !hash || !secret || await digest(secret,salt)!==hash)
        return fail(recovery?"Invalid user ID or recovery code.":"Incorrect current password.");
      if(reset && (owner.role!=="Admin" || account.role!=="User"))return fail("Select a staff account.");
      const record={...account};
      if(!generate){
        record.salt=crypto.randomUUID();
        record.hash=await digest(password,record.salt);
      }
      const code=recovery||generate?await issueCode(record,digest):"";
      await save(record,{action,actor:owner.id,target:record.id,secret},code);
    }catch{fail("Unable to save. Reopen the app and try again.");}
    finally{wait(false);}
  }}>
    <h2>{title}</h2>
    {recovery ? <>
      <p>Staff members can ask an administrator to reset their password. Administrators need their saved one-time code.</p>
      <label>User ID<input name="login" autoComplete="username" required/></label>
    </> : <p>{target?.name} ({target?.login})</p>}
    {generate && <p>Generating a new code invalidates the previous one. Save it before leaving this screen.</p>}
    <label>{recovery?"Recovery code":reset?"Administrator password":"Current password"}
      <input name="secret" required type="password" autoComplete={recovery?"off":"current-password"}/>
    </label>
    {!generate && <>
      <label>New password<input required name="password" type="password" minLength={8} autoComplete="new-password" placeholder="At least 8 characters"/></label>
      <label>Confirm new password<input required name="confirm" type="password" minLength={8} autoComplete="new-password"/></label>
    </>}
    {error && <p role="alert">{error}</p>}
    <button disabled={busy||working} className="main">{generate?"Generate code":reset||recovery?"Reset password":"Save password"}</button>
    <button disabled={busy||working} type="button" onClick={cancel}>Cancel</button>
  </form>;
}
