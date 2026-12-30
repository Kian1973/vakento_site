import { KOR_TEXT, isKor, documentLines, zeroVatOffer } from "./kor.js?v=kor-sign1";
import { euro, klant } from "./store.js?v=repair20261227";
import { api } from "./api.js?v=repair20261227";

export function papierVan(data) {
  const p = data.papier || {};
  return {
    adres: p.adres || "",
    postcode: p.postcode || "",
    plaats: p.plaats || data.place || "",
    kvk: p.kvk || "",
    btw: p.btw || "",
    iban: p.iban || "",
    tel: p.tel || "",
    mail: p.mail || "",
    voet: p.voet || "Prijzen excl. btw. Offerte 30 dagen geldig.",
    logo: p.logo || "",
  };
}

export function esc(s) {
  return String(s || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function readFile(file) {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(r.result);
    r.onerror = () => reject(new Error("Bestand niet te lezen"));
    r.readAsDataURL(file);
  });
}

export function compressLogo(file) {
  if (!file) return Promise.resolve("");
  if (file.type === "image/svg+xml" || file.size < 90000) return readFile(file);
  return new Promise((resolve) => {
    const img = new Image();
    const url = URL.createObjectURL(file);
    img.onload = () => {
      const c = document.createElement("canvas");
      const scale = Math.min(1, 520 / img.width, 220 / img.height);
      c.width = Math.max(1, Math.round(img.width * scale));
      c.height = Math.max(1, Math.round(img.height * scale));
      c.getContext("2d").drawImage(img, 0, 0, c.width, c.height);
      URL.revokeObjectURL(url);
      resolve(c.toDataURL("image/png"));
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      readFile(file).then(resolve);
    };
    img.src = url;
  });
}

function kop(data) {
  const p = papierVan(data);
  const logo = p.logo
    ? `<img class="brief-logo" src="${p.logo}" alt="${esc(data.firm)}">`
    : `<div class="brief-mark">${esc((data.firm || "V").slice(0, 1))}</div>`;
  const regels = [p.adres, [p.postcode, p.plaats].filter(Boolean).join(" "), p.tel, p.mail].filter(Boolean);
  return `
    <header class="brief-kop">
      <div class="brief-merk">${logo}</div>
      <div class="brief-zaak">
        <p class="brief-naam">${esc(data.firm)}</p>
        ${regels.map((r) => `<p>${esc(r)}</p>`).join("")}
      </div>
    </header>`;
}

function voet(data, kor=false, hideVat=kor) {
  const p = papierVan(data);
  const bits = [
    p.kvk ? "KvK " + p.kvk : "",
    !hideVat && p.btw ? "btw " + p.btw : "",
    p.iban ? "IBAN " + p.iban : "",
  ].filter(Boolean);
  return `
    <footer class="brief-voet">
      <p>${esc(hideVat ? p.voet.replace(/Prijzen excl\. btw\.\s*/gi, "") : p.voet)}</p>
      ${bits.length ? `<p>${esc(bits.join(" · "))}</p>` : ""}
    </footer>`;
}

