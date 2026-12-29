import {prepareImage} from "./TemplateImage";
import { useRef, useState } from "react";
import {openChat} from "./WhatsApp";
import PagedTable from "./PagedTable";
import "./messaging.css";

type Row = Record<string,any>;
type Templates = Record<string,string>;
const catalog:Record<string,[string,string,string?]> = {
 welcome:["Registration","Welcome to {academy}"],
 enquiry:["Enquiry","Hello {name}, thank you for enquiring with {academy}. Please reply here with any questions about our swimming classes."],
 follow:["Enquiry follow-up","Hi {name}, would you like help choosing a swimming class at {academy}?"],
 trial:["Trial","Hi {name}, would you like to arrange a trial swim at {academy}?"],
 staff:["Staff QR","Welcome to {academy}, {name}. Your staff ID is {id}. Scan your staff QR to mark attendance.","id"],
 low:["Below five sessions","Hello {name}, you have {remaining} sessions remaining for {course} at {academy}.","remaining course id"],
 finished:["Sessions completed","Hello {name}, you have completed all sessions for {course} at {academy}.","course id"],
 dueToday:["Payment due today","Hi {name}, your balance of {balance} is due today at {academy}. Please contact reception if you need help.","balance id"],
 balance:["Balance reminder","Hi {name}, your outstanding balance at {academy} is {balance}. Please contact reception for payment options.","balance id"],
 paid:["Balance paid","Hi {name}, thank you for clearing your balance for {course} at {academy}.","course id"],
 upgrade:["Upgrade","Hi {name}, would you like to explore the next swimming level at {academy}?"],
 absent:["Absent member","Hi {name}, we miss seeing you at the pool. Let us know if you need help scheduling your next swim."],
 birthday:["Birthday","Happy birthday, {name}! Best wishes from everyone at {academy}."],
 anniversary:["Wedding anniversary","Happy anniversary, {name}! Warm wishes from {academy}."],
};
for(const days of [5,4,3,2,1,0,-2,-5,-10]){
 const when=days===0?"today":Math.abs(days)+" day"+(days===1?"":"s")+(days>0?" before":" after");
 catalog["end"+days]=[days===0?"Ends today":"Expiry - "+when,
 "Hi {name}, your {course} membership "+(days<0?"ended on ":days===0?"ends today, ":"ends on ")+"{end}. Please contact {academy} to renew.","course end id"];
}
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

type Props={company:Row; members:Row[]; enquiries:Row[]; receipts:Row[]; staff:Row[]; today:string;
 shift:(date:string,n:number)=>string; due:(r:Row)=>number; remaining:(r:Row)=>number;
 phone:(m:Row)=>string; busy:boolean; save:(t:Templates,images:Templates,done:()=>void)=>void};

function audience(key:string,p:Props):[string,Row[]] {
 const {today,members,receipts,shift,remaining,due}=p;
 if(key==="new"||key.startsWith("custom:"))return ["Members",members];
 if(key==="staff")return ["Staff members",p.staff];
 if(key==="follow")return ["Open enquiries due for follow-up",p.enquiries.filter(e=>!e.mid && e.follow && e.follow<=today)];
 if(key==="enquiry"||key==="trial")return ["Open enquiries",p.enquiries.filter(e=>!e.mid)];
 if(key==="birthday"||key==="anniversary")return ["Today",members.filter(m=>m[key==="birthday"?"dob":"anniversary"]?.slice(5)===today.slice(5))];
 const byMember=new Map<string,Row[]>();
 for(const r of receipts){
   if(!byMember.has(r.mid))byMember.set(r.mid,[]);
   byMember.get(r.mid)!.push(r);
 }
 if(key==="dueToday")return ["Payments due today",members.flatMap(m=>{
    const amount=byMember.get(m.id)?.reduce((sum,r)=>sum+(r.next===today?Math.max(0,due(r)):0),0);
    return amount?[{...m,balance:"INR "+amount.toLocaleString("en-IN",{maximumFractionDigits:2})}]:[];
 })];
 if(key==="balance")return ["Members with outstanding fees",members.flatMap(m=>{
    const amount=byMember.get(m.id)?.reduce((sum,r)=>sum+Math.max(0,due(r)),0)??Number(m.snapshotBalance);
    return amount>0?[{...m,balance:"INR "+amount.toLocaleString("en-IN",{maximumFractionDigits:2})}]:[];
 })];
 if(["welcome","upgrade","absent"].includes(key))return ["Choose members manually",members];
 const end=shift(today,Number(key.slice(3))||0);
 return [key==="paid"?"Balances cleared today":key.startsWith("end")?"Latest membership ending "+end:"Latest membership",members.flatMap(m=>{
   const courses=byMember.get(m.id)||[];
   const last=courses.sort((a,b)=>String(b.end).localeCompare(String(a.end))||Number(b.id)-Number(a.id))[0];
   const selected=key==="paid"?courses.filter(r=>due(r)===0 && r.payments?.length>1 && r.payments.at(-1).date===today):
     last && (key==="low"?last.start<=today && last.end>=today && remaining(last)>0 && remaining(last)<5:
       key==="finished"?remaining(last)===0:last.end===end && remaining(last)>0)?[last]:[];
   return selected.map(r=>({...m,course:r.name,end:r.end,remaining:remaining(r)}));
 })];
}

