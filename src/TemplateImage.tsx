import {useEffect,useRef,useState} from "react";

export async function prepareImage(file:File){
  if(file.size>5*1024*1024) throw Error("Choose a file up to 5 MB.");
  if(file.type==="application/pdf" || /\.pdf$/i.test(file.name)){
    if(await file.slice(0,5).text()!=="%PDF-")throw Error("Choose a valid PDF file.");
    return new Promise<string>((resolve,reject)=>{
      const reader=new FileReader();
      reader.onerror=()=>reject(Error("Cannot read this PDF."));
      reader.onload=()=>resolve(String(reader.result));
      reader.readAsDataURL(file.slice(0,file.size,"application/pdf"));
    });
  }
  if(!["image/jpeg","image/png","image/webp"].includes(file.type))
    throw Error("Choose a PDF, JPG, PNG or WebP image up to 5 MB.");
  const image=await createImageBitmap(file).catch(()=>{throw Error("This image could not be read.")});
  try {
    if(file.type==="image/png"){
      return new Promise<string>((resolve,reject)=>{
        const reader=new FileReader();
        reader.onerror=()=>reject(Error("Cannot read this PNG."));
        reader.onload=()=>resolve(String(reader.result));
        reader.readAsDataURL(file);
      });
    }
    const canvas=document.createElement("canvas");
    const scale=Math.min(1,1600/Math.max(image.width,image.height));
    canvas.width=Math.max(1,Math.round(image.width*scale));
    canvas.height=Math.max(1,Math.round(image.height*scale));
    canvas.getContext("2d")!.drawImage(image,0,0,canvas.width,canvas.height);
    const data=canvas.toDataURL("image/webp",0.9);
    if(data.length>1500000)throw Error("Please choose a smaller image.");
    return data;
  } finally {image.close()}
}

async function copy(image:HTMLImageElement){
  await image.decode();
  const canvas=document.createElement("canvas");
  canvas.width=image.naturalWidth;
  canvas.height=image.naturalHeight;
  canvas.getContext("2d")!.drawImage(image,0,0);
  const blob=await new Promise<Blob>((resolve,reject)=>canvas.toBlob(b=>b?resolve(b):reject()));
  await navigator.clipboard.write([new ClipboardItem({"image/png":blob})]);
}

export function Attachment({src,open}:{src?:string;open?:()=>void}){
  const ref=useRef<HTMLImageElement>(null);
  const [status,set]=useState("");
  if(!src)return null;
  if(src.startsWith("data:application/pdf;")) return <div className="wa-attachment">
    <a href={src} download="template.pdf">Download PDF</a>
    <p>Attach the downloaded PDF in WhatsApp.</p>
    {open && <button type="button" onClick={open}>Open WhatsApp</button>}
  </div>;
  return <div className="wa-attachment">
    <img src={src} ref={ref} alt="Template attachment"/>
    <div><p>{open?"Press Ctrl+V in WhatsApp to attach this image.":"Paste the QR or PDFs first. Then copy and paste this image separately."}</p>
    <button type="button" onClick={async()=>{
      try {await copy(ref.current!); set("Copied. Paste with Ctrl+V in WhatsApp."); open?.()}
      catch {set("Copy unavailable. Download the image and attach it in WhatsApp.")}
    }}>{open?"Copy image and open WhatsApp":"Copy image"}</button>
    <a href={src} download={src.startsWith("data:image/png;")?"academy.png":"academy.webp"}>Download image</a>
    <p role="status">{status}</p></div>
  </div>
}

type Draft={src:string;phone:string;text:string;open:()=>void};
export function ImageDraft(){
  const dialog=useRef<HTMLDialogElement>(null);
  const [draft,set]=useState<Draft>();
  useEffect(()=>{
    function show(e:Event){set((e as CustomEvent<Draft>).detail);dialog.current?.showModal()}
    window.addEventListener("wa-image",show);
    return ()=>window.removeEventListener("wa-image",show);
  },[]);
  return <dialog ref={dialog} aria-label="WhatsApp draft" className="wa-dialog" onClose={()=>set(undefined)}>
    {draft&&<><h3>WhatsApp draft &middot; {draft.phone}</h3>
    <p style={{whiteSpace:"pre-wrap"}}>{draft.text}</p>
    <Attachment src={draft.src} open={draft.open}/>
    <button onClick={draft.open}>Open chat without copying</button>
    <button onClick={()=>dialog.current?.close()}>Close</button></>}
  </dialog>
}