function regelsTabel(regels, kor=false, hideVat=kor) {
  const normalized = (regels || []).map((r) => {
    const btwVerlegd = !kor && (r.btwVerlegd === true || r.btw === "verlegd");
    const btw = kor || btwVerlegd ? 0 : ([0, 9, 21].includes(Number(r.btw)) ? Number(r.btw) : 21);
    return { ...r, bedrag: Number(r.bedrag || 0), btw, btwVerlegd };
  });

  const rows = normalized
    .map((r) => {
      const btwLabel = r.btwVerlegd ? "Btw verlegd" : (r.btw + "% btw");
      const details = r.aantal && r.stukprijs != null
        ? `<br><small>${esc(r.aantal)} ${esc(r.eenheid || "st")} × ${esc(euro(r.stukprijs))}${hideVat ? "" : " · "+btwLabel}</small>`
        : hideVat ? "" : `<br><small>${btwLabel}</small>`;
      return `<tr><td>${esc(r.tekst)}${r.extra ? `<br><small>${esc(r.extra)}</small>` : ""}${details}</td><td class="num">${esc(euro(r.bedrag))}</td></tr>`;
    })
    .join("");

  const excl = normalized.reduce((sum, r) => sum + r.bedrag, 0);
  const btw9Basis = normalized.filter((r) => r.btw === 9 && !r.btwVerlegd).reduce((sum, r) => sum + r.bedrag, 0);
  const btw21Basis = normalized.filter((r) => r.btw === 21 && !r.btwVerlegd).reduce((sum, r) => sum + r.bedrag, 0);
  const verlegdBasis = normalized.filter((r) => r.btwVerlegd).reduce((sum, r) => sum + r.bedrag, 0);
  const round = value => Math.round((value + Number.EPSILON) * 100) / 100;
  const btw9 = round(btw9Basis * 0.09);
  const btw21 = round(btw21Basis * 0.21);
  const totaal = round(round(excl) + btw9 + btw21);

  return `
    <table class="brief-tabel">
      <thead><tr><th>Omschrijving</th><th>Bedrag</th></tr></thead>
      <tbody>${rows}</tbody>
      <tfoot>
        ${hideVat ? "" : `<tr><td>Totaal excl. btw</td><td class="num">${esc(euro(excl))}</td></tr>`}
        ${btw9Basis ? `<tr><td>btw 9% over ${esc(euro(btw9Basis))}</td><td class="num">${esc(euro(btw9))}</td></tr>` : ""}
        ${btw21Basis ? `<tr><td>btw 21% over ${esc(euro(btw21Basis))}</td><td class="num">${esc(euro(btw21))}</td></tr>` : ""}
        ${verlegdBasis ? `<tr><td>Btw verlegd over ${esc(euro(verlegdBasis))}</td><td class="num">€ 0,00</td></tr>` : ""}
        <tr class="totaal"><td>${hideVat ? "Totaal" : "Totaal incl. btw"}</td><td class="num">${esc(euro(totaal))}</td></tr>
      </tfoot>
    </table>
    ${kor ? `<p>${KOR_TEXT}</p>` : ""}
    ${verlegdBasis ? `<p style="margin-top:12px"><strong>Btw verlegd</strong> — de btw wordt niet door de leverancier in rekening gebracht.</p>` : ""}`;
}

const SHEET_CSS = `
@page { size: A4; margin: 14mm; }
* { box-sizing: border-box; }
body { margin: 0; background: #d8d0c2; color: #1b1610; font-family: Outfit, Segoe UI, sans-serif; }
.sheet {
  width: 210mm; min-height: 297mm; margin: 12px auto; padding: 16mm 18mm 18mm;
  background: #fff; box-shadow: 0 8px 28px rgba(27,22,16,.18);
}
.brief-kop { display: flex; justify-content: space-between; gap: 24px; align-items: flex-start;
  padding-bottom: 14px; border-bottom: 3px solid #a33b1d; }
.brief-logo { max-height: 78px; max-width: 240px; object-fit: contain; }
.brief-mark { width: 56px; height: 56px; border-radius: 10px; background: #a33b1d; color: #fff8f2;
  display: grid; place-items: center; font-family: Fraunces, Georgia, serif; font-size: 1.8rem; }
.brief-zaak { text-align: right; font-size: 13px; color: #5c5348; }
.brief-naam { font-family: Fraunces, Georgia, serif; font-size: 22px; color: #1b1610; margin: 0 0 6px; }
.brief-meta { display: flex; justify-content: space-between; gap: 24px; margin: 22px 0; }
.brief-meta h1 { font-family: Fraunces, Georgia, serif; font-size: 28px; margin: 0 0 6px; letter-spacing: -0.03em; }
.kicker { font-size: 11px; letter-spacing: .16em; text-transform: uppercase; color: #a33b1d; font-weight: 600; margin: 0; }
.brief-tabel { width: 100%; border-collapse: collapse; margin-top: 8px; }
.brief-tabel th, .brief-tabel td { text-align: left; padding: 8px 0; border-bottom: 1px solid rgba(27,22,16,.12); font-size: 14px; }
.brief-tabel .num { text-align: right; font-variant-numeric: tabular-nums; }
.brief-tabel tfoot td { border-bottom: 0; padding-top: 10px; }
.brief-tabel tr.totaal td { font-weight: 700; font-size: 16px; border-top: 2px solid #24312b; }
.brief-voet { margin-top: 36px; padding-top: 12px; border-top: 1px solid rgba(27,22,16,.12); font-size: 12px; color: #5c5348; }
.no-print { margin: 12px auto; width: 210mm; display: flex; gap: 8px; }
button { font: inherit; border: 0; border-radius: 999px; padding: 10px 18px; background: #a33b1d; color: #fff8f2; cursor: pointer; }
@media print {
  body { background: #fff; }
  .sheet { margin: 0; box-shadow: none; width: auto; min-height: auto; }
  .no-print { display: none; }
}
`;

