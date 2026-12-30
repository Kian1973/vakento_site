// On-site signing: both parties sign on the entrepreneur's device.
// This is not a verified remote identity or an independent trusted timestamp.
export const ROLES = {uitvoerder:"Uitvoerder", klant:"Klant"};
const clone = value => JSON.parse(JSON.stringify(value));
export const hasSignatures = o => !!(o?.ondertekening?.handtekeningen?.uitvoerder || o?.ondertekening?.handtekeningen?.klant);
export const fullySigned = o => !!(o?.ondertekening?.handtekeningen?.uitvoerder && o?.ondertekening?.handtekeningen?.klant);
export function signingSnapshot(data,o) {
  const {ondertekening,status,...offer} = o;
  const customer = (data.klanten||[]).find(c=>String(c.id)===String(o.klant));
  if(!customer || !o.id || !o.nr || !o.regels?.length) throw new Error("Offerte of klant ontbreekt.");
  return clone({offer,firm:data.firm||"",place:data.place||"",papier:data.papier||{},klanten:[{id:customer.id,name:customer.name,contact:customer.contact,plaats:customer.plaats,tel:customer.tel}]});
}
export function addSignature(o,snapshot,{role,name,consent,image},now=new Date()) {
  if(!Object.hasOwn(ROLES,role)) throw new Error("Onbekende ondertekenaar.");
  if(o.ondertekening?.handtekeningen?.[role]) throw new Error("Deze partij heeft al getekend.");
  if(!name?.trim() || name.trim().length>160 || consent!==true) throw new Error("Naam en akkoord zijn verplicht.");
  if(!/^data:image\/png;base64,[A-Za-z0-9+/]+={0,2}$/.test(image||"") || image.length>180000) throw new Error("Teken een handtekening.");
  if(snapshot?.offer?.id!==o.id || snapshot?.offer?.nr!==o.nr) throw new Error("Offerte komt niet overeen.");
  if(o.ondertekening && JSON.stringify(o.ondertekening.snapshot)!==JSON.stringify(snapshot)) throw new Error("Offerteversie is gewijzigd.");
  const handtekeningen={...o.ondertekening?.handtekeningen,[role]:{naam:name.trim(),datum:now.toISOString(),afbeelding:image,akkoord:true}};
  return {...o,ondertekening:{versie:1,snapshot:clone(snapshot),handtekeningen},status:handtekeningen.uitvoerder&&handtekeningen.klant?"akkoord":"wacht op ondertekening"};
}
export function openSigningDialog(data,o,role,{preview,onSigned}) {
  const snapshot=o.ondertekening?.snapshot||signingSnapshot(data,o);
  const dialog=document.createElement("dialog");
  dialog.style.cssText="max-width:min(94vw,560px);width:100%;border:1px solid #ccc;border-radius:12px;padding:22px;color:inherit;background:var(--card,#fff)";
  dialog.innerHTML='<form class="stack"><h2 data-heading></h2><p>Onderteken deze offerte op dit apparaat. Controleer eerst de inhoud.</p><button class="btn btn-ghost" type="button" data-preview>Bekijk de offerte</button><label>Volledige naam<input name="naam" maxlength="160" required autocomplete="name"></label><label>Handtekening</label><canvas width="640" height="210" style="width:100%;background:#fff;border:1px solid #888;border-radius:6px;touch-action:none"></canvas><button type="button" class="btn btn-ghost" data-clear>Handtekening wissen</button><label><input type="checkbox" name="akkoord" required> Ik heb de offerte gelezen en ga akkoord met de werkzaamheden, prijs en afspraken.</label><p data-error role="alert"></p><div class="actions"><button type="submit" class="btn">Ondertekenen</button><button type="button" class="btn btn-ghost" data-cancel>Annuleren</button></div></form>';
  dialog.querySelector("[data-heading]").textContent=ROLES[role]+" ondertekent "+o.nr;
  const canvas=dialog.querySelector("canvas"),ctx=canvas.getContext("2d");ctx.strokeStyle="#202020";ctx.lineWidth=3;ctx.lineCap="round";
  let active=null,drawn=false,previous=null;
  const pos=e=>{const r=canvas.getBoundingClientRect();return [(e.clientX-r.left)*canvas.width/r.width,(e.clientY-r.top)*canvas.height/r.height]};
  canvas.addEventListener("pointerdown",e=>{if(active!==null)return;active=e.pointerId;canvas.setPointerCapture(active);previous=pos(e)});
  canvas.addEventListener("pointermove",e=>{if(e.pointerId!==active)return;const next=pos(e);if(Math.hypot(next[0]-previous[0],next[1]-previous[1])<1)return;ctx.beginPath();ctx.moveTo(...previous);ctx.lineTo(...next);ctx.stroke();previous=next;drawn=true});
  for(const name of ["pointerup","pointercancel","lostpointercapture"])canvas.addEventListener(name,e=>{if(e.pointerId===active)active=null});
  dialog.querySelector("[data-clear]").onclick=()=>{ctx.clearRect(0,0,canvas.width,canvas.height);drawn=false};
  dialog.querySelector("[data-preview]").onclick=()=>preview(snapshot);
  dialog.querySelector("[data-cancel]").onclick=()=>dialog.close();
  dialog.addEventListener("close",()=>dialog.remove(),{once:true});
  dialog.querySelector("form").onsubmit=e=>{e.preventDefault();try{if(!drawn)throw new Error("Teken eerst in het vak.");const form=new FormData(e.target);const signed=addSignature(o,snapshot,{role,name:String(form.get("naam")),consent:form.get("akkoord")==="on",image:canvas.toDataURL("image/png")});onSigned(signed);dialog.close()}catch(err){dialog.querySelector("[data-error]").textContent=err.message}};
  document.body.append(dialog);dialog.showModal();
}
