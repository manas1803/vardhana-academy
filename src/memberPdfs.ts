import { PDFDocument, StandardFonts, rgb, type PDFFont, clip, drawEllipsePath, endPath, pushGraphicsState, popGraphicsState } from "pdf-lib";
import {paymentAmounts} from "./gst";
import academyLogo from "./vardhana-light.jpg";
type Row = Record<string,any>;
export type Details = { company: Row; member: Row; receipt: Row; instructor: string };

const rules = [
  "All fees paid are non-refundable and non-transferable.",
  "Medical conditions must be disclosed at the time of registration.",
  "Sessions must be used within the validity period. Missed classes are not extended unless approved for valid medical or emergency reasons.",
  "Proper swimwear, discipline and academy rules must be strictly followed.",
  "Management reserves the right to modify schedules, batches or policies when necessary."
].map((line,i)=> (i+1)+". "+line);
function words(n:number):string {
  const small="Zero One Two Three Four Five Six Seven Eight Nine Ten Eleven Twelve Thirteen Fourteen Fifteen Sixteen Seventeen Eighteen Nineteen".split(" ");
  if(n<20) return small[n];
  if(n<100) return ["","","Twenty","Thirty","Forty","Fifty","Sixty","Seventy","Eighty","Ninety"][Math.floor(n/10)] + (n%10?" "+small[n%10]:"");
  for(const [unit,label] of [[10000000,"Crore"],[100000,"Lakh"],[1000,"Thousand"],[100,"Hundred"]] as const){
    if(n>=unit) return words(Math.floor(n/unit))+" "+label+(n%unit?" "+words(n%unit):"");
  }
  return "";
}
const amount=(n:number)=>Number(n).toLocaleString("en-IN",{minimumFractionDigits:2,maximumFractionDigits:2});
const date=(iso:string)=>iso?new Date(iso+"T00:00:00Z").toLocaleDateString("en-GB",{timeZone:"UTC",day:"2-digit",month:"short",year:"numeric"}).split(" ").join("-"):"—";
function stamp(now:Date) {
  const ist=new Date(now.getTime()+330*60000);
  const pad=(v:number)=>String(v).padStart(2,"0");
  const hour=ist.getUTCHours();
  return pad(ist.getUTCDate())+"-"+pad(ist.getUTCMonth()+1)+"-"+ist.getUTCFullYear()+"_"+pad(hour%12||12)+"-"+pad(ist.getUTCMinutes())+"-"+(hour>=12?"PM":"AM");
}
export function filenames(name:string,mid:string,receipt:string,now=new Date()){
  const clean=name.replace(/[<>:"/\\|?*\u0000-\u001f]/g," ").replace(/\s+/g," ").trim();
  const base=Array.from(clean).slice(0,50).join("").trim() || "Member "+mid;
  const time=stamp(now);
  return [base+" "+receipt+"("+time+").pdf",base+" _MemberCard_"+time+".pdf"];
}
async function sheet(doc:PDFDocument,w:number,h:number){
  const p=doc.addPage([w,h]);
  const [regular,bold,italic]=await Promise.all([StandardFonts.Helvetica,StandardFonts.HelveticaBold,StandardFonts.HelveticaOblique].map(f=>doc.embedFont(f)));
  const clean=(s:unknown)=>String(s??"").replace(/\s+/g," ").trim();
  function text(value:unknown,x:number,top:number,width:number,size=9,font=regular,align:"left"|"right"|"center"="left",white=false,ink=rgb(0,0,0)){
    const str=clean(value);
    if(!str) return;
    let len:number;
    try{len=font.widthOfTextAtSize(str,1)}catch{
      // Render multilingual member names using installed system fonts.
      const canvas=document.createElement("canvas");
      const ctx=canvas.getContext("2d")!;
      const style=(font===bold?"bold ":"")+"48px 'Segoe UI',sans-serif";
      ctx.font=style;
      canvas.width=Math.ceil(ctx.measureText(str).width)+6;
      canvas.height=72;
      ctx.font=style;
      ctx.fillStyle=white?"white":"black";
      ctx.fillText(str,2,53);
      const scale=Math.min(width/canvas.width,size/48);
      const dx=align==="center"?(width-canvas.width*scale)/2:align==="right"?width-canvas.width*scale:0;
      pending.push(doc.embedPng(canvas.toDataURL()).then(img=>p.drawImage(img,{x:x+dx,y:h-top-19*scale,width:canvas.width*scale,height:72*scale})));
      return;
    }
    const fit=Math.min(size,width/len);
    const dx=align==="center"?(width-fit*len)/2:align==="right"?width-fit*len:0;
    p.drawText(str,{x:x+dx,y:h-top,size:fit,font,color:white?rgb(1,1,1):ink});
  }
  const pending:Promise<void>[]=[];
  function line(x:number,y:number,x2:number,y2:number){
    p.drawLine({start:{x,y:h-y},end:{x:x2,y:h-y2},thickness:0.9});
  }
  function paragraph(lines:string[],x:number,top:number,width:number,height:number,font:PDFFont,size:number){
    let rows:string[]=[];
    while(size>3){
      rows=[];
      for(const line of lines){
        let buf="";
        for(const word of line.split(/\s+/)){
          const next=buf?buf+" "+word:word;
          let length=0;
          try{length=font.widthOfTextAtSize(next,size)}catch{length=next.length*size*0.7}
          if(buf && length>width){rows.push(buf);buf=word}else buf=next;
        }
        if(buf)rows.push(buf);
      }
      if(rows.length*size*1.22<=height)break;
      size-=0.2;
    }
    if(rows.length*size*1.22>height)throw Error("Shorten the company card rules to fit the PDF.");
    rows.forEach((v,i)=>text(v,x,top+i*size*1.22,width,size,font));
  }
  async function image(src:string,x:number,top:number,width:number,height:number){
    const data=src.startsWith("data:")?src:await (await fetch(src)).arrayBuffer();
    const img=(src === academyLogo || src.startsWith("data:image/jpeg"))?await doc.embedJpg(data):await doc.embedPng(data);
    p.drawImage(img,{x,y:h-top-height,width,height});
  }
  return {p,text,line,paragraph,image,regular,bold,italic,pending};
}

export async function generatePair({company:c,member:m,receipt:r,instructor}:Details,qr:string){
  const names=filenames(m.name,r.mid,r.id);
  const logo=c.photo||academyLogo;
  const terms:string[]=c.terms?.trim()?c.terms.trim().split(/\r?\n/):rules;
  const phone=(m.phone||"").replace(/^\+91/,"");
  const paid=Math.round(r.payments.reduce((sum:number,p:Row)=>sum+Number(p.paid),0)*100)/100;
  const paise=Math.round(paid*100);
  const due=Math.round((r.total-paid)*100)/100;
  const receipt=await PDFDocument.create();
  const card=await PDFDocument.create();
  receipt.setTitle("Instructor Receipt "+r.id);
  card.setTitle("Membership "+r.mid);
  const plan=Math.round((Date.parse(r.end)-Date.parse(r.start))/86400000)+1;
  {
    const {text,line,paragraph,image,bold,regular,italic,pending}=await sheet(receipt,612,792);
    await image(logo,24,16,90,90);
    const left=20,right=587;
    for(const y of [22,130,180,207,245,362,399]) line(left,y,right,y);
    for(const x of [left,right])line(x,22,x,399);
    for(const x of [183,349,454])line(x,180,x,245);
    text("Instructor Receipt",left,40,567,14,regular,"center");
    text(c.name,118,61,450,13);
    const address=c.address?.trim()||"Sy No,100/1, Opp Indus Bank, Ksrp Road,\nKasavanhalli Road,\nBengaluru";
    paragraph(address.split(/\r?\n/),118,75,460,33,regular,9);
    text(c.phone||"9108132299",118,111,450);
    text(c.email||"vardhanaswimmingacademy@gmail.com",118,123,450);
    function field(label:string,value:unknown,x:number,y:number,offset:number,width:number){
      text(label,x,y,offset-3,9.5,bold);
      text(value,x+offset,y,width,9);
    }
    field("Member ID :",r.mid,30,148,84,220);
    field("Name :",m.name,30,160,84,220);
    field("Contact No :",phone,30,172,84,220);
    field("GSTIN",r.gstin,354,173,65,155);
    field("R.No",r.id,354,148,65,155);
    field("Reg.Date :",date(m.date||r.payments[0]?.date||r.start),354,161,65,155);
    text("Course Name",24,197,154,9.5,bold);
    text("Plan",190,197,153,9.5,bold);
    text("Reg. Fees",349,197,105,9.5,bold,"center");
    text("Course Fees",454,197,133,9.5,bold,"center");
    text(r.name,25,225,153);
    text(plan+" Days",190,225,155);
    text(r.regFees??0,349,225,105,9,regular,"center");
    text(r.fees,454,225,133,9,regular,"center");
    field("Start Date :",date(r.start),27,262,70,90);
    field("End Date :",date(r.end),27,283,70,90);
    field("Pay Mode :",Array.from(new Set(r.payments.map((p:Row)=>p.mode))).join(", "),27,302,70,105);
    const split = paymentAmounts(paid,0,Number(r.rate || 0));
    const amounts = [
      ["Discount",r.discount], ["Subtotal",r.total-r.tax], ["GST ("+r.rate+"%)",r.tax],
      ["Total incl. GST",r.total], ["Paid to date",paid], ["Paid before GST",split.subtotal],
      ["GST in paid amount",split.tax], ["Balance due",due]
    ] as const;
    amounts.forEach(([title,value],i)=>{
      text(title,204,257+11*i,92,8.5,bold);
      text(amount(value),298,257+11*i,66,8.5,regular,"right");
    });
    field("InstructorID:",r.teacher,379,260,96,106);
    field("Instructor Name:",instructor,379,277,96,106);
    field("Days:",r.days,379,294,96,106);
    field("Timing:",r.slot,379,312,96,106);
    field("Session:",r.sessions,379,330,96,106);
    field("FollowUp Date :",due>0?date(r.next):"—",379,350,96,106);
    field("Amount In Word:",words(Math.floor(paise/100))+(paise%100?" and "+words(paise%100)+" Paise":"")+" Only",30,347,102,237);
    text("Member Sign",24,391,95,9,italic);
    text("Authorized Sign",395,373,160,9,italic,"center");
    text(c.name,388,391,172,9,bold,"center");
    text("Terms and Condition",23,411,290,9.5,bold);
    paragraph(terms,24,424,545,350,italic,9);
    await Promise.all(pending);
  }
  const navy=rgb(.035,.15,.26), teal=rgb(.01,.42,.45), mint=rgb(.36,.91,.84);
  const pale=rgb(.92,.97,.97);
  const width=324, height=440;
  async function cardPage(title:string) {
    const page=await sheet(card,width,height);
    const {p,text,bold,image}=page;
    p.drawRectangle({x:0,y:height-64,width,height:64,color:navy});
    for (const radius of [28,39,50,61,72]) {
      p.drawCircle({x:width+12,y:height+12,size:radius,borderWidth:1.4,borderColor:teal});
    }
    p.drawCircle({x:36,y:height-32,size:22,color:mint});
    p.pushOperators(pushGraphicsState(),...drawEllipsePath({x:36,y:height-32,xScale:21,yScale:21}),clip(),endPath());
    await image(logo,15,11,42,42);
    p.pushOperators(popGraphicsState());
    text(c.name,68,28,205,13,bold,"left",true);
    text(title,68,45,205,9,bold,"left",false,mint);
    p.drawRectangle({x:0,y:0,width,height:5,color:teal});
    return page;
  }
  {
    const {p,text,image,bold,regular,pending}=await cardPage("MEMBER PASS");
    const left=m.photo?77:20;
    if(m.photo)await image(m.photo,20,77,44,44);
    text(m.name,left,97,width-left-20,20,bold,"left",false,navy);
    text("MID "+r.mid,left,116,width-left-20,12,bold,"left",false,teal);
    p.drawRectangle({x:0,y:height-337,width,height:202,color:pale});
    p.drawRectangle({x:81,y:height-310,width:162,height:162,color:rgb(1,1,1)});
    await image(qr,82,149,160,160);
    text("Scan for attendance",0,326,width,11,bold,"center",false,teal);
    text(r.name,20,361,284,14,bold,"left",false,navy);
    text([r.days,r.slot].filter(Boolean).join("   /   "),20,380,284,11,regular,"left",false,navy);
    for(const [x,label,value] of [[20,"START DATE",r.start],[172,"VALID THROUGH",r.end]] as const){
      text(label,x,404,132,8,bold,"left",false,teal);
      text(date(value).replace(/-/g," "),x,421,132,12,bold,"left",false,navy);
    }
    await Promise.all(pending);
  }
  {
    const {p,text,paragraph,bold,regular,pending}=await cardPage("MEMBER GUIDE");
    text("Terms and conditions",20,101,284,21,bold,"left",false,navy);
    const items=terms.map(t=>t.trim()).filter(Boolean);
    if(items.length<=6 && items.every(t=>t.length<=140)){
      const gap=Math.min(62,310/items.length);
      items.forEach((item,i)=>{
        const y=132+i*gap;
        p.drawCircle({x:31,y:height-y+3,size:11,color:pale});
        text(i+1,20,y+1,22,10,bold,"center",false,teal);
        paragraph([item.replace(/^\d+[.)]\s+/,"")],51,y,252,gap-9,regular,11);
      });
    }else{
      paragraph(items,20,128,284,302,regular,11);
    }
    await Promise.all(pending);
  }
  return Promise.all([receipt,card].map(async (doc,i)=>{
    const bytes=await doc.save();
    return new File([new Uint8Array(bytes)],names[i],{type:"application/pdf"});
  }));
}
