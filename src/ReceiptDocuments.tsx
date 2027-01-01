import { useEffect, useRef, useState } from "react";
import { QRCodeCanvas } from "qrcode.react";
import { invoke, isTauri } from "@tauri-apps/api/core";
import { base64 } from "./WhatsApp";
import type { Details } from "./memberPdfs";

export default function ReceiptDocuments({code, disabled, ...details}: Details & {code:string; disabled:boolean}) {
  const qr = useRef<HTMLCanvasElement>(null);
  const preview = useRef<HTMLDialogElement>(null);
  const [working, setWorking] = useState<"print"|"save">();
  const [url, setUrl] = useState("");
  const [notice, setNotice] = useState("");

  useEffect(() => {
    if (!url) return;
    preview.current?.showModal();
    return () => URL.revokeObjectURL(url);
  }, [url]);

  async function prepare(action:"print"|"save") {
    if (working || !qr.current) return;
    setWorking(action);
    setNotice("");
    try {
      const png = qr.current.toDataURL("image/png");
      const {generatePair, printBundle} = await import("./memberPdfs");
      const files = await generatePair(details, png);
      if (action === "print") {
        setUrl(URL.createObjectURL(await printBundle(files)));
      } else if (isTauri()) {
        const {folder} = await invoke<{folder:string}>("export_documents", {
          memberId:String(details.receipt.mid), memberName:details.member.name,
          names:files.map(file=>file.name), contents:await Promise.all(files.map(base64)), copy:false
        });
        setNotice("Both PDFs saved in " + folder);
      } else {
        for (const file of files) {
          const link = document.createElement("a");
          link.href = URL.createObjectURL(file);
          link.download = file.name;
          link.click();
          setTimeout(()=>URL.revokeObjectURL(link.href), 60000);
        }
        setNotice("Two downloads requested. Allow multiple downloads if prompted.");
      }
    } catch (error) {
      setNotice("Could not prepare the receipt and card. " + String(error));
    } finally {
      setWorking(undefined);
    }
  }

  return <>
    <QRCodeCanvas ref={qr} value={code} size={480} marginSize={4} style={{display:"none"}}/>
    <button type="button" className="main" disabled={disabled || !!working} onClick={()=>prepare("print")}>
      {working==="print" ? "Preparing print..." : "Print receipt & QR card"}
    </button>
    <button type="button" disabled={disabled || !!working} onClick={()=>prepare("save")}>
      {working==="save" ? "Saving..." : "Save PDFs"}
    </button>
    {notice && <div role="status" style={{overflowWrap:"anywhere",margin:"10px 0"}}>{notice}</div>}
    <dialog ref={preview} onClose={()=>setUrl("")} aria-label="Print receipt and QR card" className="receipt-print">
      <div className="bar">
        <strong>Receipt and QR card</strong>
        <span>If the print dialog does not open, use the PDF toolbar to print all pages.</span>
        <button type="button" onClick={()=>preview.current?.close()}>Close</button>
      </div>
      {url && <iframe title="Receipt and QR card PDF" src={url} onLoad={e=>{
        const viewer=e.currentTarget.contentWindow;
        try { viewer?.focus(); viewer?.print(); } catch { /* The viewer also provides its own print control. */ }
      }}/>}
    </dialog>
  </>;
}
