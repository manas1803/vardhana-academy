import {AccountSecurity, CodeNotice, type AccountProof} from "./AccountSecurity";
import Backups from "./Backups";
import SaleTicket from "./SaleTicket";
import {Attachment,ImageDraft} from "./TemplateImage";
import { ScanLine, Search, Check } from "lucide-react";
import { enableScanAudio, scanTone, ScanFeedback, type ScanResult } from "./CheckInStation";
import PagedTable from "./PagedTable";
import SalesReport from "./SalesReport";
import Expenses from "./Expenses";
import {packageAmounts, paymentAmounts} from "./gst";
import ScheduleForm from "./ScheduleForm";
import BackgroundScanner from "./BackgroundScanner";
import Messaging from "./Messaging";
import {readDays} from "./ScheduleForm";
import {QRCodeCanvas} from "qrcode.react";
import TemplatesEditor, {message as waMessage} from "./TemplatesEditor";
import ReceiptDocuments from "./ReceiptDocuments";
import { base64, openChat } from "./WhatsApp";
import { invoke, isTauri } from "@tauri-apps/api/core";
import { useState, useEffect, useMemo, useRef, type ReactNode } from "react";
import { get, update } from "idb-keyval";
import { QRCodeSVG } from "qrcode.react";
import lightLogo from "./vardhana-light.jpg";
import darkLogo from "./vardhana-dark.jpg";

function Brand({company, dark = false}: {company: Row; dark?: boolean}) {
  const showName = company.photo || company.name !== "Vardhana Swimming Academy";
  return <>
    <div className="academy-brand">
      <img className={company.photo ? "custom-logo" : dark ? "dark-logo" : ""}
        src={company.photo || (dark ? darkLogo : lightLogo)}
        alt={showName ? "" : company.name} />
    </div>
    {showName && (dark ? <h2>{company.name}</h2> : <h1>{company.name}</h1>)}
  </>;
}
import "./academy.css";

type Row = Record<string, any>;
type DB = {
  version: number;
  next: number;
  mid: number;
  receipt: number;
  lastStaff?: number;
  lastLogin?: Record<"AD" | "US", number>;
  tables: Record<string, Row[]>;
};
const key = "academy-v11";
const emptyRows:Row[]=[];
async function openWorkspace(): Promise<DB> {
  if (!isTauri()) return (await get<DB>(key)) || initial;
  const saved = await invoke<DB | null>("load_local");
  if (saved) return saved;
  const migrated = prepareLocalData((await get<DB>(key)) || initial);
  const { tables, ...meta } = migrated;
  try {
    await invoke("save_local", { meta, changes: tables, expected: -1 });
  } catch (error) {
    const concurrent = await invoke<DB | null>("load_local");
    if (!concurrent) throw error;
    return concurrent;
  }
  return (await invoke<DB | null>("load_local")) || migrated;
}
function availableUserLogin(users: Row[]) {
  const taken = new Set(users.map(user => user.login?.toUpperCase()));
  let number = 100;
  while (taken.has("US" + number)) number++;
  return "US" + number;
}

const rules = [
  "All fees paid are non-refundable and non-transferable.",
  "Medical conditions must be disclosed at the time of registration.",
  "Sessions must be used within the validity period. Missed classes are not extended unless approved for valid medical or emergency reasons.",
  "Proper swimwear, discipline and academy rules must be strictly followed.",
  "Management reserves the right to modify schedules, batches or policies when necessary."
].map((line,i)=> (i+1)+". "+line);
const companyDefaults = {
  name: "Vardhana Swimming Academy",
  phone: "+919108132299",
  email: "vardhanaswimmingacademy@gmail.com",
  address: "Sy No,100/1, Opp Indus Bank, Ksrp Road,\nKasavanhalli Road,\nBengaluru",
  gstin: "29AKHPR7393G1ZG",
  terms: rules.join("\n"),
};

function prepareLocalData(db: DB) {
  // Upgrade the old zero default once. An administrator can still explicitly save 0%.
  const company = db.tables.Company?.[0];
  if (company && !company.profileInitialized) {
    for (const [key,value] of Object.entries(companyDefaults)) {
      if (!String(company[key] ?? "").trim()) company[key] = value;
    }
    company.profileInitialized = true;
  }
  if (company && !company.inclusiveGst) {
    if (!Number(company.gst)) company.gst = 5;
    company.inclusiveGst = true;
  }
  const lastLogin = { AD: 99, US: 99, ...db.lastLogin };
  for (const u of db.tables.Users || []) {
    const match = /^(AD|US)(\d+)$/i.exec(u.login);
    if (!match) continue;
    const prefix = match[1].toUpperCase() as "AD" | "US";
    const n = Number(match[2]);
    if (Number.isSafeInteger(n)) lastLogin[prefix] = Math.max(lastLogin[prefix], n);
  }
  // IndexedDB returns a private copy. Persist upgrades with the next save.
  for (const rows of Object.values(db.tables)) {
    for (const row of rows) {
      for (const r of [row, row.member]) {
        if (/^(91)?\d{10}$/.test(r?.phone))
          r.phone = "+91" + String(r.phone).slice(-10);
      }
    }
  }
  return { ...db, lastLogin };
}
const clock = (n: number) => (n % 12 || 12) + ":00 " + (n < 12 ? "AM" : "PM");
const seed = (values: string[]) =>
  values.map((name, i) => ({ name, id: String(i + 1) }));
const initial: DB = {
  version: 0,
  next: 100,
  mid: 1000,
  receipt: 1,
  tables: {
    Company: [{ id: "1", ...companyDefaults, gst: 5, inclusiveGst: true }],
    Days: seed(["Tuesday – Sunday", "Saturday & Sunday", "All days"]),
    Timings: seed(
      Array.from({ length: 14 }, (_, i) => clock(i + 6) + " – " + clock(i + 7)),
    ),
    Ratings: seed(["Cold", "Warm", "Hot", "Expected"]),
    Services: [
      { id: "1", name: "1 hour pool access", price: 300 },
      { id: "2", name: "Cap", price: 200 },
    ],
  },
};
function localDateTime() {
  const d = new Date();
  return new Date(+d - d.getTimezoneOffset() * 60000)
    .toISOString()
    .slice(0, 16);
}
function localDay() {
  return localDateTime().slice(0, 10);
}
function shift(day: string, n: number) {
  const d = new Date(day);
  d.setUTCDate(d.getUTCDate() + n);
  return isNaN(+d) ? "" : d.toISOString().slice(0, 10);
}
const round = (v: number) => Math.round(v * 100) / 100;
const money = (v: number) =>
  "₹" + v.toLocaleString("en-IN", { maximumFractionDigits: 2 });
const sum = (rows: Row[], field: string) =>
  round(rows.reduce((s, r) => s + Number(r[field]), 0));
