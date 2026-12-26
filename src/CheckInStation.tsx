import { useEffect, useRef, useState } from "react";
import { ScanLine, CircleCheck, CircleX } from "lucide-react";
import "./check-in.css";

export type ScanResult = {
  kind: "success" | "error";
  title: string;
  detail: string;
};

let audio: AudioContext | undefined;
export function enableScanAudio() {
  try {
    audio ??= new AudioContext();
    if (audio.state === "suspended") void audio.resume().catch(()=>{});
  } catch { /* Visual confirmation stays available without an audio device. */ }
}

export function scanTone(kind: ScanResult["kind"]) {
  const context = audio;
  if (!context || context.state !== "running") return;
  const notes = kind === "success" ? [660, 880] : [330, 220];
  notes.forEach((frequency,i)=>{
    const tone = context.createOscillator();
    const gain = context.createGain();
    const start = context.currentTime + 0.13*i;
    tone.frequency.value = frequency;
    gain.gain.setValueAtTime(0,start);
    gain.gain.linearRampToValueAtTime(0.13,start+0.012);
    gain.gain.exponentialRampToValueAtTime(0.001,start+0.16);
    tone.connect(gain).connect(context.destination);
    tone.start(start);
    tone.stop(start+0.17);
  });
}

export function ScanFeedback({result}:{result:ScanResult}) {
  const Icon = result.kind === "success" ? CircleCheck : CircleX;
  return <div className={"scan-feedback "+result.kind} role="status" aria-live="polite">
    <Icon aria-hidden="true"/>
    <div><strong>{result.title}</strong><span>{result.detail}</span></div>
  </div>;
}

export default function CheckInStation({logo, name, result, busy, onScan, exit}:{
  logo:string; name:string; result?:ScanResult; busy:boolean;
  onScan:(code:string)=>void; exit:()=>void;
}) {
  const input = useRef<HTMLInputElement>(null);
  const [pending,queue] = useState<string[]>([]);
  const [visible,show] = useState(false);
  const [focused,focus] = useState(document.hasFocus());
  useEffect(()=>{
    const restore = () => {input.current?.focus(); focus(true);};
    const pause = () => {
      focus(false);
      if(input.current) input.current.value="";
    };
    restore();
    window.addEventListener("focus",restore);
    window.addEventListener("blur",pause);
    return ()=>{
      window.removeEventListener("focus",restore);
      window.removeEventListener("blur",pause);
    };
  },[]);
  useEffect(()=>{
    if (!result) return;
    show(true);
    const timer = window.setTimeout(()=>show(false),4500);
    return ()=>clearTimeout(timer);
  },[result]);
  // Process consecutive scans against the latest committed workspace.
  useEffect(()=>{
    if (busy || !pending.length) return;
    queue(items=>items.slice(1));
    onScan(pending[0]);
  },[busy,pending,onScan]);
  return <div className="academy check-in-station" onClick={()=>input.current?.focus()}>
    <section>
      <img src={logo} alt={name}/>
      <h1>Scan your member or staff QR</h1>
      <div className="station-result">
        {visible && result ? <ScanFeedback result={result}/> : <ScanLine size={84} aria-hidden="true"/>}
      </div>
      <form onSubmit={e=>{
        e.preventDefault();
        const field=input.current!;
        const code=field.value.trim();
        field.value="";
        if(code) queue(items=>[...items,code]);
      }}>
        <input ref={input} autoFocus type="password" aria-label="Membership QR scanner"
          autoComplete="off" maxLength={80} onKeyDown={enableScanAudio}
          onFocus={()=>focus(true)} onBlur={()=>focus(false)}/>
      </form>
      <p>{!focused ? "Scanner paused · Click here to resume" : busy || pending.length ? "Recording check-in…" : "Ready to scan"}</p>
    </section>
    <button disabled={busy || !!pending.length} onClick={exit}>Exit and sign out</button>
  </div>;
}
