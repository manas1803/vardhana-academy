import {Attachment} from "./TemplateImage";
﻿import { useEffect, useRef, useState } from "react";
import { QRCodeCanvas } from "qrcode.react";
import { invoke, isTauri } from "@tauri-apps/api/core";
import { openUrl } from "@tauri-apps/plugin-opener";
import type {Details} from "./memberPdfs";

export function openChat(phone: string, text: string, web = false, image?:string) {
  if (!/^\+91\d{10}$/.test(phone)) return alert("Check the member’s contact number.");
  if(image){
    window.dispatchEvent(new CustomEvent("wa-image",{detail:{
      src:image,phone,text,open:()=>openChat(phone,text,web)
    }}));
    return;
  }
  const url = web
    ? "https://web.whatsapp.com/send?" + new URLSearchParams({ phone: phone.slice(1), text })
    : "https://wa.me/" + phone.slice(1) + "?text=" + encodeURIComponent(text);
  if (isTauri()) {
    openUrl(url).catch(() => alert("Could not open WhatsApp. Check your connection."));
  } else window.open(url, "_blank", "noopener");
}
function base64(file:File) {
  return new Promise<string>((resolve,reject)=>{
    const reader=new FileReader();
    reader.onload=()=>resolve(String(reader.result).split(",")[1]);
    reader.onerror=()=>reject(reader.error);
    reader.readAsDataURL(file);
  });
}

type Props=Details & {greeting:string; openRequested:boolean; gstin:string; code:string; phone:string; active:boolean};
export default function WhatsApp({greeting,openRequested,gstin,code,company,member,receipt,instructor,phone,active}:Props) {
  const canvas=useRef<HTMLCanvasElement>(null);
  const [info,note]=useState("");
  const [busy,setBusy]=useState(false);
  const [docs,setDocs]=useState<{files:File[]; urls:string[]}>();
  const [error,fail]=useState("");
  useEffect(()=>{
    let closed=false;
    let urls:string[]=[];
    setDocs(undefined);note("");fail("");
    const qr=canvas.current!.toDataURL("image/png");
    import("./memberPdfs").then(({generatePair})=>generatePair({company,member,receipt:{...receipt,gstin},instructor},qr))
      .then(files=>{
        if(closed)return;
        urls=files.map(file=>URL.createObjectURL(file));
        setDocs({files,urls});
      }).catch(e=>{if(!closed)fail("Could not prepare both PDFs. "+String(e))});
    return ()=>{closed=true;urls.forEach(url=>URL.revokeObjectURL(url));};
  },[company,member,receipt,instructor,code,gstin]);
  async function save(copy:boolean){
    if(!docs)return;
    const response=await invoke<{folder:string; copied:boolean}>("export_documents",{
      names:docs.files.map(f=>f.name),contents:await Promise.all(docs.files.map(base64)),copy
    });
    note((response.copied?"Both PDFs copied. Paste with Ctrl+V in WhatsApp. ":copy?"Attach both PDFs manually. ":"")+"Saved in "+response.folder);
  }
  const native=isTauri();
  const share=!!docs && typeof navigator.share==="function" && navigator.canShare?.({files:docs.files,text:greeting});
  const requested = useRef(openRequested);
  useEffect(() => {
    if (!requested.current || !docs || !phone) return;
    requested.current = false;
    void handle("web");
  }, [docs,phone]);
  async function handle(action:"save"|"web"|"share"){
    const send = action !== "save";
    if(!docs || busy || (send && !phone))return;
    setBusy(true);
    try{
      if(action === "share" && share){
        try{
          await navigator.share({files:docs.files,text:greeting});
          note("Check both attachments and the welcome message in WhatsApp before sending.");
          return;
        }catch(e){
          if(e instanceof DOMException && e.name==="AbortError")return;
        }
      }
      if(native) await save(send);
      else note("Download both PDFs below and attach them as documents in WhatsApp.");
      if(send)openChat(phone,greeting,true);
    }catch(e){note("Could not export the documents. "+String(e));}
    finally{setBusy(false);}
  }
  return <div className="wa-panel">
    <h3>Receipt and membership card</h3>
    <QRCodeCanvas ref={canvas} value={code} size={480} marginSize={4} style={{display:"none"}}/>
    {error?<p role="alert">{error}</p>:!docs?<p>Preparing both PDFs…</p>:<>
      {phone && <>
        <p>To {member.name} · {phone}</p>
        <p><strong>{greeting}</strong></p>
      </>}
      {phone && <button type="button" disabled={busy} className="main" onClick={()=>handle("web")}>
        Open WhatsApp Web
      </button>}
      {phone && share && <button type="button" disabled={busy} onClick={()=>handle("share")}>Share both PDFs</button>}
      {native && <button type="button" disabled={busy} onClick={()=>handle("save")}>Save both PDFs</button>}
      {phone ? <p>{active && "Automatic messaging is enabled separately. "}
        {native ? "Open WhatsApp Web copies both PDFs. Press Ctrl+V in the chat to attach them." : "Download both PDFs below and attach them in WhatsApp Web."} Check the recipient, greeting and both files before pressing Send.</p>
        :<p>Check the WhatsApp number and member status in Members.</p>}
      {docs.files.map((file,i)=><div key={file.name}>
        <a href={docs.urls[i]} download={file.name}>{file.name}</a>
      </div>)}
      {phone && <Attachment src={company.waImages?.welcome}/>}
      {info && <p role="status">{info}</p>}
    </>}
  </div>;
}