async function digest(password: string, salt: string) {
  const bytes = (s: string) => new TextEncoder().encode(s);
  const k = await crypto.subtle.importKey(
    "raw",
    bytes(password),
    "PBKDF2",
    false,
    ["deriveBits"],
  );
  return btoa(
    String.fromCharCode(
      ...new Uint8Array(
        await crypto.subtle.deriveBits(
          {
            name: "PBKDF2",
            hash: "SHA-256",
            iterations: 600000,
            salt: bytes(salt),
          },
          k,
          256,
        ),
      ),
    ),
  );
}
function usePhoto(src?:string){
  const [loaded,set]=useState<{key:string;value:string}>();
  const local=src?.startsWith("local-photo:");
  useEffect(()=>{
    if(!src||!local)return;
    let live=true;
    invoke<string>("member_photo",{mid:src.slice(12)}).then(value=>{if(live)set({key:src,value})})
      .catch(()=>{if(live)set({key:src,value:""})});
    return ()=>{live=false};
  },[src,local]);
  return local ? loaded?.key===src ? loaded?.value : undefined : src;
}
function Portrait({src}:{src:string}){
  const value=usePhoto(src);
  return value?<img alt="" src={value}/>:null;
}
function Picture({logo=false,
  src,
  save,
}: {
  logo?:boolean;
  src: string;
  save: (value: string) => void;
}) {
  const video = useRef<HTMLVideoElement>(null);
  const [camera, set] = useState(false);
  useEffect(() => {
    if (!camera) return;
    let closed = false,
      stream: MediaStream | undefined;
    const stop = () => stream?.getTracks().forEach((t) => t.stop());
    navigator.mediaDevices
      .getUserMedia({ video: true })
      .then((s) => {
        stream = s;
        if (closed) stop();
        else video.current!.srcObject = s;
      })
      .catch(() => {
        alert("Camera unavailable. Choose an image file.");
        set(false);
      });
    return () => {
      closed = true;
      stop();
    };
  }, [camera]);
  function capture(
    el: HTMLImageElement | HTMLVideoElement,
    w: number,
    h: number,
  ) {
    if (!w) return;
    const c = document.createElement("canvas"),
      scale = Math.min(1, 640 / Math.max(w, h));
    c.width = w * scale;
    c.height = h * scale;
    c.getContext("2d")!.drawImage(el, 0, 0, c.width, c.height);
    save(logo?c.toDataURL("image/png"):c.toDataURL("image/jpeg",0.82));
    set(false);
  }
  return (
    <div>
      {logo ? <img alt="Company logo" src={src || lightLogo}/> : src && <Portrait src={src} />}
      <input
        type="file"
        accept="image/*"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) {
            const im = new Image();
            im.onload = () => {
              capture(im, im.width, im.height);
              URL.revokeObjectURL(im.src);
            };
            im.src = URL.createObjectURL(f);
          }
        }}
      />
      {camera ? (
        <>
          <video autoPlay ref={video} />
          <button
            type="button"
            onClick={() => {
              const v = video.current!;
              capture(v, v.videoWidth, v.videoHeight);
            }}
          >
            Capture
          </button>
        </>
      ) : (
        <button type="button" onClick={() => set(true)}>
          Camera
        </button>
      )}
      <button
        type="button"
        onClick={() => {
          set(false);
          save("");
        }}
      >
        {logo ? "Use application logo" : "Clear"}
      </button>
    </div>
  );
}
export default function App() {
  const [backupWarning,warnBackup]=useState(false);
  const [channels, setChannels] = useState({wa:false});
  const [db, setDB] = useState<DB>(),
    [uid, login] = useState(""),
    [page, P] = useState("Overview"),
    [mode, M] = useState(""),
    [f, F] = useState<Row>({}),
    [q, Q] = useState(""),
    [from, A] = useState(""),
    [to, B] = useState(""),
    [filter, H] = useState(""),
    [busy, S] = useState(false),
    [error, E] = useState("");
  const today = localDay();
  useEffect(() => {
    if (isTauri()) invoke<typeof channels>("messaging",{action:"mode",params:null})
      .then(setChannels).catch(()=>E("Unable to check messaging settings."));
    openWorkspace()
      .then((d) => setDB(prepareLocalData(d || initial)))
      .catch(() => E("Local database unavailable. Reopen the app."));
    const timer = setInterval(() => setDB((d) => d && { ...d }), 60000);
    return () => clearInterval(timer);
  }, []);
  const compact=!!db?.tables.VisitStats;
  const indexes=useMemo(()=>{
    const result:Record<string,Map<string,Row>>={};
    for(const key of ["Members","Receipts","Staff","Courses"]){
      result[key]=new Map((db?.tables[key]||[]).map(r=>[r.id,r]));
    }
    return result;
  },[db?.tables.Members,db?.tables.Receipts,db?.tables.Staff,db?.tables.Courses]);
  const printMember=mode==="print"?indexes.Members.get(indexes.Receipts.get(f.receipt)?.mid):undefined;
  const printPhoto=usePhoto(printMember?.photo);
  const printable=useMemo(()=>printMember?{...printMember,photo:printPhoto}:undefined,[printMember,printPhoto]);
  const slot=page==="Slot overview";
  const directory=page==="Members" && !mode;
  const staffAttendance = page === "Attendance" && mode === "staff";
  const memberAttendance = page === "Attendance" && !staffAttendance;
  const historyOpen=compact && uid && (directory||memberAttendance||slot||page==="Instructor report");
  const period={from:slot?f.day||today:from,to:slot?f.day||today:to,q:memberAttendance||directory?q:"",slot,directory,uid,filter:directory?filter:""};
  const scope=JSON.stringify([page,period,uid]);
  const [position,move]=useState({scope:"",page:1});
  const number=position.scope===scope?position.page:1;
  const historyKey=JSON.stringify([scope,number,db?.version]);
  const [history,setHistory]=useState<{key:string;rows:Row[];prior:Record<string,number>;total:number;error?:string}>();
  const fetchHistory=async(n:number)=>{
    const result=await invoke<{ids?:string[];rows:Row[];prior:Record<string,number>;total:number}>("history",{request:{...period,page:n}});
    if(result.ids)result.rows=result.ids.map(id=>indexes.Members.get(id)).filter((r):r is Row=>!!r);
    return result;
  };
  useEffect(()=>{
    if(!historyOpen)return;
    let live=true;
    fetchHistory(memberAttendance||directory?number:0).then(result=>{
      if(!live)return;
      if((memberAttendance||directory) && number>Math.max(1,Math.ceil(result.total/8)))move({scope,page:1});
      else setHistory({key:historyKey,...result});
    }).catch(e=>{if(live)setHistory({key:historyKey,rows:[],prior:{},total:0,error:String(e)})});
    return ()=>{live=false};
  },[historyKey,historyOpen]);
  const currentHistory=history?.key===historyKey?history:undefined;
  if (!db) return error ? <p role="alert">{error}</p> : null;
  const data = db,
    rows = (k: string): Row[] => data.tables[k] || emptyRows,
    find = (k: string, id: string) => indexes[k]?indexes[k].get(id):rows(k).find((r) => r.id === id);
  const users = rows("Users"),
    user = find("Users", uid),
    admin = user?.role === "Admin",
    company = rows("Company")[0],
    members = rows("Members"),
    enabledMembers = members.filter(m => !m.inactive),
    inactiveIds = new Set(members.filter(m => m.inactive).map(m => m.id)),
    courses = rows("Courses").filter((r) => r.status === "Active"),
    staff = rows("Staff").filter((r) => r.role === "Instructor");
  const salaryRates = {otRate: company.otRate ?? 100, incentiveRate: company.incentiveRate ?? 200};
  const gstin = company.gstin?.trim() || "";
  const setup = !users.length;
  function go(p: string, m = "", record: Row = {}) {
    P(p);
    M(m);
    F({ ...record });
    Q("");
    A(
      ["Daily sales", "Attendance", "Slot overview", "Instructor report"].includes(p)
        ? today
        : "",
    );
    B(
      ["Daily sales", "Attendance", "Slot overview", "Instructor report"].includes(p)
        ? today
        : "",
    );
    H("");
    E("");
    window.scrollTo(0, 0);
  }
  function edit(p: string, r: Row = {}) {
    if (p === "Members" && !r.id) return enroll("", "", undefined, r);
    go(p, "form", {
      date: today,
      status: "Active",
      discount: 0,
      role: p === "Users" ? "User" : "Instructor",
      ...r,
    });
  }
  const patch = (v: Row) => F({ ...f, ...v });
  async function commit(
    changes: Record<string, Row[]>,
    after: () => void,
    counts: Partial<DB> = {},
    onFailure?: () => void,
    proof?: AccountProof,
  ) {
    S(true);
    const next = {
      ...data,
      next: data.next + 1,
      ...counts,
      version: data.version + 1,
      tables: { ...data.tables, ...changes },
    };
    try {
      if (isTauri()) {
        const { tables, ...meta } = next;
        const delta:Record<string,unknown>={...changes};
        if(proof) delta._accountProof=proof;
        const enrollment=changes.Receipts?.[0];
        if(enrollment && enrollment.id===String(data.receipt) && enrollment.member &&
           !firstReceipt.has(enrollment.mid) && permittedPhone(enrollment.member) &&
           (await invoke<{wa:boolean}>("messaging",{action:"mode",params:null})).wa){
          try {
            const person={...enrollment.member};
            if(person.photo?.startsWith("local-photo:"))
              person.photo=await invoke<string>("member_photo",{mid:enrollment.mid});
            const {generatePair}=await import("./memberPdfs");
            const png=await invoke<string>("registration_qr",{mid:enrollment.mid,receipt:enrollment.id});
            const files=await generatePair({company,member:person,receipt:enrollment,instructor:instructor(enrollment)},png);
            delta._registration={newMember:creating,mid:enrollment.mid,receipt:enrollment.id,files:await Promise.all(files.map(base64))};
          } catch(error) {
            alert("Could not prepare the registration PDFs. Enrollment was not saved. "+String(error));
            return;
          }
        }
        if(compact){
          delta._partial=true;
          for(const k of ["Members","Receipts"])if(changes[k])
            delta[k]=changes[k].filter(r=>indexes[k].get(r.id)!==r);
          if(changes.Staff && f.id && staffId && staffId!==f.id && changes.Staff.some(r=>r.id===staffId))
            delta._staffRename=[f.id,staffId];
        }
        await invoke("save_local", { meta, changes:delta, expected: data.version });
      } else await update<DB>(key, (old) => {
        if ((old?.version || 0) !== data.version) throw Error();
        return next;
      });
      setDB(next);
      after();
    } catch {
      if (onFailure) return onFailure();
      alert(
        "Save failed. Check storage or reopen to load changes from another window.",
      );
    } finally {
      S(false);
    }
  }
  const id = String(data.next);
  function put(p: string, r: Row) {
    return [{ ...r, id: r.id || id }, ...rows(p).filter((x) => x.id !== r.id)];
  }
  const byReceipt = new Map<string, Row[]>();
  for (const a of rows("Attendance")) {
    if (!a.receipt) continue;
    if (!byReceipt.has(a.receipt)) byReceipt.set(a.receipt, []);
    byReceipt.get(a.receipt)!.push(a);
  }
  const visits = (r: Row) => byReceipt.get(r.id) || [];
  const counts=new Map(rows("VisitStats").filter(a=>a.receipt).map(a=>[a.receipt,a]));
  const visitCount=(r:Row):number=>compact?counts.get(r.id)?.used??0:visits(r).length;
  const remaining = (r: Row) => r.sessions - visitCount(r);
  const status = (r: Row) =>
    r.cancel
      ? r.voided?"Voided":r.refund?"Refunded":"Cancelled"
      : inactiveIds.has(r.mid) ? "Member inactive"
      : remaining(r) <= 0 || today > r.end
        ? "Deactive"
        : today < r.start
          ? "Scheduled"
          : "Active";
  const receipts = rows("Receipts").filter((r) => !r.cancel);
  // Keep historical cash and visits for cancellations and refunds. Legacy cancellations stay excluded.
  const ledger = rows("Receipts").filter(r=>!r.cancel || (!r.voided && (r.cancellation || r.refund)));
  const closedMembers = new Set(ledger.filter(r=>r.cancel).map(r=>r.mid));
  const due = (r: Row) => r.cancel ? 0 : round(r.total - sum(r.payments, "paid"));
  const pending = receipts.filter((r) => due(r) > 0);
  const person = (r: Row) => find("Members", r.mid) || r.member;
  const label = (r: Row) =>
    r.id + " · " + r.name + (r.phone ? " · " + r.phone : "");
  const options = (rs: Row[]) => rs.map((r) => [r.id, label(r)]);
  const btn = (title: string, action: () => void, primary = false) => (
    <button
      type="button"
      disabled={busy}
      className={primary ? "main" : ""}
      onClick={action}
    >
      {title}
    </button>
  );
  function field(
    k: string,
    title: string,
    type: string | string[] | string[][] = "text",
    optional = false,
    extra: Row = {},
  ) {
    const props = {
      value: f[k] ?? "",
      required: !optional,
      onChange: (e: any) => patch({ [k]: e.target.value }),
      ...extra,
    };
    return (
      <label key={k}>
        {title}
        {optional ? "" : " *"}
        {Array.isArray(type) ? (
          <select {...props}>
            <option value="">Select…</option>
            {type.map((x) =>
              Array.isArray(x) ? (
                <option key={x[0]} value={x[0]}>
                  {x[1]}
                </option>
              ) : (
                <option key={x}>{x}</option>
              ),
            )}
          </select>
        ) : type === "area" ? (
          <textarea {...props} />
        ) : type === "photo" ? (
          <Picture logo={page==="Company"} src={f[k]} save={(v) => patch({ [k]: v })} />
        ) : type === "tel" ? (
          <span className="phone-input">
            <span>+91</span>
            <input
              type="tel"
              inputMode="numeric"
              autoComplete="tel-national"
              pattern="[0-9]{10}"
              title="Enter 10 digits after +91"
              required={!optional}
              value={(f[k] || "").replace(/^\+91/, "")}
              onChange={(e) => {
                const digits = e.target.value.replace(/\D/g, "");
                const local = digits.replace(/^91(?=\d{10}$)/, "");
                patch({
                  [k]: local ? "+91" + local : "",
                  ...(f.newMember ? { enquiry: "" } : {}),
                });
              }}
            />
          </span>
        ) : (
          <input
            type={type}
            {...(type === "number"
              ? { min: 0, step: 0.01 }
              : {})}
            {...props}
          />
        )}
      </label>
    );
  }
  const name = field("name", "Name"),
    phone = field("phone", "Contact number", "tel"),
    email = field("email", "Email", "email", true),
    address = field("address", "Address", "area", true),
    date = field("date", "Date", "date", false, { max: today }),
    photo = field("photo", "Photo", "photo", true),
    gender = field("gender", "Gender", ["Female", "Male", "Other"]);
  const registration = setup || (!!user && page === "Users");
  const role = setup ? "Admin" : f.role;
  const prior = registration && f.id ? find("Users", f.id) : undefined;
  const allocate = registration && !!role && prior?.role !== role;
  const nextAdmin = (data.lastLogin?.AD ?? 99) + 1;
  const loginId = !registration ? (f.login || "").trim()
    : !allocate ? prior?.login || ""
    : role === "Admin" ? "AD" + nextAdmin : availableUserLogin(users);
  const account = [
    field("login", "User ID", "text", false,
      registration ? { readOnly: true, value: loginId } : {}),
    field("password", "Password", "password", false, { minLength: 8 }),
    field("confirm", "Confirm password", "password"),
  ];
  function form(children: ReactNode, submit: string, action: () => void) {
    return (
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (!busy) action();
        }}
      >
        <div className="fields">{children}</div>
        {!user && !setup ? <div className="sign-in-actions">
          <button disabled={busy} className="main">{submit}</button>
          {btn("Forgot password?",()=>go("Overview","recover"))}
        </div> : <button disabled={busy} className="main">
          {submit}
        </button>}
        {user &&
          btn("Cancel", () =>
            navigate(
              ["Password", "Enrollment", "GST settings", "OT & incentive rates"].includes(page)
                ? page === "Enrollment"
                  ? "Members"
                  : "Overview"
                : page,
            ),
          )}
      </form>
    );
  }
  async function saveUser() {
    const existing = users.find((u) => u.login === loginId);
    if (!setup && !user) {
      if (
        existing &&
        existing.hash === (await digest(f.password, existing.salt))
      ) {
        if(existing.role==="Admin" && isTauri()) {
          invoke<{warning?:string}>("manage_backups",{action:"list",uid:existing.id,password:"",value:"",expected:data.version})
            .then(result=>warnBackup(!!result.warning)).catch(()=>warnBackup(true));
        }
        login(existing.id);
        go("Overview");
      } else alert("Invalid user ID or password");
      return;
    }
    if (!setup && (!admin || !user)) return;
    if (!setup && await digest(f.approval,user!.salt)!==user!.hash) return alert("Incorrect administrator password.");
    if (
      !loginId ||
      (existing && existing.id !== f.id)
    )
      return alert("Choose a unique user ID");
    const record: Row = { ...f, login: loginId };
    delete record.approval;
    if (prior && prior.role!==record.role) {
      delete record.recoveryHash;
      delete record.recoverySalt;
    }
    if (!f.id) {
      if (f.password !== f.confirm) return alert("Passwords must match");
      record.salt = crypto.randomUUID();
      record.hash = await digest(f.password, record.salt);
    }
    delete record.password;
    delete record.confirm;
    if (setup) record.role = "Admin";
    if (record.id === uid && record.role !== "Admin")
      return alert("Keep your own administrator access");
    const counts = allocate && role === "Admin"
      ? { lastLogin: { ...data.lastLogin!, AD: nextAdmin } }
      : {};
    commit({ Users: put("Users", record) }, () => {
      if (setup) login(id);
      go(setup ? "Overview" : "Users");
    }, counts, undefined, setup?undefined:{action:"manage",actor:uid,target:record.id||id,secret:f.approval});
  }
  function security(action: "recover"|"reset"|"generate"|"change", target?:Row) {
    const back=()=>go(action==="reset"?"Users":"Overview");
    return <AccountSecurity key={action} {...{action,target,users,digest,busy}} actor={user} cancel={back}
      save={async(record,proof,code)=>{
        await commit({Users:put("Users",record)},()=>{
          if(action==="recover") go("Overview","",{codeNotice:code,login:record.login});
          else if(action==="generate") go("Password","",{codeNotice:code});
          else {back();alert("Password updated.");}
        },{},()=>{throw Error("Account update failed")},proof);
      }}/>;
  }
  if (!user && !setup && mode==="recover") return <div className="academy auth"><section>
    <Brand company={company}/>{security("recover")}
  </section></div>;
  if (!user && f.codeNotice) return <div className="academy auth"><section>
    <h2>Password updated for {f.login}</h2>
    <CodeNotice code={f.codeNotice} done={()=>go("Overview","",{login:f.login})}/>
  </section></div>;
  if (!user)
    return (
      <div className="academy auth">
        <section>
          <Brand company={company} />
          <p>
            {setup
              ? "Create the first administrator on this device. Use at least 8 characters."
              : "Sign in to your local workspace"}
          </p>
          {form(
            setup ? [name, phone, email, ...account] : account.slice(0, 2),
            setup ? "Create administrator" : "Sign in",
            saveUser,
          )}
          <p><small>© 2026 Manas Pant. All rights reserved.</small></p>
        </section>
      </div>
    );
  const enquiries = rows("Enquiries"),
    matches = enquiries.filter((e) => e.phone === f.phone && !e.mid);
  const ready = !!(staff.length && courses.length && rows("Days").length && rows("Timings").length);
  const creating = page === "Enrollment" && f.newMember;
  const withCourse = ready && (!creating || !f.later);
  const staffNumber = page === "Staff" && f.id
    ? Number(f.id.match(/^ST(\d+)/)?.[1])
    : rows("Staff").reduce((last, row) =>
        Math.max(last, Number(row.id.match(/^ST(\d+)/)?.[1] || 0)), data.lastStaff ?? 99) + 1;
  const staffId = f.role && staffNumber
    ? "ST" + staffNumber + f.role.slice(0, 2).toUpperCase() : "";
  const schemas: Record<string, ReactNode> = {
    Company: [
      name,
      phone,
      email,
      field("website", "Website", "url", true),
      <div key="company-address" className="profile-details">
        {field("address", "Company address", "area", true, { rows: 3 })}
      </div>,
      field("gstin", "GSTIN", "text", true),
      field("gst", "GST (%)", "number", false, { max: 100 }),
      field("terms", "Card rules · one per line", "area", true),
      field("photo", "Logo", "photo", true),
    ],
    Staff: [
      field("staffId", "Staff ID", "text", false, { readOnly: true, value: staffId }),
      name,
      field("date", "Joining date", "date"),
      field("dob", "Birth date", "date", true, { max: today }),
      field("role", "Designation", [
        "Instructor",
        "Manager",
        "Housekeeping",
        "Supervisor",
      ]),
      address,
      phone,
      email,
      field("salary", "Salary ₹", "number", true),
      field("aadhaar", "Aadhaar", "text", true, { pattern: "[0-9]{12}" }),
    ],
    Users: [
      name,
      phone,
      email,
      field("role", "Authority", ["Admin", "User"]),
      ...(f.id ? account.slice(0, 1) : account),
      field("approval","Administrator password","password",false,{autoComplete:"current-password"}),
    ],
    Courses: [
      field("name", "Course name"),
      field("days", "Validity days", "number", false, { min: 1, step: 1 }),
      field("sessions", "Sessions", "number", false, { min: 1, step: 1 }),
      field("fees", "Fees ₹ (including GST)", "number"),
      field("discount", "Max discount ₹", "number"),
      field("status", "Status", ["Active", "Deactive"]),
    ],
    Services: [name, field("price", "Price ₹", "number")],
    Enquiries: [
      phone,
      date,
      name,
      gender,
      address,
      field(
        "source",
        "Heard about",
        ["Social media", "Friends", "Referral", "Other"],
        true,
      ),
      field("course", "Enquiry for", options(courses)),
      field(
        "rating",
        "Rating",
        rows("Ratings").map((r) => r.name),
      ),
      field("follow", "Next follow-up", "date", true),
      field("appointment", "Appointment", "datetime-local", true, {
        readOnly: true,
        value: f.id ? (f.appointment ?? "") : localDateTime(),
        title: "Recorded automatically when the enquiry is saved",
      }),
      field("comment", "Comment", "area", true),
      f.id && field("note", "Add follow-up note", "area", true),
      f.history?.length > 0 && (
        <div key="history">
          <strong>Follow-up history</strong>
          {f.history.map((h: Row, i: number) => (
            <p key={i}>
              {h.date} · {h.by}
              <br />
              {h.text}
            </p>
          ))}
        </div>
      ),
      photo,
      <p key="exec">Executive · {f.executive || user!.name}</p>,
    ],
    Members: [
      <p key="mid">
        Member ID · {f.id || data.mid}
        {f.enquiry && " · Enquiry #" + f.enquiry}
      </p>,
      phone,
      !f.id && matches.length > 0 && (
        <label key="match">
          Add from enquiry
          <select
            value={f.enquiry || ""}
            onChange={(e) => {
              const r = find("Enquiries", e.target.value);
              if (r) convert(r);
              else patch({ enquiry: "", name: "", address: "", gender: "", photo: "", course: "" });
            }}
          >
            <option value="">Select person…</option>
            {matches.map((r) => (
              <option key={r.id} value={r.id}>
                {label(r)}
              </option>
            ))}
          </select>
        </label>
      ),
      name,
      field("gender", "Gender", ["Female", "Male", "Other"]),
      address,
      photo,
    ],
    Ratings: [name],
  };
  function convert(r: Row) {
    const profile = {
      name: r.name,
      phone: r.phone,
      address: r.address,
      gender: r.gender,
      photo: r.photo,
      enquiry: r.id,
      course: courses.find((c) => c.id === r.course)?.id || "",
    };
    if (creating) patch(profile);
    else edit("Members", profile);
  }
  function enroll(mid = "", course = "", renewal?: Row, profile?: Row) {
    if (inactiveIds.has(mid)) return alert("Reactivate this member before enrollment.");
    go("Enrollment", "form", {
      mid,
      course,
      newMember: !!profile || !enabledMembers.length,
      ...profile,
      start: today,
      teacher: renewal?.teacher,
      slot: renewal?.slot,
      days: renewal?.days,
      date: today,
      discount: 0,
      mode: "Cash",
    });
  }
  // Keep staff cards stable across role changes, which only change the ID suffix.
  const staffCode = (record: Row) => "VA-ST-" + record.id.match(/^ST(\d+)/)?.[1];
  function thankEnquirer(record: Row) {
    openChat(record.phone,waMessage(company,"enquiry",record),true,company.waImages?.["enquiry"]);
  }
  function save() {
    if (page === "Company" && !admin) return;
    if (page === "Users") return saveUser();
    if (!f.name?.trim()) return alert("Enter a name");
    if (page === "Courses" && +f.discount > +f.fees)
      return alert("Discount exceeds fees");
    if (page === "Staff") {
      if (!admin || !staffId) return;
      if (f.id && f.role !== "Instructor" && receipts.some(r => r.teacher === f.id))
        return alert("Instructor linked to enrollments");
      const record = { ...f, newCard: !f.id, id: staffId, executive: f.executive || user.name };
      const changes: Record<string, Row[]> = {
        Staff: [record, ...rows("Staff").filter(r => r.id !== f.id)],
      };
      if (f.id && f.id !== staffId) {
        for (const table of ["Receipts", "Attendance"]) {
          if (rows(table).some(r => r.teacher === f.id))
            changes[table] = rows(table).map(r => r.teacher === f.id ? { ...r, teacher: staffId } : r);
        }
      }
      return commit(changes, () => go("Staff", "", f.id ? {} : {card:staffId}), f.id ? {} : { lastStaff: staffNumber });
    }
    commit(
      {
        [page]: put(page, {
          ...f,
          ...(page==="Enquiries" ? {
            acknowledge: !f.id,
            appointment: f.id ? f.appointment : localDateTime(),
          } : {}),
          executive: f.executive || user!.name,
          ...(page === "Enquiries" && f.note?.trim()
            ? {
                note: "",
                history: [
                  { text: f.note.trim(), date: today, by: user!.name },
                  ...(f.history || []),
                ],
              }
            : {}),
        }),
      },
      () => {
        go(page === "Company" ? "Overview" : page);
        if (page === "Enquiries" && !f.id && !channels.wa) thankEnquirer(f);
      },
    );
  }
  function toggleMember(m: Row) {
    if (!admin || busy) return;
    const action = m.inactive ? "Reactivate" : "Deactivate";
    const effect = m.inactive
      ? "Existing dates and session balances still apply."
      : "Attendance, enrollment and session alerts will stop. History and balances will be kept. Course dates will continue to run.";
    if (!confirm(action+" "+m.name+" (MID "+m.id+")?\n\n"+effect)) return;
    commit({Members:put("Members",{...m,inactive:!m.inactive})},()=>{
      H("");
      F({notice:m.name+(m.inactive?" reactivated.":" deactivated.")});
    });
  }
  async function permanentlyDelete(m: Row, password: string) {
    if (!admin || !user || busy || !password || mode!=="delete" || m.id!==f.mid) return;
    S(true);
    E("");
    const mid=m.id;
    const tables={...data.tables,Members:members.filter(x=>x.id!==mid),
      Receipts:rows("Receipts").filter(x=>x.mid!==mid),
      ...(compact?{VisitStats:rows("VisitStats").filter(x=>x.mid!==mid)}:{}),
      Attendance:rows("Attendance").filter(x=>x.mid!==mid),
      BalanceHistory:rows("BalanceHistory").filter(x=>x.mid!==mid),
      Enquiries:enquiries.filter(x=>x.mid!==mid).map(x=>x.ref===mid?{...x,ref:undefined}:x)};
    const next={...data,version:data.version+1,tables};
    try {
      if(isTauri()){
        await invoke("delete_member",{mid,uid,password,expected:data.version});
      }else{
        if(await digest(password,user.salt)!==user.hash){
          E("Incorrect administrator password.");
          return;
        }
        await update<DB>(key,old=>{
          if(old?.version!==data.version)throw Error("Workspace changed");
          return next;
        });
      }
      setDB(next);
      go("Members","",{notice:"MID "+mid+" permanently deleted."});
    } catch(e) {
      E(typeof e==="string"?e:"Deletion failed. Reopen the app to check the latest records.");
    } finally {S(false);}
  }
  function remove(r: Row) {
    if (!admin || page==="Members" || (page === "Users" && r.id === uid)) return;
    if (
      (page === "Staff" && rows("Expenses").some(e=>e.staffKey===staffCode(r))) ||
      (page === "Staff" && rows("StaffAttendance").some(a=>a.code===staffCode(r))) ||
      (page === "Staff" && ["Receipts", "Attendance"].some(k => rows(k).some(x => x.teacher === r.id))) ||
      (page === "Courses" && ["Receipts", "Enquiries"].some(k => rows(k).some(x => x.course === r.id)))
    )
      return alert(
        page==="Staff" ? "This staff member has enrollment, attendance or salary history." : "This course has linked records. You can deactivate the course instead.",
      );
    if (page === "Attendance") {
      const original = receipts.find(x => x.id === r.receipt);
      if (original && original.end >= today && remaining(original) === 0 &&
          receipts.some(x => x.mid === original.mid && x.id !== original.id &&
            x.end >= today && remaining(x) > 0))
        return alert("Removing this check-in would reopen a second package. Complete the current package first.");
    }
    if(compact && page==="Attendance"){
      if(!confirm("Remove check-in for "+r.name+" on "+r.date+" "+r.inTime+" and restore one session?"))return;
      S(true);
      invoke<Row[]>("remove_visit",{uid,id:r.id,expected:data.version}).then(VisitStats=>{
        setDB({...data,version:data.version+1,tables:{...data.tables,VisitStats}});
        F({date:today});
      }).catch(e=>alert(String(e))).finally(()=>S(false));
      return;
    }
    if (
      confirm(
        page === "Attendance"
          ? "Remove check-in for " +
              r.name +
              " on " +
              [r.date,r.inTime].filter(Boolean).join(" ") +
              " and restore one session?"
          : "Delete " + (r.name || r.id) + "?",
      )
    )
      commit(
        {
          [page]: rows(page).filter((x) => x.id !== r.id),
        },
        () => (page === "Attendance" ? F({ date: today }) : navigate(page)),
      );
  }
  const selected = find("Receipts", f.receipt),
    course = find("Courses", f.course),
    member = creating ? {
      id: String(data.mid), name: f.name, phone: f.phone, date: today,
      address: f.address, gender: f.gender,
      photo: f.photo, enquiry: f.enquiry,
    } : find("Members", f.mid);
  function memberChanges(): Record<string, Row[]> {
    if (!creating || !member) return {};
    const enquiry = find("Enquiries", member.enquiry);
    return {
      Members: put("Members", {...member,welcomeOnRegistration:true}),
      ...(enquiry ? { Enquiries: put("Enquiries", { ...enquiry, mid: member.id }) } : {}),
    };
  }
  const rate = Number(company.gst);
  const {total,tax,subtotal} = packageAmounts(Number(course?.fees || 0),Number(f.discount || 0),rate);
  const payingBalance = page === "Balance payment" && selected;
  const paymentRate = payingBalance ? Number(payingBalance.rate || 0) : rate;
  const paidBefore = payingBalance ? sum(payingBalance.payments, "paid") : 0;
  const paymentSplit = paymentAmounts(Number(f.paid || 0),paidBefore,paymentRate);
  const end = shift(f.start, Number(course?.days || 1) - 1);
  const payment = (max: number) => (
    <>
      <label>GSTIN
        <input readOnly value={page === "Balance payment" ? selected?.gstin || gstin : gstin} />
      </label>
      {field("paid", "Amount paid ₹", "number", false, {
        max,
        min: page === "Balance payment" ? 0.01 : 0,
      })}
      {field("mode", "Payment mode", ["Cash", "UPI", "Credit Card"])}
      {date}
      {max > Number(f.paid || 0) &&
        field("next", "Next payment", "date", false, { min: today })}
      <p aria-live="polite" className="form-section">
        {Number(f.paid)>0 && Number(f.paid)<=max && <>
          This payment · Before GST {money(paymentSplit.subtotal)} · Included GST ({paymentRate}%) {money(paymentSplit.tax)}
          <br />
        </>}
        Balance · {money(round(max - (+f.paid || 0)))}
      </p>
    </>
  );
  const installment = {
    paid: +f.paid,
    date: f.date,
    mode: f.mode,
    executive: user!.name,
  };
  function show(r: Row) {
    go("Receipts", "print", { receipt: r.id });
  }
  function storeReceipt(r: Row, newRecord = false) {
    if ((newRecord || r.end > selected?.end) && r.end >= today && remaining(r) > 0) {
      const existing = receipts.find(x => x.mid === r.mid && x.id !== r.id &&
        x.end >= today && remaining(x) > 0);
      if (existing) return alert(
        `Complete the existing package first. ${existing.name} (receipt ${existing.id}) has ${remaining(existing)} sessions left and expires on ${existing.end}.`
      );
    }
    commit(
      {
        ...memberChanges(),
        Receipts: put("Receipts", r),
        ...(!compact && !newRecord && selected
          ? {
              Attendance: rows("Attendance").map((a) =>
                a.receipt === selected.id && !a.teacher
                  ? {
                      ...a,
                      teacher: selected.teacher,
                      instructor: instructor(selected),
                      slot: selected.slot,
                    }
                  : a,
              ),
            }
          : {}),
      },
      () => show(r),
      newRecord ? { receipt: data.receipt + 1, mid: data.mid + (creating ? 1 : 0) } : {},
    );
  }
  function timingOptions() {
    const counts = new Map<string,Set<string>>();
    const selectedDays = readDays(f.days || "");
    for (const r of receipts) {
      if (r.id===f.receipt || inactiveIds.has(r.mid) || remaining(r)<=0 ||
          r.end < (f.start || today) || (f.end && r.start>f.end)) continue;
      const days = readDays(r.days || "");
      if (selectedDays.length && days.length && !days.some(day=>selectedDays.includes(day))) continue;
      if (!counts.has(r.slot)) counts.set(r.slot,new Set());
      counts.get(r.slot)!.add(r.mid);
    }
    return field("slot","Timing", rows("Timings").map(({name})=>{
      const n=counts.get(name)?.size || 0;
      return [name, name+" · "+n+(n===1?" member":" members")];
    }));
  }
  const teacher = field("teacher", "Instructor", options(staff));
  const lookup = (rs: Row[]) =>
    field(
      "receipt",
      "Receipt",
      rs
        .filter(
          (r) =>
            page === "Attendance" ||
            [r.id, label(person(r))].some((v) =>
              v.toLowerCase().includes(q.toLowerCase()),
            ),
        )
        .map((r) => [
          r.id,
          "#" + r.id + " · " + label(person(r)) + " · " + r.name,
        ]),
    );
  const search = (
    <input
      className="search"
      placeholder="Search by name, ID or phone…"
      value={q}
      onChange={(e) => {
        Q(e.target.value);
        if (page !== "Attendance" && mode !== "print") patch({ receipt: "" });
      }}
    />
  );
  const within = (d: string) => (!from || d >= from) && (!to || d <= to);
  const range = (
    <div className="bar">
      <label>
        From
        <input
          type="date"
          value={from}
          onChange={(e) => {
            A(e.target.value);
            if (to && e.target.value > to) B(e.target.value);
          }}
        />
      </label>
      <label>
        To
        <input
          type="date"
          min={from}
          value={to}
          onChange={(e) => B(e.target.value)}
        />
      </label>
    </div>
  );
  function matchesSearch(...values: unknown[]) {
    return (
      !q.trim() ||
      values.some((v) =>
        String(v ?? "")
          .toLowerCase()
          .includes(q.trim().toLowerCase()),
      )
    );
  }
  // Keep the internal account key stable when an authority change replaces the login.
  const displayId = (r: Row) => page === "Users" ? r.login : r.id;
  function grid(
    headers: string,
    rs: Row[],
    cells: (r: Row) => ReactNode[],
    filtered = false,
    title?: string,
  ) {
    const list = filtered || (compact&&directory)
      ? rs
      : rs.filter((r) =>
          matchesSearch(
            displayId(r),
            r.name,
            r.phone,
            r.mid,
            r.contact,
            r.course && find("Courses", r.course)?.name,
            r.comment,
            r.rating,
          ),
        );
    return (
      <PagedTable title={title} key={[page,headers,q,from,to,filter].join("/")} headers={headers.split("|")}
        rows={list} cells={cells} remote={compact&&(memberAttendance||directory)?{
          page:number,total:currentHistory?.total??0,setPage:n=>move({scope,page:n}),all:async()=>(await fetchHistory(0)).rows
        }:undefined} />
    );
  }
  const titles: Record<string, string> = {
    Courses: "Add Course Name",
    Staff: "Staff registration",
    Users: "User registration",
    Password: "Change password",
    Company: "Company profile",
    Days: "Instructor days",
    Timings: "Instructor timings",
    Services: "Sales services",
    Members: "Members",
    Enquiries: "Enquiries",
  };
  const fields: Record<string, string> = {
    Enquiries: "phone date gender course rating follow comment source address executive mid",
    Members: "phone date gender address",
    Courses: "days sessions fees discount status",
    Staff: "role phone date email salary",
    Users: "role phone email",
    Services: "price",
  };
  // Receipt numbers increase on registration and renewal. Keep even cancelled cards as member identifiers.
  const firstReceipt = new Map<string,string>();
  for (const r of rows("Receipts")) {
    if (+r.id < Number(firstReceipt.get(r.mid) ?? Infinity)) firstReceipt.set(r.mid,r.cardId || r.id);
  }
  const qr = (r: Row) => "VA-" + r.mid + "-" + firstReceipt.get(r.mid);
  function scanMember(code: string) {
    if (!code.startsWith("VA-")) return code;
    const [,mid,receipt] = code.split("-");
    return code === `VA-${mid}-${receipt}` && (firstReceipt.get(mid)===receipt || find("Receipts",receipt)?.mid === mid) ? mid : "";
  }
  const instructor = (r: Row) => find("Staff", r.teacher)?.name || r.instructor;
  function permittedPhone(m:Row) {
    return !m.inactive && m.phone && /^\+91\d{10}$/.test(m.phone) ? m.phone : "";
  }
  const actions:Record<string,string>={cancellation:"Cancel membership",refund:"Refund payment",voided:"Void incorrect receipt"};
  const paidPaise=(r:Row)=>r.payments.reduce((n:number,p:Row)=>n+Math.round(Number(p.paid)*100),0);
  async function deleteEntry(r:Row,password:string,index:number|null){
    if(!admin||!user||busy||!password||r.cancel)return;
    S(true);
    try{
      const whole=index===null;
      const remaining=rows("Receipts").filter(x=>!whole||x.id!==r.id);
      let changed:Row[]=[];
      if(isTauri()){
        changed=await invoke<Row[]>("delete_receipt_entry",{uid,password,expected:data.version,id:r.id,installment:index});
      }else{
        if(await digest(password,user.salt)!==user.hash)throw Error("Incorrect administrator password.");
        if(whole){
          if(visits(r).length)throw Error("Review attendance before deleting.");
          const next=remaining.filter(x=>x.mid===r.mid).sort((a,b)=>+a.id- +b.id)[0];
          if(next)changed=[{...next,cardId:firstReceipt.get(r.mid)}];
        }else{
          changed=[{...r,registrationDate:index===0?r.registrationDate??r.payments[0]?.date:r.registrationDate,
            payments:r.payments.filter((_:Row,i:number)=>i!==index)}];
        }
      }
      const Receipts=remaining.map(x=>changed.find(c=>c.id===x.id)??x);
      if(isTauri()){
        setDB({...data,version:data.version+1,tables:{...data.tables,Receipts}});
        go("Receipts");
      }else await commit({Receipts},()=>go("Receipts"));
    }catch(e){alert(String(e))}
    finally{S(false)}
  }
  function ticket(r: Row) {
    const m = printable??person(r);
    if(printMember?.photo && printPhoto===undefined)return <p>Loading member card...</p>;
    const paid = sum(r.payments,"paid");
    const paidSplit = paymentAmounts(paid,0,Number(r.rate || 0));
    let prior = 0;
    const message = [
      company.name,
      "Receipt #" + r.id + " · MID " + r.mid,
      m.name + (m.phone ? " · " + m.phone : ""),
      r.name + " · " + r.sessions + " sessions",
      r.start + " to " + r.end,
      r.days + " · " + r.slot,
      "Instructor: " + instructor(r),
      "Fees " + money(+r.fees) + " · Discount " + money(r.discount),
      (r.gstin || gstin) ? "GSTIN " + (r.gstin || gstin) : "",
      "Subtotal " + money(round(r.total-r.tax)) + " · GST (" + r.rate + "%) " + money(r.tax),
      "Total including GST " + money(r.total) + " · Balance " + money(due(r)),
      "Paid " + money(paid) + " · Before GST " + money(paidSplit.subtotal) + " · Included GST " + money(paidSplit.tax),
      ...r.payments.map((p: Row) => {
        const split = paymentAmounts(Number(p.paid),prior,Number(r.rate || 0));
        prior = round(prior + Number(p.paid));
        return [p.date,p.mode+" "+money(p.paid),"Includes GST "+money(split.tax),p.details,p.executive]
          .filter(Boolean).join(" · ");
      }),
      due(r) ? "Next payment " + (r.next || "—") : "",
      ...(r.cancel?[status(r),...Object.keys(actions).filter(k=>r[k]).map(k=>
        [actions[k],r[k].at,r[k].by,k==="refund"?money(r[k].paise/100)+" "+r[k].method:"",r[k].reason].filter(Boolean).join(" - "))]:["Card ID "+qr(r)]),
    ].join("\n");
    return (
      <>
        <div className="paper">
          <img src={company.photo || lightLogo} alt="" />
          <h2>{company.name}</h2>
          <div style={{whiteSpace:"pre-line"}}>{company.address}</div>
          <p>
            {company.phone} {company.email} {company.website}
          </p>
          <div className="bar">
            {m.photo && <img src={m.photo} />}
            <strong>
              {m.name} · {m.phone}
              <br />
              #MID {m.id}
            </strong>
            {!r.cancel&&<QRCodeSVG value={qr(r)} marginSize={4} size={152} />}
          </div>
          <p style={{ whiteSpace: "pre-line" }}>{message}</p>
          {company.terms
            ?.split("\n")
            .filter(Boolean)
            .slice(0, 5)
            .map((s: string, i: number) => (
              <div className="receipt-term" key={i}>{s}</div>
            ))}
        </div>
        {r.cancel ? btn("Print record", () => window.print(), true) :
          <ReceiptDocuments key={r.id} disabled={busy} code={qr(r)} company={company}
            member={m} receipt={{...r,gstin:r.gstin || gstin}} instructor={instructor(r)}/>}

        {btn("All receipts", () => go("Receipts"))}
        {status(r) === "Active" &&
          btn("Go to attendance", () =>
            go("Attendance", "", { code: qr(r), date: today }),
          )}

      </>
    );
  }
  function scanResult(result: ScanResult, extra: Row = {}) {
    F({date: f.date, result, ...extra});
    requestAnimationFrame(()=>document.querySelector<HTMLInputElement>("#scan")?.focus());
    scanTone(result.kind);
  }
  function checkIn(scanned?: string, notify?: (result: ScanResult) => void) {
    if (busy) return;
    enableScanAudio();
    const report = notify ? (result: ScanResult) => {
      notify(result);
      scanTone(result.kind);
    } : scanResult;
    const fail = (detail: string) => report({kind:"error",title:"Check-in unsuccessful",detail});
    const code = (scanned ?? f.code ?? "").trim().toUpperCase();
    const date = notify ? localDay() : f.date;
    if (!date || date > localDay()) return fail("Choose a valid attendance date.");
    if (/^VA-ST-\d+$/.test(code) || (!scanned && /^ST\d+[A-Z]+$/.test(code))) {
      const staffMember = rows("Staff").find(r=>staffCode(r)===code || r.id===code);
      if (!staffMember) return fail("Staff member not found.");
      const inTime = new Date().toTimeString().slice(0,8);
      return commit({StaffAttendance:put("StaffAttendance",{
        date,inTime,code:staffCode(staffMember),staffId:staffMember.id,name:staffMember.name,role:staffMember.role
      })},()=>report({kind:"success",title:"Staff check-in successful",
        detail:[staffMember.name,date,inTime].join(" · ")},{date}),
        {},()=>fail("Could not save staff attendance."));
    }
    if (scanned !== undefined && !/^VA-\d+-\d+$/.test(code))
      return fail("Use a Vardhana member or staff QR code.");
    if(compact){
      const match=/^VA-(\d+)-(\d+)$/.exec(code);
      const request={mid:match?.[1]??code,card:match?.[2],date,expected:data.version,now:Date.now()};
      S(true);
      invoke<{visit:Row;used:number;end:string}>("check_in",{request}).then(({visit,used})=>{
        const left=visit.sessionsLeft;
        const prev=counts.get(visit.receipt);
        const stat={mid:visit.mid,receipt:visit.receipt,used,date:prev && prev.date>date?prev.date:date,
          today:(prev?.today||0)+Number(date===today)};
        const VisitStats=[stat,...rows("VisitStats").filter(x=>x.receipt!==visit.receipt)];
        setDB({...data,version:data.version+1,next:data.next+1,tables:{...data.tables,VisitStats}});
        report({kind:"success",title:"Check-in successful",detail:[
          visit.name,date,
          left+(left===1?" session left":" sessions left")].join(" \u00b7 ")},{date});
        if(!notify){A(date);B(date);Q("");}
      }).catch(e=>{
        fail(String(e));
      }).finally(()=>S(false));
      return;
    }
    const mid = scanMember(code);
    if (!mid || !find("Members",mid)) return fail("Member not found. Check the code or contact reception.");
    if (inactiveIds.has(mid)) return fail("This member is inactive. Contact reception.");
    const now = Date.now();
    const courses = receipts.filter(r=>r.mid === mid);
    const valid = courses.filter(r=>r.start <= date && date <= r.end);
    const eligible = valid.filter(r=>remaining(r)>0);
    if (!eligible.length) {
      if (valid.length) return fail("No sessions remaining. Contact reception.");
      if (courses.length && courses.every(r=>r.end < date)) return fail("Membership expired. Contact reception.");
      return fail("No active course for this date. Contact reception.");
    }
    // Legacy overlaps use the package expiring first, matching the desktop scanner.
    const r = eligible.sort((a,b) => a.end.localeCompare(b.end) || Number(a.id)-Number(b.id))[0];
    const left = remaining(r)-1;
    const memberName = person(r).name;
    commit({
      Attendance: put("Attendance", {
        recordedAt: now,
        sessionsLeft: left,
        milestone: left===0 ? "finished" : left===4 || (left<4 && !visits(r).length) ? "low" : undefined,
        inTime: new Date(now).toTimeString().slice(0,8),
        mid, receipt:r.id, date, name:memberName, teacher:r.teacher,
        instructor:instructor(r), slot:r.slot,
      }),
    }, () => {
      report({kind:"success", title:"Check-in successful",
        detail: [memberName, date,
          left + (left === 1 ? " session left" : " sessions left")].join(" \u00b7 ")},
        {date});
      if (!notify) { A(date); B(date); Q(""); }
    }, {}, ()=>fail("Could not save attendance. Ask reception to reopen the app."));
  }
  const receiptIndex = new Map(ledger.map(r => [r.id, r]));
  const validVisits = compact ? currentHistory?.rows??[] : rows("Attendance").filter(a =>
    a.receipt ? receiptIndex.has(a.receipt) : !!a.sourceCourse);
  const active = receipts.filter((r) => status(r) === "Active");
  const follow = enquiries.filter(
    (e) => !e.mid && e.follow && e.follow <= today,
  );
  const renew = receipts
    .filter(
      (r) =>
        !inactiveIds.has(r.mid) && find("Members", r.mid) && status(r) === "Active" && r.end <= shift(today, 7),
    )
    .filter(
      (r) =>
        !receipts.some(
          (x) =>
            x.mid === r.mid &&
            (x.end > r.end || (x.end === r.end && +x.id > +r.id)),
        ),
    );
  const sales = rows("Sales").filter((s) =>
    admin ? within(s.date) : s.date === today,
  );
  const lines = rows("Services")
    .filter((s) => +f["qty" + s.id] > 0)
    .map((s) => ({
      ...s,
      qty: +f["qty" + s.id],
      amount: round(s.price * f["qty" + s.id]),
    }));
  const shortDate = (date: string) => date ? new Date(date).toLocaleDateString("en-GB", {
      day: "numeric", month: "short", year: "numeric", timeZone: "UTC",
    }) : "—";
  const enrollmentHeaders = "MID|Member|Phone|Receipt|Course|Instructor|Days|Time slot|Start|End|Status|Sessions left|Total sessions|Extension";
  function enrollmentCells(r: Row): ReactNode[] {
    const m = person(r);
    const state = status(r);
    return [r.mid, m.name, m.phone, r.id, r.name, instructor(r), r.days, r.slot,
      r.start, r.end, <span className="receipt-state" data-state={state}>{state}</span>,
      remaining(r), r.sessions, r.reason];
  }
  function slotOverview() {
    const day = f.day || today;
    const weekday = new Date(day+"T12:00:00").toLocaleDateString("en-US",{weekday:"long"});
    const groups = new Map<string,{id:string; assigned:Set<string>; present:Set<string>; visits:number; coaches:Set<string>}>();
    function group(slot: string) {
      const id = slot || "Unrecorded";
      if (!groups.has(id)) groups.set(id,{id,assigned:new Set(),present:new Set(),visits:0,coaches:new Set()});
      return groups.get(id)!;
    }
    rows("Timings").forEach(t=>group(t.name));
    const used = new Map<string,number>(Object.entries(currentHistory?.prior??{}));
    for(const a of validVisits) {
      if(a.date<day) {
        used.set(a.receipt,(used.get(a.receipt)||0)+1);
        continue;
      }
      if(a.date!==day) continue;
      const r=receiptIndex.get(a.receipt);
      if(filter && (a.teacher || r?.teacher)!==filter) continue;
      const bucket=group(a.slot || r?.slot);
      bucket.present.add(a.mid);
      bucket.visits++;
    }
    let unknown = 0;
    for(const r of receipts) {
      if (inactiveIds.has(r.mid) || day<r.start || day>r.end || (used.get(r.id)||0)>=r.sessions ||
        (filter && r.teacher!==filter)) continue;
      const days = readDays(r.days || "");
      if (!days.length) unknown++;
      if (!days.includes(weekday)) continue;
      const bucket = group(r.slot);
      bucket.assigned.add(r.mid);
      if(instructor(r)) bucket.coaches.add(instructor(r));
    }
    function minutes(label:string){
      const match=label.match(/^(\d{1,2}):(\d{2})\s*(am|pm)?/i);
      if(!match)return Infinity;
      const hour=Number(match[1]);
      return 60*(match[3]?hour%12+(match[3].toLowerCase()==="pm"?12:0):hour)+Number(match[2]);
    }
    const slots=[...groups.values()].sort((a,b)=>minutes(a.id)-minutes(b.id));
    const busyFrom = 21;
    const moderateFrom = 10;
    return <>
      <h2>{weekday} &middot; {shortDate(day)}</h2>
      <p>Scheduled members per slot &middot; Empty 0 &middot; Light 1&ndash;{moderateFrom-1} &middot; Moderate {moderateFrom}&ndash;{busyFrom-1} &middot; Busy {busyFrom}+</p>
      <p>{!slots.some(t=>t.assigned.size) && "No members scheduled for this view. "}Repeat scans count as separate check-ins.</p>
      {!!unknown && <p>{unknown} enrollments excluded because their weekdays are unknown.</p>}
      <PagedTable headers={["Time slot","Scheduled members","Members present","Check-ins","Instructors"]} rows={slots}
        cells={t=>[t.id,t.assigned.size,t.present.size,t.visits,[...t.coaches].join(", ")]}
        cards={t=>{
          const count = t.assigned.size;
          const level = count >= busyFrom ? "Busy" : count >= moderateFrom ? "Moderate" : count > 0 ? "Light" : "Empty";
          const ratio = Math.min(count / busyFrom, 1);
          return <div className="slot-face" data-level={level}>
            <strong>{t.id}</strong>
            <div><b>{t.assigned.size}</b> scheduled <small>{level}</small></div>
            <div className="slot-meter"><i style={{width:ratio*100+"%"}}/></div>
            <span>{t.present.size} present &middot; {t.visits} check-ins</span>
            <span>{[...t.coaches].join(", ")||"No assigned instructor"}</span>
            {t.id!=="Unrecorded" && btn("View report",()=>{
              go("Instructor report","",{day,slot:t.id}); H(filter); A(day); B(day);
            })}
          </div>
        }}/>
    </>;
  }
  function instructorReport() {
    const roster = receipts.filter(
      (r) =>
        (!f.state || status(r) === f.state) &&
        (!filter || filter === r.teacher) &&
        (!f.slot || r.slot === f.slot) &&
        (!q || matchesSearch(label(person(r)), r.name, r.id)),
    );
    const checked = validVisits.filter((a) => {
      if (!within(a.date)) return false;
      const r = receiptIndex.get(a.receipt);
      if (!r) return !f.state && (!f.slot || f.slot === a.slot) && (!filter || filter === a.teacher) &&
        matchesSearch(a.name, a.mid, a.sourceCourse, q && find("Members", a.mid)?.phone);
      return (
        (!filter || filter === (a.teacher || r.teacher)) &&
        (!f.slot || f.slot === (a.slot || r.slot)) &&
        (!f.state || status(r) === f.state) &&
        (!q || matchesSearch(label(person(r)), r.name, r.id))
      );
    });
    const timings = Array.from(
      new Set([
        ...rows("Timings").map((r) => r.name),
        ...receipts.map((r) => r.slot).filter(Boolean),
        ...validVisits.map((a) => a.slot).filter(Boolean),
      ]),
    );
    return (
      <>
        <div className="fields">
          {field("slot", "Time slot", timings, true)}
          {field(
            "state",
            "Enrollment status",
            ["Active", "Scheduled", "Deactive", "Member inactive"],
            true,
          )}
        </div>
        {search}
        <h2>Attendance period</h2>
        {range}
        <p>
          {new Set(roster.map((r) => r.mid)).size} students · {roster.length}{" "}
          enrollments · {checked.length} check-ins in period
        </p>
        <h2>Assigned students</h2>
        <p>Assignments are current. The date range applies to check-ins only.</p>
        <div className="receipt-list assigned-students">
          {grid(
            enrollmentHeaders + (admin ? "|Actions" : ""),
            roster,
            (r) => [
              ...enrollmentCells(r),
              ...(admin ? [
                <div className="receipt-actions">
                  {btn("Reassign", () => go("Receipts", "edit", { ...r, receipt: r.id }))}
                </div>,
              ] : []),
            ],
            true,
          )}
        </div>
        <h2>Attendance in period</h2>
        {grid(
          "Date|MID|Student|Instructor|Time slot",
          checked,
          (a) => {
            const r = receiptIndex.get(a.receipt);
            return [
              a.date,
              a.mid,
              a.name,
              a.instructor || (r && instructor(r)),
              a.slot || r?.slot || "Unrecorded",
            ];
          },
          true,
        )}
      </>
    );
  }
  function screen(): ReactNode {
    if(page==="Password") {
      if(admin && f.codeNotice) return <CodeNotice code={f.codeNotice} done={()=>go("Password")}/>;
      if(admin && mode==="generate") return security("generate",user);
      return <>
        {security("change",user)}
        {admin && <div className="recovery-notice">
          <strong>Offline administrator recovery</strong>
          <p>{user?.recoveryHash?"A one-time recovery code is active. Replace it if you lost it.":"Generate a code now so you can reset your password offline."}</p>
          {btn("Generate recovery code",()=>go("Password","generate"))}
        </div>}
      </>;
    }
    if(page==="Users" && admin && mode==="reset") return security("reset",find("Users",f.target));
    if(page==="Users" && admin && mode==="deleteUser") {
      const target=find("Users",f.target);
      if(!target || target.id===uid)return null;
      return form(<>{field("approval","Administrator password","password")}<p>Delete account {target.login}?</p></>,"Delete account",async()=>{
        if(await digest(f.approval,user!.salt)!==user!.hash)return alert("Incorrect administrator password.");
        commit({Users:users.filter(u=>u.id!==target.id)},()=>go("Users"),{},undefined,
          {action:"manage",actor:uid,target:target.id,secret:f.approval});
      });
    }
    if(historyOpen && currentHistory?.error)return <p role="alert">Unable to load attendance. {currentHistory.error}</p>;
    if(historyOpen && !currentHistory && !directory && page!=="Attendance")return <p>Loading attendance...</p>;
    if(mode==="correct" && admin && selected && !selected.cancel){
      const r=selected, linked=visitCount(r);
      const whole=f.entry==="whole";
      const payment=r.payments[Number(f.entry)];
      return <form className="receipt-adjust" onSubmit={e=>{
        e.preventDefault();
        if(whole?linked:!payment)return;
        const input=e.currentTarget.elements.namedItem("approval") as HTMLInputElement;
        const password=input.value; input.value="";
        void deleteEntry(r,password,whole?null:Number(f.entry));
      }}>
        <h2>Delete incorrect entry</h2>
        <strong>Receipt #{r.id} &middot; {person(r).name} &middot; {r.name}</strong>
        <p>Package {money(r.total)} &middot; Paid {money(paidPaise(r)/100)} &middot; {linked} check-ins</p>
        <label>Entry to delete
          <select required value={f.entry??""} onChange={e=>patch({entry:e.target.value})}>
            <option value="">Select an incorrect entry</option>
            {r.payments.map((p:Row,i:number)=><option key={i} value={i}>Payment {i+1} - {p.date} - {money(p.paid)} {p.mode}</option>)}
            <option value="whole" disabled={!!linked}>Entire receipt and all its payments</option>
          </select>
        </label>
        {!!linked&&<p>Review linked check-ins in Attendance before deleting the entire receipt.</p>}
        {f.entry&&<p className="adjust-impact">{whole?
          "Permanently delete this enrollment and all its payments from reports. The member profile and other receipts stay intact.":
          "Permanently delete this payment of "+money(payment.paid)+". The package and attendance stay intact. Updated balance due is "+money(round(due(r)+Number(payment.paid)))+"."}</p>}
        <label>Administrator password<input name="approval" type="password" required autoComplete="off"/></label>
        <button className="danger" disabled={busy||!f.entry} type="submit">{whole?"Permanently delete receipt":"Permanently delete payment"}</button>
        {btn("Go back",()=>go(page))}
      </form>
    }
    if (page === "Instructor report" || page === "Slot overview") {
      const report = page==="Instructor report";
      return <div className="report">
        <div className="class-filters">
          <label>Instructor<select value={filter} onChange={e=>H(e.target.value)}>
            <option value="">All instructors</option>
            {staff.map(t=><option key={t.id} value={t.id}>{t.name}</option>)}
          </select></label>
          {!report && <label>Planning date<input type="date" value={f.day || today}
            onChange={e=>patch({day:e.target.value})}/></label>}
          {btn("Reset filters",()=>go(page,"",{report}))}
          {btn("Print report",()=>window.print())}
        </div>
        {report ? instructorReport() : slotOverview()}
      </div>;
    }
    if (page === "Backup & Restore" && admin) return <Backups onSuccess={()=>warnBackup(false)} uid={uid} version={data.version} busy={busy} setBusy={S}/>;
    if (page === "WhatsApp templates" && admin) return <TemplatesEditor
      company={company} busy={busy}
      save={(waTemplates,waImages,done)=>commit({Company:put("Company",{...company,waTemplates,waImages})},done)}/>;
    if (page === "WhatsApp settings" && admin) return <Messaging company={company} uid={uid} onMode={setChannels}/>;
    if (page === "Expenses" && admin)
      return <Expenses initialPayroll={mode==="payroll"} today={today} staff={rows("Staff")} entries={rows("Expenses")}
        staffKey={staffCode} rates={salaryRates} busy={busy} save={(entry,done)=>{
          if (!admin || busy) return;
          const updated = put("Expenses",{...entry, recordedBy:user.login});
          // Installments share a monthly breakdown, but each keeps its own payment amount.
          commit({Expenses:entry.pay ? updated.map(e=>
            e.category==="Salary" && e.period===entry.period && e.staffKey===entry.staffKey
              ? {...e,rate:entry.rate,pay:entry.pay} : e) : updated}, done);
        }} remove={entry=>{
          if (!admin || busy) return;
          commit({Expenses:rows("Expenses").filter(x=>x.id!==entry.id)},()=>{});
        }}/>;
    if (page === "Sales report" && admin)
      return <SalesReport uid={compact?uid:undefined} receiptRows={data.tables.Receipts} today={today} academy={company.name} receipts={ledger}
        history={rows("BalanceHistory")} sales={rows("Sales")} expenses={rows("Expenses")}
        members={members} enquiries={enquiries} status={status} due={due} />;
    if (page === "OT & incentive rates" && admin)
      return form(<>
        {field("otRate","Rate per OT unit (₹)","number",false,{max:10000000})}
        {field("incentiveRate","Rate per incentive (₹)","number",false,{max:10000000})}
        <p className="form-section">Rates are saved with the first payment for each staff member and salary month. Later installments keep those rates.</p>
      </>, "Save OT & incentive rates", ()=>{
        commit({Company:put("Company",{...company,otRate:Number(f.otRate),incentiveRate:Number(f.incentiveRate)})},
          ()=>go("Expenses","payroll"));
      });
    if (page === "GST settings" && admin)
      return form(<>
        <label>GSTIN<input readOnly value={gstin} /></label>
        {field("gst", "GST (%)", "number", false, { max: 100 })}
        <p className="form-section">Course fees include GST. Discounts reduce the total before GST is calculated. The new rate applies to future enrollments and renewals. Existing receipts and balances stay the same.</p>
      </>, "Save GST rate", () => {
        commit({ Company: put("Company", { ...company, inclusiveGst:true, gst: Number(f.gst) }) }, () => go("Overview"));
      });
    if (page === "Overview") {
      const customers = new Set(pending.map(r=>r.mid)).size;
      const week = shift(today,-6);
      const latest = new Map<string,string>();
      const overviewVisits=compact?rows("VisitStats").filter(a=>a.receipt?receiptIndex.has(a.receipt):a.linked):validVisits;
      for (const a of overviewVisits) {
        if (a.date <= today && a.date > (latest.get(a.mid)||"")) latest.set(a.mid,a.date);
      }
      const absenceCutoff = shift(today,-7);
      const established = new Set(active.filter(r=>r.start <= absenceCutoff).map(r=>r.mid));
      const absent = enabledMembers.filter(m=>established.has(m.id) && (latest.get(m.id)||"") <= absenceCutoff);
      const appointments = enquiries.filter(e=>e.appointment?.slice(0,10)===today)
        .sort((a,b)=>a.appointment.localeCompare(b.appointment));
      const callbacks = enabledMembers.filter(m=>m.callback && m.callback<=today);
      const newMembers = enabledMembers.filter(m=>m.date>=week && m.date<=today);
      const ending = renew.filter(r=>r.end===today);
      const received = new Map<string,number>();
      let admissions=0, renewals=0, balances=0;
      const first = new Map<string,number>();
      for(const r of ledger) first.set(r.mid,Math.min(first.get(r.mid)??Infinity,Number(r.id)));
      function collect(payment:Row,amount:number){
        if(payment.date!==today || !Number.isFinite(Number(amount)) || !Number(amount)) return;
        const method=payment.mode || payment.method || "Unspecified";
        received.set(method,(received.get(method)||0)+Math.round(amount*100));
      }
      let refundedToday=0;
      for(const r of ledger){
        if(r.refund?.date===today) refundedToday+=r.refund.paise;
        if((r.registrationDate??r.payments[0]?.date)===today) {
          if(first.get(r.mid)===Number(r.id)) admissions++;
          else renewals++;
        }
        r.payments.forEach((payment:Row,i:number)=>{
          if((i||r.registrationDate) && payment.date===today && +payment.paid>0) balances++;
          if(admin) collect(payment,payment.paid);
        });
      }
      for(const payment of rows("BalanceHistory")){
        if(payment.date===today && +payment.paid>0) balances++;
        if(admin) collect(payment,payment.paid);
      }
      if(admin) for(const sale of rows("Sales")) collect(sale,sale.total);
      const contact = (m:Row,key:string)=>permittedPhone(m) && btn("WhatsApp",()=>
        openChat(m.phone,waMessage(company,key,m),true,company.waImages?.[key]));
      const tasks:[string,Row[],string,(r:Row)=>ReactNode[]][]=[
        ["Absent ≥ 7 days",absent,"MID|Member|Phone|Last check-in|Actions",m=>[
          m.id,m.name,m.phone,latest.get(m.id)||"No check-in",contact(m,"absent")]],
        ["Ending today",ending,"MID|Member|Phone|Course|Remaining|Actions",r=>[
          r.mid,person(r).name,person(r).phone,r.name,remaining(r),btn("Renew",()=>enroll(r.mid,courses.find(c=>c.id===r.course)?.id,r))]],
        ["Appointments",appointments,"Time|Name|Phone|Comment|Actions",e=>[
          e.appointment.slice(11,16),e.name,e.phone,e.comment,btn("Review",()=>edit("Enquiries",e))]],
        ["New members (7 days)",newMembers,"MID|Member|Phone|Joined|Actions",m=>[
          m.id,m.name,m.phone,m.date,btn("Review",()=>edit("Members",m))]],
        ["Member follow-ups",callbacks,"MID|Member|Phone|Due|Reason|Actions",m=>[
          m.id,m.name,m.phone,m.callback,m.callbackNote,btn("Review",()=>edit("Members",m))]],
      ];
      const [task,list,headers,cells]=tasks.find(([name])=>name===f.desk) || tasks.find(([,rs])=>rs.length) || tasks[0];
      return (
        <>
          {admin && !user?.recoveryHash && <div className="recovery-notice" role="status">
            <strong>Set up password recovery</strong>
            <p>Go to <b>Change password</b> and select <b>Generate recovery code</b>.
              Save the code somewhere private so you can reset your password offline.
              You can keep your current password.</p>
            {btn("Go to Change password",()=>navigate("Password"),true)}
          </div>}
          {admin && backupWarning && <p role="alert">Check your backups. The automatic backup or folder check failed. {btn("Review backups",()=>go("Backup & Restore"))}</p>}
          <div className="overview-day">
            <div><strong>Today at the academy</strong>
              <div className="day-values">{[
                ["Enquiries",enquiries.filter(e=>e.date===today).length],["Admissions",admissions],
                ["Renewals",renewals],["Balance payments",balances]
              ].map(([title,value])=><span key={title}><b>{value}</b>{title}</span>)}</div>
            </div>
            {admin && <div><strong>Collected today &nbsp; {money([...received.values()].reduce((a,b)=>a+b,0)/100)}</strong>
              <div className="day-values">{received.size ? [...received].map(([method,value])=>
                <span key={method}><b>{money(value/100)}</b>{method}</span>):"No payments recorded"}</div>
              {refundedToday>0 && <p>Refunds {money(refundedToday/100)} &middot; Net {money(([...received.values()].reduce((a,b)=>a+b,0)-refundedToday)/100)}</p>}
            </div>}
          </div>
          <div className="metrics">
            {[
              ["Members", members.length, "Members"],
              [
                "Active members with receipts",
                new Set(active.map((r) => r.mid)).size,
                "Instructor report",
              ],
              [
                "Attendance today",
                compact?overviewVisits.reduce((n,a)=>n+(a.today||0),0):validVisits.filter((a) => a.date === today).length,
                "Attendance",
              ],
              ["Enquiry follow-ups", follow.length, "Enquiries"],
              ["Renewal follow-ups", renew.length, "Receipts"],
              [
                "Balance · " +
                  customers +
                  (customers===1?" customer":" customers"),
                money(
                  sum(
                    pending.map((r) => ({ v: due(r) })),
                    "v",
                  ),
                ),
                "Balance payment",
              ],
            ].map(([t, v, p]) => (
              <button
                key={t}
                onClick={() => {
                  navigate(String(p));
                  if (p === "Enquiries") F({ stage: "Due" });
                  if (p === "Receipts") patch({ renewals: true });
                  if (p === "Instructor report") F({ report: true, state: "Active" });
                }}
              >
                {t}
                <b>{v}</b>
              </button>
            ))}
          </div>
          {admin && (!courses.length || !staff.length) && (
            <p>
              Before enrollment, add an active course and register an instructor
              under Staff registration.
            </p>
          )}
          <h2 className="reminders-heading">Daily reminders</h2>
          <div className="desk-tabs">{tasks.map(([name,rs])=>
            <button key={name} aria-pressed={task===name} onClick={()=>patch({desk:name})}>
              {name} <b>{rs.length}</b>
            </button>)}</div>
          {list.length ? grid(headers,list,cells,true) : <p>No matching records for {task.toLowerCase()}.</p>}
          {grid("MID|Member|Phone|Receipt|Outstanding|Next payment|", pending, (r) => [
            r.mid, person(r).name, person(r).phone,
            r.id,
            money(due(r)),
            r.next || "—",
            btn("Collect", () =>
              go("Balance payment", "", {
                receipt: r.id,
                date: today,
                mode: "Cash",
              }),
            ),
          ], false, "Outstanding payments")}
          {grid("Name|Phone|Follow-up|", follow, (r) => [
            r.name,
            r.phone,
            r.follow,
            btn("Follow up", () => edit("Enquiries", r)),
          ], false, "Enquiries due")}
          {grid("MID|Member|Phone|Course|End date|Remaining|", renew, (r) => [
            r.mid, person(r).name, person(r).phone,
            r.name,
            r.end,
            remaining(r),
            <>{btn("Renew", () =>
              enroll(r.mid, courses.find((c) => c.id === r.course)?.id, r),
            )}</>,
          ], false, "Memberships ending within 7 days")}
        </>
      );
    }
    if (page==="Members" && mode==="delete" && member && admin) {
      const count=(table:string)=>rows(table).filter(r=>r.mid===member.id).length;
      const linked=rows("Receipts").filter(r=>r.mid===member.id);
      return <form className="member-delete" onSubmit={e=>{
        e.preventDefault();
        const input=e.currentTarget.elements.namedItem("adminPassword") as HTMLInputElement;
        const password=input.value;
        input.value="";
        void permanentlyDelete(member,password);
      }}>
        <h2>Permanently delete {member.name}?</h2>
        <strong>MID {member.id} · {member.phone || "No phone recorded"}</strong>
        <p>This removes the member and these records from the local database.</p>
        <ul>
          <li>{linked.length} enrollment receipts, including cancelled receipts</li>
          <li>{linked.reduce((n,r)=>n+r.payments.length,0)} receipt payments and {count("BalanceHistory")} historical payments</li>
          <li>{compact?rows("VisitStats").filter(a=>a.mid===member.id).reduce((n,a)=>n+a.used,0):count("Attendance")} attendance records</li>
          <li>{count("Enquiries")} linked enquiries</li>
        </ul>
        <p>Linked message history and imported source rows will also be removed. Existing backups, spreadsheets and exported PDFs will remain.</p>
        <p><strong>This cannot be undone.</strong> Deactivate the member instead to retain their history.</p>
        <label>Administrator password ({user!.login})
          <input name="adminPassword" type="password" autoComplete="current-password" required disabled={busy}/>
        </label>
        {error && <p role="alert">{error}</p>}
        {btn("Cancel",()=>go("Members"))}
        <button className="danger" disabled={busy}>{busy?"Deleting…":"Confirm permanent deletion"}</button>
      </form>;
    }
    if (page === "Members" && mode === "cards" && member)
      return (
        <>
          <h2>{label(member)}</h2>
          {grid(
            "Receipt|Course|Start|End|Status|",
            receipts.filter((r) => r.mid === member.id),
            (r) => [
              r.id,
              r.name,
              r.start, r.end,
              status(r),
              btn("View QR", () => show(r)),
            ],
          )}
          {btn("Back to members", () => go("Members"))}
        </>
      );
    if (schemas[page] || (admin && (page === "Days" || page === "Timings"))) {
      if (mode === "form" && (page === "Days" || page === "Timings"))
        return <ScheduleForm kind={page} busy={busy}
          current={f.id ? {id:f.id, name:f.name} : undefined}
          options={rows(page).map(({id,name})=>({id,name}))}
          onCancel={()=>go(page)}
          onSave={name=>commit({
            [page]: put(page, {...find(page,f.id), id:f.id, name, executive:f.executive || user!.name})
          },()=>go(page))}/>;
      if (mode === "form")
        return form(
          schemas[page],
          "Save",
          save,
        );
      const keys = fields[page]?.split(" ") || [];
      const photos = rows(page).some(r=>!!r.photo);
      const summaries = new Map<string, { course: Row; balance: number }>();
      if (page === "Members") {
        const priority = (r: Row) => status(r) === "Active" ? 2 : status(r) === "Scheduled" ? 1 : 0;
        for (const r of receipts) {
          const summary = summaries.get(r.mid) ?? { course: r, balance: 0 };
          const current = summary.course;
          if (priority(r) > priority(current) ||
              (priority(r) === priority(current) && r.end > current.end)) summary.course = r;
          summary.balance += Math.max(0, due(r));
          summaries.set(r.mid, summary);
        }
      }
      const card = page==="Staff" && find("Staff",f.card);
      function memberState(m: Row) {
        const summary = summaries.get(m.id);
        return m.inactive ? "Inactive" : summary ? status(summary.course) : closedMembers.has(m.id) ? "Closed" : m.snapshotStatus || "Not enrolled";
      }
      function memberCells(m: Row) {
        const summary = summaries.get(m.id);
        return [
          summary?.course.end || m.snapshotEnd || "—",
          money(round(summary?.balance ?? (closedMembers.has(m.id)?0:m.snapshotBalance) ?? 0)),
          m.inactive ? <strong className="member-inactive">Inactive</strong> : memberState(m),
        ];
      }
      return (
        <>
          {card && <div className="staff-card">
            <QRCodeCanvas id="staff-qr" size={480} style={{width:160,height:160}} marginSize={4} value={staffCode(card)}/>
            <div><h2>{card.name} · {card.id}</h2>
            <p>{channels.wa ? "New staff cards are sent through the WhatsApp queue." : "Download the QR and attach it to the WhatsApp draft."}</p>
            {btn("Download QR",()=>{
              const link=document.createElement("a");
              link.download=card.id+".png";
              link.href=document.querySelector<HTMLCanvasElement>("#staff-qr")!.toDataURL();
              link.click();
            })}
            {btn("Open WhatsApp",async ()=>{
              try {
                const canvas = document.querySelector<HTMLCanvasElement>("#staff-qr")!;
                const blob = await new Promise<Blob|null>(resolve=>canvas.toBlob(resolve));
                if(!blob) throw Error();
                await navigator.clipboard.write([new ClipboardItem({"image/png":blob})]);
                patch({cardNote:"QR copied. Paste it in WhatsApp with Ctrl+V."});
              } catch { patch({cardNote:"Download the QR and attach the image in WhatsApp."}); }
              openChat(card.phone,waMessage(company,"staff",card),true);
            })}
            <Attachment src={company.waImages?.staff}/>
            {f.cardNote && <p role="status">{f.cardNote}</p>}
            {btn("Close card",()=>F({}))}</div>
          </div>}
          {page === "Members" ? <>
            <div className="directory-toolbar">
              <div className="member-filters" role="group" aria-label="Member filters">
                <label>Search{search}</label>
                {admin && <label>Member status
                  <select value={filter} onChange={e=>H(e.target.value)}>
                    <option value="">All members</option>
                    <option value="enabled">Enabled</option>
                    <option value="inactive">Inactive</option>
                  </select>
                </label>}
              </div>
              {btn("Add member", () => edit(page), true)}
            </div>
            {admin && f.notice && <p role="status">{f.notice}</p>}
          </> : page === "Enquiries" ? (
            <div className="directory-toolbar">
              <div className="enquiry-filters" role="group" aria-label="Enquiry filters">
                <label>Search{search}</label>
                <label>Filter by
                  <select value={filter || "date"} onChange={(e) => H(e.target.value)}>
                    <option value="date">Enquiry date</option>
                    <option value="follow">Next follow-up</option>
                  </select>
                </label>
                {field("stage", "Enquiry status", ["Open", "Due", "Converted"], true)}
                {range}
              </div>
              {btn("Add enquiry", () => edit(page), true)}
            </div>
          ) : (
            <div className="directory-toolbar">
              <label style={{maxWidth:380}}>Search{search}</label>
              {admin && btn("New", () => edit(page), true)}
            </div>
          )}
          {grid(
            ["ID", "Name", ...(page === "Members" ? ["End date", "Balance", "Status"] : []), ...keys, ...(photos?["Photo"]:[]), "Actions"].join("|"),
            compact&&directory ? currentHistory?.rows??[] : rows(page).filter(
              (r) =>
                page==="Members" ? (admin ? (!filter || !!r.inactive===(filter==="inactive")) : !r.inactive) :
                page !== "Enquiries" ||
                (within(r[filter || "date"]) &&
                  (!f.stage ||
                    (f.stage === "Due"
                      ? follow.includes(r)
                      : f.stage === "Open"
                        ? !r.mid
                        : !!r.mid))),
            ),
            (r) => [
              displayId(r),
              r.name,
              ...(page === "Members" ? memberCells(r) : []),
              ...keys.map((k) =>
                k === "course" ? find("Courses", r.course)?.name : r[k],
              ),
              ...(photos ? [r.photo && <Portrait src={r.photo}/>]:[]),
              <>
                {page === "Members" && (
                  <>
                    {!r.inactive && !["Active","Scheduled"].includes(memberState(r)) &&
                      btn("Enroll", () => enroll(r.id))}
                    {summaries.has(r.id) &&
                      btn("Smart card", () =>
                        go("Members", "cards", { mid: r.id }),
                      )}
                  </>
                )}
                {page==="Staff" && btn("Staff QR",()=>F({card:r.id}))}
                {page==="Enquiries" && btn("WhatsApp",()=>thankEnquirer(r))}
                {page === "Enquiries" &&
                  r.mid &&
                  btn("MID " + r.mid, () => {
                    go("Members");
                    Q(r.mid);
                  })}
                {page === "Enquiries" &&
                  !r.mid &&
                  btn("Convert", () => convert(r))}
                {(admin || page === "Enquiries") &&
                  btn("Edit", () => edit(page, r))}
                {admin && page==="Users" && r.role==="User" && btn("Reset password",()=>go("Users","reset",{target:r.id}))}
                {admin && (page==="Members" ? <>
                  {btn(r.inactive?"Reactivate":"Deactivate",()=>toggleMember(r))}
                  <button type="button" className="danger" disabled={busy}
                    onClick={()=>go("Members","delete",{mid:r.id})}>Permanently delete</button>
                </> : page==="Users" ? r.id!==uid && btn("Delete",()=>go("Users","deleteUser",{target:r.id})) : btn("Delete", () => remove(r)))}
              </>,
            ],
          )}
        </>
      );
    }
    if (page === "Enrollment")
      return (
        <>
          {enabledMembers.length > 0 && (
            <div className="member-switch">
              {btn("New member", () => patch({ newMember: true }), creating)}
              {btn("Existing member", () => patch({ newMember: false }), !creating)}
            </div>
          )}
          {!ready && <p>Course setup is incomplete. You can save a member now and enroll later.</p>}
          {!creating && !ready ? null : form(
            <>
              {creating ? schemas.Members : <>
              {field(
                "memberSearch",
                "Find by name, MID or phone",
                "search",
                true,
                {
                  onChange: (e: any) =>
                    patch({ memberSearch: e.target.value, mid: "" }),
                },
              )}
              {field(
                "mid",
                "Member",
                options(
                  enabledMembers.filter((m) =>
                    label(m)
                      .toLowerCase()
                      .includes((f.memberSearch || "").trim().toLowerCase()),
                  ),
                ),
              )}
              {member && (
                <p>
                  {label(member)}
                  <br />
                  {active
                    .filter((r) => r.mid === member.id)
                    .map((r) => r.name + " until " + r.end)
                    .join(", ") || "No active enrollment"}
                </p>
              )}
              </>}
              {creating && ready && (
                <label className="later">
                  <input type="checkbox" checked={!!f.later}
                    onChange={(e) => patch({ later: e.target.checked })} />
                  Save member only and enroll later
                </label>
              )}
              {withCourse && <>
              <h2 className="form-section">Course and schedule</h2>
              {field("course", "Course name", options(courses))}
              {teacher}
              {field(
                "days",
                "Days",
                rows("Days").map((r) => r.name),
              )}
              {timingOptions()}
              {field("start", "Start date", "date", false, { min: today })}
              <p>
                Receipt #{data.receipt} · {user!.name}
                <br />
                Previous balance{" "}
                {money(
                  sum(
                    pending
                      .filter((r) => r.mid === member?.id)
                      .map((r) => ({ v: due(r) })),
                    "v",
                  ),
                )}
              </p>
              {course && (
                <>
                  <p>
                    Validity period · {course.days} days · {course.sessions}{" "}
                    sessions
                    <br />
                    Ends {end} · Fees including GST {money(+course.fees)}
                  </p>
                  {field(
                    "discount",
                    "Discount ₹ · max " + course.discount,
                    "number",
                    false,
                    { max: course.discount },
                  )}
                  <p>
                    Subtotal {money(subtotal)} · Included GST ({rate}%) {money(tax)} · Total {money(total)}
                  </p>
                  <h2 className="form-section">Payment</h2>
                  {payment(total)}
                </>
              )}
              </>}
            </>,
            creating ? (withCourse ? "Save member and enroll" : "Save member") : "Submit Enrollment",
            () => {
              if (creating) {
                if (!f.name?.trim()) return alert("Enter a name");
                if (members.some((m) => m.phone === f.phone &&
                    m.name.trim().toLowerCase() === f.name.trim().toLowerCase()) &&
                    !confirm("This name and phone already exist. Create another member?")) return;
                if (!withCourse) {
                  return commit(memberChanges(), () => {
                    go("Members");
                    Q(String(data.mid));
                  }, { mid: data.mid + 1 });
                }
              }
              if (member?.inactive) return alert("Reactivate this member before enrollment.");
              if (course && member)
                storeReceipt(
                  {
                    id: String(data.receipt),
                    mid: member.id,
                    member,
                    name: course.name,
                    course: f.course,
                    fees: course.fees,
                    discount: +f.discount,
                    gstin,
                    rate,
                    tax,
                    total,
                    sessions: +course.sessions,
                    start: f.start,
                    end,
                    days: f.days,
                    slot: f.slot,
                    teacher: f.teacher,
                    instructor: find("Staff", f.teacher)?.name,
                    payments: [installment],
                    next: f.next,
                  },
                  true,
                );
            },
          )}
        </>
      );
    if (page === "Balance payment" || page === "Validity extension") {
      const pay = page === "Balance payment";
      return (
        <>
          {search}
          {form(
            <>
              {lookup(pay ? pending : receipts.filter(r=>!inactiveIds.has(r.mid)))}
              {selected && (
                <>
                  <p>
                    {label(person(selected))}
                    <br />
                    {selected.name} · {selected.start} to {selected.end}
                    <br />
                    {remaining(selected)} of {selected.sessions} left · Paid{" "}
                    {money(sum(selected.payments, "paid"))} · Due{" "}
                    {money(due(selected))}
                  </p>
                  {pay ? (
                    payment(due(selected))
                  ) : (
                    <>
                      {field("extra", "Extension days", "number", false, {
                        min: 1,
                        step: 1,
                      })}
                      {field("until", "End date", "date", false, {
                        min: shift(selected.end, 1),
                        value: shift(selected.end, +f.extra || 0),
                        onChange: (e: any) =>
                          patch({
                            extra:
                              (Date.parse(e.target.value) -
                                Date.parse(selected.end)) /
                              86400000,
                          }),
                      })}
                      {field("reason", "Extension reason")}
                    </>
                  )}
                </>
              )}
            </>,
            pay ? "Record payment" : "Extend validity",
            () => {
              if (selected)
                storeReceipt(
                  pay
                    ? {
                        ...selected,
                        payments: [...selected.payments, installment],
                        next: f.next,
                      }
                    : {
                        ...selected,
                        end: shift(selected.end, +f.extra),
                        reason: f.reason,
                      },
                );
            },
          )}
        </>
      );
    }
    if (page === "Attendance") {
      const entries = staffAttendance ? rows("StaffAttendance").filter(a=>within(a.date) && matchesSearch(a.staffId,a.name,a.role)) : [];
      const list = staffAttendance ? [] : compact?validVisits:validVisits.filter(
        (a) =>
          within(a.date) &&
          matchesSearch(
            a.mid,
            a.name,
            find("Members", a.mid)?.phone,
            a.receipt,
          ),
      );
      return (
        <div className="attendance-page">
          <div className="attendance-heading">
            <h2><ScanLine size={21}/>Check-in</h2>
            <span>Member and staff QR codes accepted</span>
          </div>
          <form className="checkin-controls" onSubmit={e=>{e.preventDefault();checkIn();}}>
            {field("code", "Scan QR or enter MID / staff ID", "text", false, {
              id: "scan", autoFocus: true, autoComplete: "off", placeholder:"Scan a card or type an ID",
              onKeyDown: enableScanAudio,
              onChange: (e: React.ChangeEvent<HTMLInputElement>) =>
                patch({code:e.target.value, receipt:"", result:undefined}),
            })}
            {field("date","Check-in date","date",false,{max:today,
              onChange:(e:React.ChangeEvent<HTMLInputElement>)=>patch({date:e.target.value,receipt:"",result:undefined})})}
            <button className="main" disabled={busy}><Check size={18}/>Mark attendance</button>
          </form>
          {f.result && <ScanFeedback result={f.result}/>}
          <div className="desk-tabs attendance-tabs" role="group" aria-label="Attendance history">
            <button aria-pressed={memberAttendance} onClick={()=>{M("");Q("");}}>Member attendance</button>
            <button aria-pressed={staffAttendance} onClick={()=>{M("staff");Q("");}}>Staff attendance</button>
          </div>
          <div className="attendance-heading history-title">
            <h2>Attendance history</h2>
            {staffAttendance ? <span>{new Set(entries.map(a=>a.code)).size} staff &middot; {entries.length} check-ins</span> :
            <span>{currentHistory?.total??list.length} {(currentHistory?.total??list.length)===1 ? "walk-in" : "walk-ins"}</span>}
          </div>
          <div className="history-filters">
            <label>{staffAttendance ? "Search staff" : "Search members"}<div><Search size={16}/>{search}</div></label>
            {range}
            <button type="button" onClick={()=>{A(today);B(today);Q("");}}>Today</button>
          </div>
          {staffAttendance ? grid("Staff ID|Name|Designation|Date|Time"+(admin?"|Actions":""),entries,
            a=>[a.staffId,a.name,a.role,a.date,a.inTime,...(admin?[btn("Delete",()=>{
              if(confirm("Remove this staff check-in?")) commit({StaffAttendance:rows("StaffAttendance").filter(x=>x.id!==a.id)},()=>{});
            })]:[])],true) : grid(
            "MID|Member|Date|Time|Instructor|Time slot|Sessions left|Total sessions|Receipt" + (!channels.wa ? "|WhatsApp" : "") + (admin ? "|Actions" : ""),
            list,
            (a) => {
              const r = find("Receipts", a.receipt);
              const sessions = r?.sessions ?? a.sessions;
              return [
                a.mid, a.name, a.date, a.inTime, a.instructor || (r && instructor(r)),
                a.slot || r?.slot, r ? remaining(r) : a.remaining, sessions,
                r?.id || "Unlinked",
                ...(!channels.wa ? [r && !r.cancel && a.milestone && remaining(r)===a.sessionsLeft &&
                  permittedPhone(person(r)) && btn(a.sessionsLeft ? "Low sessions" : "Ends today",()=>
                    openChat(person(r).phone,waMessage(company,a.sessionsLeft?"low":"end0",
                      {...person(r),course:r.name,remaining:a.sessionsLeft,end:a.date}),true,company.waImages?.[a.sessionsLeft?"low":"end0"]))] : []),
                ...(admin ? [!a.sourceCourse && btn("Delete", () => remove(a))] : []),
              ];
            },
            true,
          )}
        </div>
      );
    }
    if (page === "Daily sales") {
      const s = find("Sales", f.sale);
      if (s)
        return (
          <>
            <SaleTicket sale={s} company={company} gstin={s.gstin || gstin} money={money}/>
            <details><summary>Item details and Excel export</summary>
              {grid("Item|Price|Qty|Amount", s.lines, (l) => [
                l.name,
                money(+l.price),
                l.qty,
                money(l.amount),
              ])}
            </details>
            {btn("Print", () => window.print(), true)}
            {btn("New sale", () => go(page))}
          </>
        );
      return (
        <>
          {form(
            <>
              {name}
              {phone}
              {rows("Services").map((r) =>
                field(
                  "qty" + r.id,
                  r.name + " · " + money(+r.price) + " × qty",
                  "number",
                  true,
                  { step: 1 },
                ),
              )}
            </>,
            "Total & print · " + money(sum(lines, "amount")),
            () => {
              if (!lines.length) return alert("Enter a quantity");
              commit(
                {
                  Sales: put("Sales", {
                    gstin,
                    executive: user!.name,
                    name: f.name,
                    phone: f.phone,
                    date: today,
                    time: new Date().toLocaleString(),
                    lines,
                    total: sum(lines, "amount"),
                  }),
                },
                () => {
                  go(page, "print", { sale: id });
                  setTimeout(() => window.print(), 250);
                },
              );
            },
          )}
          {admin && range}
          <h2>
            {admin ? "Sales in range" : "Today"} · {money(sum(sales, "total"))}
          </h2>
          {grid("Date|Time|Name|Total|", sales, (r) => [
            r.date, r.time?.split(/,\s*/).pop(),
            r.name,
            money(r.total),
            btn("View", () => go(page, "print", { sale: r.id })),
          ])}
        </>
      );
    }
    if (mode === "print" && selected) return ticket(selected);
    if (mode === "edit" && selected)
      return form(
        <>
          {teacher}
          {timingOptions()}
          {field("end", "End date", "date", false, {
            min: [selected.start, counts.get(selected.id)?.date||"", ...visits(selected).map((a) => a.date)]
              .sort()
              .pop(),
          })}
        </>,
        "Save receipt",
        () =>
          storeReceipt({
            ...selected,
            end: f.end,
            slot: f.slot,
            teacher: f.teacher,
          }),
      );

    const list: Row[] = (
      page === "Cancelled receipts"
        ? rows("Receipts").filter((r) => r.cancel)
        : f.renewals
          ? renew
          : receipts
    )
      .filter((r) => !filter || status(r) === filter)
      .map((r) => ({ ...r, contact: label(person(r)) }));
    const cancelled = page === "Cancelled receipts";
    return (
      <div className="receipt-list">
        <div className="receipt-filters">
        {search}
        {!cancelled && <select aria-label="Receipt status" value={filter} onChange={(e) => H(e.target.value)}>
          <option value="">All statuses</option>
          {["Active", "Scheduled", "Deactive", "Member inactive"]
            .map((x) => [x, x])
            .map(([k, v]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ))}
        </select>}
        </div>
        {grid(
          enrollmentHeaders + "|Total|Due" + (cancelled ? "|Paid|Refund|Method|Action date|Recorded by|Reason|Actions" : "|Actions"),
          list,
          (r) => {
            const balance = due(r);
            const event=r.voided||r.refund||r.cancellation;
            const menuId = "receipt-options-" + r.id;
            return [
              ...enrollmentCells(r), money(r.total), money(balance),
              ...(cancelled ? [
                money(paidPaise(r)/100),r.refund?money(r.refund.paise/100):"-",r.refund?.method,event?.at,event?.by,event?.reason,
                <div className="receipt-actions">{btn("View record",()=>show(r))}</div>
              ] : [
              <div className="receipt-actions">
                {btn("View QR", () => show(r))}
                {admin && (
                  <>
                    <button type="button" aria-label={"More actions for receipt " + r.id}
                      title="More actions" disabled={busy} popoverTarget={menuId}
                      onClick={e=>{
                        const rect = e.currentTarget.getBoundingClientRect();
                        const menu = document.getElementById(menuId)!;
                        menu.style.right = Math.max(8,window.innerWidth-rect.right)+"px";
                        const above = window.innerHeight-rect.bottom < 265;
                        menu.style.top = above ? "auto" : rect.bottom+5+"px";
                        menu.style.bottom = above ? window.innerHeight-rect.top+5+"px" : "auto";
                      }}>•••</button>
                    <div id={menuId} popover="auto" className="receipt-menu"
                      onClick={e=>e.currentTarget.hidePopover()}>
                    {btn("Edit", () =>
                      go("Receipts", "edit", { ...r, receipt: r.id }),
                    )}
                    {!inactiveIds.has(r.mid) && btn("Extend", () =>
                      go("Validity extension", "", { receipt: r.id }),
                    )}
                    {btn("Delete incorrect entry",()=>go("Receipts","correct",{receipt:r.id}))}
                    </div>
                  </>
                )}
              </div>]),
            ];
          },
        )}
      </div>
    );
  }
  function navigate(p: string) {
    if ((page==="Instructor report" && p==="Slot overview") || (page==="Slot overview" && p==="Instructor report")) {
      go(p,"",{day:f.day}); H(filter); return;
    }
    if (p === "OT & incentive rates" && admin) go(p,"form",salaryRates);
    else if (p === "GST settings" && admin) go(p, "form", { gst: company.gst });
    else if (p === "Company" && admin) go(p, "form", {
      ...company, gstin, address: company.address ?? companyDefaults.address,
    });
    else if (p === "Password") go(p);
    else if (p === "Enrollment") enroll();
    else
      go(
        p,
        "",
        p === "Attendance" || p === "Balance payment"
          ? { date: today, mode: "Cash" }
          : {},
      );
  }
  const groups = [
    [
      "Workspace",
      "Overview",
      "Enquiries",
      "Members",
      "Attendance",
      "Slot overview",
      "Instructor report",
    ],
    [
      "Payments",
      "Receipts",
      "Balance payment",
      ...(rows("Receipts").some(r=>r.cancel)?["Cancelled receipts"]:[]),
      ...(admin ? ["Validity extension"] : []),
    ],
    ["Sales", "Daily sales", ...(admin ? ["Sales report", "Services", "Expenses"] : [])],
    ...(admin
      ? [
          [
            "Administration",
            "Company",
            "Courses",
            "Staff",
            "Users",
            "Password",
            "Backup & Restore",
          ],
          ["Academy settings", "Days", "Timings", "Ratings", "GST settings", "OT & incentive rates", "WhatsApp settings", "WhatsApp templates"],
        ]
      : []),
  ];
  return (
    <div className="academy">
      <ImageDraft/>
      <BackgroundScanner busy={busy} onScan={(code, notify, dedicated) =>
        checkIn(code, dedicated && page === "Attendance" ? undefined : notify)}/>
      <aside>
        <Brand company={company} dark />
        {groups.map(([title, ...items]) => (
          <div key={title}>
            <small>{title}</small>
            {items.map((p) => (
              <button
                key={p}
                disabled={busy}
                className={(page === "Enrollment" ? "Members" : page) === p ? "selected" : ""}
                onClick={() => navigate(p)}
              >
                {titles[p] || p}
              </button>
            ))}
          </div>
        ))}
      </aside>
      <main>
        <header>
          <div className="workspace-title">
            <img src={lightLogo} alt="Vardhana Swimming Academy" />
            {today} · Local workspace
          </div>
          <span>
            {user!.name} · {user.role}{" "}
            {!admin && btn("Change password",()=>go("Password"))}
            {btn("Sign out", () => {
              login("");
              go("Overview");
            })}
          </span>
        </header>
        <div className="bar">
          <h1>{page === "Enrollment" ? (creating ? "Add member" : "Enroll member") : titles[page] || page}</h1>

          {page === "Overview" && (
            <>
              <form className="desk-search" onSubmit={e=>{
                e.preventDefault();
                const term=String(new FormData(e.currentTarget).get("term")||"").trim();
                navigate("Members"); Q(term);
              }}><input name="term" aria-label="Find member" placeholder="Name, MID or phone"/><button>Find member</button></form>
              {btn("Add enquiry", () => edit("Enquiries"))}
              {btn("Add member", () => edit("Members"), true)}
            </>
          )}
        </div>
        <section key={page + mode}>{screen()}</section>
        <footer className="app-credits">Vardhana Academy · Developed by Manas Pant · © 2026</footer>
      </main>
    </div>
  );
}