function blad(data, binnen, kor=false, hideVat=kor) {
  return `<!DOCTYPE html><html lang="nl"><head><meta charset="utf-8"><title>Papier</title>
    <link href="https://fonts.googleapis.com/css2?family=Fraunces:opsz,wght@9..144,500;9..144,600&family=Outfit:wght@400;600&display=swap" rel="stylesheet">
    <style>${SHEET_CSS}</style></head><body>
    <div class="no-print"><button onclick="print()">Print / pdf</button></div>
    <article class="sheet">${kop(data)}${binnen}${voet(data, kor, hideVat)}</article>
    </body></html>`;
}

export function htmlOfferte(data, o) {
  const ondertekening=o.ondertekening;
  if(ondertekening?.snapshot?.offer){
    data=ondertekening.snapshot;
    o=ondertekening.snapshot.offer;
  }
  const c = klant(data, o.klant);
  const binnen = `
    <div class="brief-meta">
      <div>
        <p class="kicker">Offerte</p>
        <h1>${esc(o.nr)}</h1>
        <p>${esc(o.titel)}</p>
        ${o.datum ? `<p><small>Offertedatum: ${esc(o.datum)}${o.geldigTot ? ` · Geldig tot: ${esc(o.geldigTot)}` : ""}</small></p>` : ""}
      </div>
      <div>
        <p><strong>${esc(c?.name)}</strong><br>${esc(c?.contact || "")}<br>${esc(c?.plaats || "")}<br>${esc(c?.tel || "")}</p>
      </div>
    </div>
    ${o.intro ? `<p style="margin:0 0 18px;white-space:pre-line">${esc(o.intro)}</p>` : ""}
    ${regelsTabel(documentLines(o),isKor(o),isKor(o)||zeroVatOffer(o))}
    ${o.opmerkingen ? `<div style="margin-top:18px"><strong>Opmerkingen en afspraken</strong><p style="white-space:pre-line">${esc(o.opmerkingen)}</p></div>` : ""}
    ${o.risico ? `<p style="margin-top:18px">${esc(o.risico)}</p>` : ""}
    <section style="margin-top:24px;break-inside:avoid">
      <h2 style="font-size:17px">Ondertekening voor akkoord</h2>
      <div style="display:grid;grid-template-columns:1fr 1fr;gap:22px">
      ${["uitvoerder","klant"].map(role=>{
        const sig=ondertekening?.handtekeningen?.[role];
        const safeImage=typeof sig?.afbeelding==="string" && /^data:image\/png;base64,[A-Za-z0-9+/]+={0,2}$/.test(sig.afbeelding);
        return `<div><strong>${role==="klant"?"Klant":"Uitvoerder"}</strong>
          ${sig && safeImage ? `<div><img alt="Handtekening" style="max-width:100%;height:80px;object-fit:contain" src="${sig.afbeelding}"></div><p>${esc(sig.naam)}<br><small>${esc(new Date(sig.datum).toLocaleString("nl-NL"))} · op locatie geregistreerd</small></p>` : '<p style="margin-top:60px;border-top:1px solid #444">Naam, datum en handtekening</p>'}
          </div>`;
      }).join("")}
      </div>
    </section>`;
  return blad(data, binnen, isKor(o), isKor(o)||zeroVatOffer(o));
}

