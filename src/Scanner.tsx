import { useEffect, useRef, useState } from "react";
import jsQR from "jsqr";

export default function Scanner({
  onRead,
}: {
  onRead: (code: string) => void;
}) {
  const [enabled, set] = useState(false);
  const video = useRef<HTMLVideoElement>(null);
  const latest = useRef(onRead);
  latest.current = onRead;
  useEffect(() => {
    if (!enabled) return;
    let done = false,
      stream: MediaStream | undefined,
      timer = 0;
    const stop = () => {
      done = true;
      window.clearTimeout(timer);
      stream?.getTracks().forEach((t) => t.stop());
    };
    const canvas = document.createElement("canvas");
    const ctx = canvas.getContext("2d", { willReadFrequently: true })!;
    const read = () => {
      const v = video.current;
      if (!v || done) return;
      if (v.readyState >= 2 && v.videoWidth) {
        canvas.width = Math.min(v.videoWidth, 800);
        canvas.height = (canvas.width * v.videoHeight) / v.videoWidth;
        ctx.drawImage(v, 0, 0, canvas.width, canvas.height);
        const pixels = ctx.getImageData(0, 0, canvas.width, canvas.height);
        const code = jsQR(pixels.data, pixels.width, pixels.height);
        if (code) {
          stop();
          set(false);
          if (/^VA-\d+-\d+$/.test(code.data)) latest.current(code.data);
          else alert("Use a Vardhana membership QR code");
          return;
        }
      }
      timer = window.setTimeout(read, 180);
    };
    async function start() {
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: { ideal: "environment" } },
        });
        if (done) {
          stop();
          return;
        }
        video.current!.srcObject = stream;
        read();
      } catch {
        if (!done) {
          stop();
          set(false);
          alert("Camera unavailable. Use a scanner or enter the MID.");
        }
      }
    }
    start();
    return stop;
  }, [enabled]);
  return (
    <div>
      {enabled && <video ref={video} autoPlay muted playsInline />}
      <button type="button" onClick={() => set(!enabled)}>
        {enabled ? "Stop camera" : "Scan with camera"}
      </button>
    </div>
  );
}
