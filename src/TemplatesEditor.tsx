import {prepareImage} from "./TemplateImage";
import { useRef, useState } from "react";
import "./messaging.css";

type Row = Record<string,any>;
type Templates = Record<string,string>;
import entries from "./waCatalog.json";
export const catalog:Record<string,string[]> = entries;
const companyTags:Record<string,string> = {
 academy:"name", academyPhone:"phone", academyEmail:"email", academyAddress:"address", academyWebsite:"website"
};
export function message(company:Row,key:string,values:Row,text?:string) {
 const body = text ?? company.waTemplates?.[key] ?? catalog[key][1];
 return body.replace(/\{(\w+)\}/g,(_:string,k:string)=>{
   const value = Object.prototype.hasOwnProperty.call(companyTags,k) ? company[companyTags[k]] : values[k];
   return String(value ?? "");
 });
}

type Props={company:Row; busy:boolean; save:(t:Templates,images:Templates,done:()=>void)=>void};

export const automaticKeys = ["welcome","staff","enquiry","low","end0"];
export const editableTemplates = [...automaticKeys,"dueToday","upgrade"];

export default function TemplatesEditor(p:Props){
 const [key,choose]=useState("welcome");
 const [creating,start]=useState(false);
 const [name,rename]=useState("");
 const custom=Object.keys(p.company.waTemplates||{}).filter(k=>k.startsWith("custom:"));
 const options=[...editableTemplates,...custom];
 const label=(id:string)=>catalog[id]?.[0]??id.slice(7);
 const duplicate=creating && options.some(id=>label(id).toLowerCase()===name.trim().toLowerCase());
 const [title,original,extra]=catalog[key]??[creating?"Message":label(key),"","id"];
 const saved:string=p.company.waTemplates?.[key]??original;
 const [text,edit]=useState<string>();
 const body=text??saved;
 const stored:string=p.company.waImages?.[key]||"";
 const [pending,setImage]=useState<string>();
 const [loading,wait]=useState(false);
 const upload=useRef<HTMLInputElement>(null);
 const image=pending??stored;
 const dirty=creating||body!==saved||image!==stored;
 function save(){
   const target=creating?"custom:"+name.trim():key;
   const images={...p.company.waImages};
   if(image)images[target]=image;
   else delete images[target];
   p.save({...p.company.waTemplates,[target]:body},images,()=>{
     choose(target);start(false);edit(undefined); setImage(undefined); notify("Template saved.");
   });
 }
 const [note,notify]=useState("");
 const area=useRef<HTMLTextAreaElement>(null);
 const tags=["name",...Object.keys(companyTags),...(extra?.split(" ")||[])];
 const invalid=body.replace(/\{(\w+)\}/g,(token,k)=>tags.includes(k)?"":token);
 const error=!body.trim()?"Enter a message.":/[{}]/.test(invalid)?"Use only the fields listed below.":"";
 const render=(m:Row)=>message(p.company,key,m,body);
 return <div className="wa-config">
 <div className="wa-check">
 {creating?<><label>Template name<input autoFocus maxLength={60} value={name} disabled={p.busy} onChange={e=>rename(e.target.value)}/></label>
 <button disabled={loading||p.busy} onClick={()=>{start(false);choose("welcome");edit(undefined);setImage(undefined);notify("")}}>Cancel</button>
 {duplicate&&<span role="alert">Choose a unique template name.</span>}</>:<>
 <label>Message template<select disabled={p.busy||loading} value={key} onChange={e=>{
   if(dirty&&!confirm("Discard your unsaved changes?"))return;
   choose(e.target.value); setImage(undefined); edit(undefined); notify("");
 }}>{options.map(id=><option key={id} value={id}>{label(id)}</option>)}</select></label>
 <button disabled={loading||p.busy} onClick={()=>{
   if(dirty&&!confirm("Discard your unsaved changes?"))return;
   start(true);rename("");choose("new");edit("");setImage(undefined);notify("");
 }}>Add template</button></>}
 </div>
 <div className="fields">
 <div><label>{title}<textarea ref={area} rows={6} maxLength={1024} disabled={p.busy} value={body} onChange={e=>{edit(e.target.value);notify("")}}/></label>
 <small>{body.length} / 1024 characters</small>
 <div className="wa-tags">{tags.map(tag=><button key={tag} disabled={p.busy} onClick={()=>{
   const el=area.current!, pos=el.selectionStart, token="{"+tag+"}";
   const next=body.slice(0,pos)+token+body.slice(el.selectionEnd);
   if(next.length>1024)return;
   edit(next); notify(""); el.focus();
   requestAnimationFrame(()=>el.setSelectionRange(pos+token.length,pos+token.length));
 }}>{"{"+tag+"}"}</button>)}</div>
 {key==="welcome" && <p>First enrollment automatically includes the member's receipt and QR membership card as two PDFs.</p>}
 <h4>Optional attachment</h4>
 <input hidden ref={upload} type="file" accept="application/pdf,.pdf,image/png,image/jpeg,image/webp" aria-label="Template attachment"
   onChange={async e=>{
     const file=e.target.files?.[0]; e.target.value="";
     if(!file)return;
     wait(true); notify("");
     try {setImage(await prepareImage(file))}
     catch(error){notify((error as Error).message)}
     finally{wait(false)}
   }}/>
 <button disabled={loading||p.busy} onClick={()=>upload.current?.click()}>{loading?"Preparing file...":image?"Replace file":"Upload file"}</button>
 {image&&<button disabled={loading||p.busy} onClick={()=>{setImage("");notify("")}}>Remove file</button>}
 <p>One PDF, PNG, JPG or WebP up to 5 MB. Each recipient of this template receives the same attachment. Avoid uploading personal documents.</p>
 </div>
 <section className="wa-preview"><strong>Sample preview</strong>{image && (image.startsWith("data:application/pdf;") ? <p><a href={image} download="template.pdf">Download attached PDF</a></p> : <img src={image} alt="Template preview"/>)}
 <p>{error||render({name:"Ananya",id:key==="staff"?"ST100IN":"2194",course:"Learn to swim",remaining:4,end:"15 Jan 2027",balance:"INR 1,500"})}</p></section>
 </div>
 <div className="wa-check">
 <button className="main" disabled={loading||!!error||!dirty||p.busy||duplicate||(creating&&!name.trim())} onClick={save}>Save template</button>
 {catalog[key]&&<button disabled={p.busy||loading} onClick={()=>{setImage("");edit(original);notify("")}}>Restore default</button>}
 <span role="status">{note||(dirty?"Unsaved changes":"")}</span></div>
 </div>
}