export function htmlFactuur(data, f) {
  const c = klant(data, f.klant);
  const regels = documentLines(f);
  const binnen = `
    <div class="brief-meta">
      <div>
        <p class="kicker">Factuur</p>
        <h1>${esc(f.nr)}</h1>
        <p>Datum ${esc(f.dag || "")}</p>
      </div>
      <div>
        <p class="kicker">Aan</p>
        <p><strong>${esc(c?.name)}</strong><br>${esc(c?.plaats || "")}</p>
      </div>
    </div>
    ${regelsTabel(regels,isKor(f))}`;
  return blad(data, binnen, isKor(f));
}

export function htmlDoc(data, o, soort) {
  const c = klant(data, o.klant);
  const titel = soort === "pakbon" ? "Pakbon" : "Opdrachtbevestiging";
  const binnen = `
    <div class="brief-meta">
      <div>
        <p class="kicker">${titel}</p>
        <h1>${esc(o.nr)}</h1>
        <p>${esc(o.titel)}</p>
      </div>
      <div>
        <p class="kicker">Aan</p>
        <p><strong>${esc(c?.name)}</strong><br>${esc(c?.plaats || "")}</p>
      </div>
    </div>
    ${regelsTabel(documentLines(o),isKor(o))}`;
  return blad(data, binnen, isKor(o));
}

export function openPapier(html) {
  const w = window.open("", "_blank");
  if (!w) return;
  w.document.write(html);
  w.document.close();
}

export function previewBrief(data) {
  const p = papierVan(data);
  return `
    <div class="brief-preview">
      <div class="brief-kop">
        ${p.logo ? `<img src="${p.logo}" alt="">` : `<span class="brief-mark">${esc((data.firm || "V").slice(0, 1))}</span>`}
        <div>
          <strong>${esc(data.firm)}</strong>
          <p class="muted">${esc([p.adres, p.postcode, p.plaats].filter(Boolean).join(" · ") || "Adres nog leeg")}</p>
        </div>
      </div>
      <p class="muted" style="margin-top:10px">Zo komt je logo op offerte, factuur, bevestiging en pakbon.</p>
    </div>`;
}

export function bindPapier(root, { data, persist, toast }) {
  root.querySelector("form[data-papier]")?.addEventListener("submit", (e) => {
    e.preventDefault();
    const f = new FormData(e.target);
    data.firm = String(f.get("firm") || data.firm).trim() || data.firm;
    data.papier = {
      ...papierVan(data),
      adres: f.get("adres"),
      postcode: f.get("postcode"),
      plaats: f.get("plaats"),
      kvk: f.get("kvk"),
      btw: f.get("btw"),
      iban: f.get("iban"),
      tel: f.get("tel"),
      mail: f.get("mail"),
      voet: f.get("voet"),
    };
    toast("Briefpapier bewaard");
    persist();
  });
  root.querySelector("[name=logo]")?.addEventListener("change", async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 4 * 1024 * 1024) {
      toast("Logo max 4 MB");
      return;
    }
    const form = root.querySelector("form[data-papier]");
    const f = form ? new FormData(form) : null;
    const logo = await compressLogo(file);
    if (f) data.firm = String(f.get("firm") || data.firm).trim() || data.firm;
    data.papier = {
      ...papierVan(data),
      ...(f
        ? {
            adres: f.get("adres"),
            postcode: f.get("postcode"),
            plaats: f.get("plaats"),
            kvk: f.get("kvk"),
            btw: f.get("btw"),
            iban: f.get("iban"),
            tel: f.get("tel"),
            mail: f.get("mail"),
            voet: f.get("voet"),
          }
        : {}),
      logo,
    };
    try {
      await api("/api/cloud", { size: Math.round((logo.length * 3) / 4) });
    } catch (_) {}
    toast("Logo op het briefpapier");
    persist();
  });
  root.querySelector("[data-logo-weg]")?.addEventListener("click", () => {
    data.papier = { ...papierVan(data), logo: "" };
    toast("Logo eraf");
    persist();
  });
}
