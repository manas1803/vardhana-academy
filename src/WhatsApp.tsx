import { isTauri } from "@tauri-apps/api/core";
import { openUrl } from "@tauri-apps/plugin-opener";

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
export function base64(file:File) {
  return new Promise<string>((resolve,reject)=>{
    const reader=new FileReader();
    reader.onload=()=>resolve(String(reader.result).split(",")[1]);
    reader.onerror=()=>reject(reader.error);
    reader.readAsDataURL(file);
  });
}
