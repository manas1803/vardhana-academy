import { useEffect, useState } from "react";
import { ScanFeedback, type ScanResult } from "./CheckInStation";

// Keyboard-wedge scanners type the membership code and finish with Enter.
// Hold only a possible prefix. Return ordinary typing to the current selection
// through the browser's editing pipeline so controlled inputs receive onChange.
type Scan = {code: string; dedicated: boolean};
function listen(enqueue: (scan: Scan) => void) {
  let buffer = "";
  let timer = 0;
  let target: EventTarget | null = null;
  function clear() {
    clearTimeout(timer);
    buffer = "";
    target = null;
  }
  function flush() {
    const text = buffer;
    const field = target;
    clear();
    if (text && field === document.activeElement &&
        (field instanceof HTMLInputElement || field instanceof HTMLTextAreaElement ||
         field instanceof HTMLElement && field.isContentEditable)) {
      document.execCommand("insertText", false, text);
    }
  }
  function keydown(e: KeyboardEvent) {
    if (e.key === "Shift") return;
    if (e.target !== target) flush();
    // The dedicated field supports manual IDs, receipt selection and backdating.
    const dedicated = e.target instanceof HTMLInputElement && e.target.id === "scan";
    if (dedicated && e.target.value) return;
    if (e.ctrlKey || e.metaKey || e.altKey || e.isComposing) return flush();
    if (e.key === "Enter" && /^VA-(?:ST|\d+)-\d+$/i.test(buffer)) {
      e.preventDefault();
      e.stopImmediatePropagation();
      const code = buffer;
      clear();
      enqueue({code, dedicated});
      return;
    }
    if (e.key.length !== 1) return flush();
    if (!/^V(?:A(?:-(?:S|(?:ST|\d+)(?:-\d*)?)?)?)?$/i.test(buffer + e.key) || buffer.length >= 80) {
      flush();
      if (!/^v$/i.test(e.key)) return;
    }
    e.preventDefault();
    e.stopImmediatePropagation();
    target = e.target;
    buffer += e.key;
    clearTimeout(timer);
    timer = window.setTimeout(flush, 100);
  }
  window.addEventListener("keydown", keydown, true);
  window.addEventListener("pointerdown", flush, true);
  window.addEventListener("blur", clear);
  return () => {
    clear();
    window.removeEventListener("keydown", keydown, true);
    window.removeEventListener("pointerdown", flush, true);
    window.removeEventListener("blur", clear);
  };
}

export default function BackgroundScanner({busy,onScan}: {
  busy: boolean;
  onScan: (code: string, notify: (result: ScanResult) => void, dedicated: boolean) => void;
}) {
  const [queue, setQueue] = useState<Scan[]>([]);
  const [notice, show] = useState<ScanResult>();
  useEffect(()=>listen(code=>setQueue(items=>[...items,code])),[]);
  useEffect(()=>{
    if (busy || !queue.length) return;
    setQueue(items=>items.slice(1));
    onScan(queue[0].code, show, queue[0].dedicated);
  },[busy,queue,onScan]);
  useEffect(()=>{
    if (!notice) return;
    const timer = window.setTimeout(()=>show(undefined),4500);
    return ()=>clearTimeout(timer);
  },[notice]);
  return notice ? <div className="scan-toast"><ScanFeedback result={notice}/></div> : null;
}