export default function TemplatesEditor(p:Props){
 const [key,choose]=useState("welcome");
 const [creating,start]=useState(false);
 const [name,rename]=useState("");
 const custom=Object.keys(p.company.waTemplates||{}).filter(k=>k.startsWith("custom:"));
 const options=[...Object.keys(catalog),...custom];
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
 const [search,filter]=useState("");
 const area=useRef<HTMLTextAreaElement>(null);
 const tags=["name",...Object.keys(companyTags),...(extra?.split(" ")||[])];
 const invalid=body.replace(/\{(\w+)\}/g,(token,k)=>tags.includes(k)?"":token);
 const error=!body.trim()?"Enter a message.":/[{}]/.test(invalid)?"Use only the fields listed below.":"";
 const [group,people]=audience(key,p);
 const rows=people.filter(m=>p.phone(m)&&[m.name,m.id,m.phone].join(" ").toLowerCase().includes(search.trim().toLowerCase()));
 const render=(m:Row)=>message(p.company,key,m,body);
 return <div className="wa-config">
 <div className="wa-heading"><div><strong>WhatsApp Web drafts</strong>
 <p>Automatic messages use the approved Meta names in WhatsApp settings. Editing these drafts leaves them unchanged.</p></div></div>
 <div className="wa-check">
 {creating?<><label>Template name<input autoFocus maxLength={60} value={name} disabled={p.busy} onChange={e=>rename(e.target.value)}/></label>
 <button disabled={loading||p.busy} onClick={()=>{start(false);choose("welcome");edit(undefined);setImage(undefined);notify("")}}>Cancel</button>
 {duplicate&&<span role="alert">Choose a unique template name.</span>}</>:<>
 <label>Message template<select disabled={p.busy||loading} value={key} onChange={e=>{
   if(dirty&&!confirm("Discard your unsaved changes?"))return;
   choose(e.target.value); setImage(undefined); edit(undefined); notify(""); filter("");
 }}>{options.map(id=><option key={id} value={id}>{label(id)}</option>)}</select></label>
 <button disabled={loading||p.busy} onClick={()=>{
   if(dirty&&!confirm("Discard your unsaved changes?"))return;
   start(true);rename("");choose("new");edit("");setImage(undefined);notify("");filter("");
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
 <h4>Optional image</h4>
 <input hidden ref={upload} type="file" accept="image/png,image/jpeg,image/webp" aria-label="Template image"
   onChange={async e=>{
     const file=e.target.files?.[0]; e.target.value="";
     if(!file)return;
     wait(true); notify("");
     try {setImage(await prepareImage(file))}
     catch(error){notify((error as Error).message)}
     finally{wait(false)}
   }}/>
 <button disabled={loading||p.busy} onClick={()=>upload.current?.click()}>{loading?"Preparing image...":image?"Replace image":"Upload image"}</button>
 {image&&<button disabled={loading||p.busy} onClick={()=>{setImage("");notify("")}}>Remove image</button>}
 <p>JPG, PNG or WebP up to 5 MB. Images are optimized for WhatsApp Web.</p>
 </div>
 <section className="wa-preview"><strong>Sample preview</strong>{image&&<img src={image} alt="Template preview"/>}
 <p>{error||render({name:"Ananya",id:key==="staff"?"ST100IN":"2194",course:"Learn to swim",remaining:4,end:"15 Jan 2027",balance:"INR 1,500"})}</p></section>
 </div>
 <div className="wa-check">
 <button className="main" disabled={loading||!!error||!dirty||p.busy||duplicate||(creating&&!name.trim())} onClick={save}>Save template</button>
 {catalog[key]&&<button disabled={p.busy||loading} onClick={()=>{setImage("");edit(original);notify("")}}>Restore default</button>}
 <span role="status">{note||(dirty?"Unsaved changes":"")}</span></div>
 {!creating&&<><h3>{group}</h3>
 <p>Review each chat before sending. Attach documents separately or use the receipt and staff card screens for QR sharing.</p>
 <input aria-label="Find recipient" placeholder="Search by name, ID or phone" value={search} onChange={e=>filter(e.target.value)}/>
 <PagedTable key={key+":"+search} headers={["ID","Recipient","Phone","Actions"]} rows={rows}
 cells={m=>[m.id,m.name,m.phone,<button disabled={loading||dirty||!!error||p.busy} onClick={()=>openChat(p.phone(m),render(m),true,image)}>Open WhatsApp</button>]}/>
 {!rows.length&&<p>No matching recipients with a valid WhatsApp number.</p>}</>}
 </div>
}
