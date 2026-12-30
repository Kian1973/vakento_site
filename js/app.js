import {
  load,
  save,
  euro,
  klant,
  klus,
  person,
  roster,
  monday,
  iso,
  weekDays,
  addDays,
} from "./store.js?v=repair20261227";
import {
  offerteUitTekst,
  briefing,
  planWeek,
  werkbonUitUren,
  verrijkMetServer,
} from "./brein.js?v=offerte-ai-fix-2";
import {
  viewInkoop,
  viewStam,
  viewGeld,
  viewCalc,
  viewTaken,
  bindKantoor,
} from "./kantoor.js?v=kor-sign1";
import {
  papierVan,
  previewBrief,
  esc,
  bindPapier,
  htmlOfferte,
  htmlFactuur,
  htmlDoc,
  openPapier,
} from "./papier.js?v=kor-sign1";
import { api, me, hasWorkspaceAccess } from "./api.js?v=repair20261227";
import { viewRompslomp, bindRompslomp, mergeImportedData } from "./rompslomp.js?v=repair20261227b";
import { viewCloud, mountCloud } from "./cloud.js?v=gallery1";
import { viewSlim, bindSlim } from "./slim.js?v=1";
import { viewContacten, bindContacten } from "./contacten.js?v=repair20261227";
import { viewBoekhoudingPlus, bindBoekhoudingPlus } from "./boekhouding-plus.js?v=kor-sign1";
import { viewBoekhouder, bindBoekhouder } from "./boekhouder.js?v=kor-sign1";
import { viewCalculatie, bindCalculatie } from "./calculatie.js?v=1";
import { viewBelastingcontrole, bindBelastingcontrole } from "./belastingcontrole.js?v=kor-sign1";
import { bindBetalingsherinneringen } from "./praktische-tools.js?v=1";
import { viewRittenFotos, bindRittenFotos } from "./ritten-fotos.js?v=1";

import { KOR_TEXT, isKor, korActive, newDocument, documentLines, zeroVatOffer } from "./kor.js?v=kor-sign1";
import { hasSignatures, fullySigned, openSigningDialog } from "./offerte-handtekeningen.js?v=kor-sign1";

const $ = (s, r = document) => r.querySelector(s);
let data = load();
let weekStart = monday(new Date());

const routes = {
  "#/": viewVandaag,
  "#/bord": viewBord,
  "#/klussen": viewKlussen,
  "#/contacten": () => viewContacten(data),
  "#/papier": () => viewPapier("offerte"),
  "#/offertes": () => viewPapier("offerte"),
  "#/facturen": () => viewPapier("factuur"),
  "#/uren": viewUren,
  "#/ploeg": viewPloeg,
  "#/spullen": viewSpullen,
  "#/winst": viewWinst,
  "#/berichten": viewBerichten,
  "#/brein": viewBrein,
  "#/inkoop": () => viewInkoop(data),
  "#/stam": () => viewStam(data),
  "#/geld": () => viewGeld(data),
  "#/geld-overzicht": viewGeldOverzicht,
  "#/meer": viewMeer,
  "#/boekhouding": viewBoekhouding,
  "#/boekhouding-plus": () => viewBoekhoudingPlus(data),
  "#/boekhouder": () => viewBoekhouder(data),
  "#/calculatie": () => viewCalculatie(data),
  "#/belastingcontrole": () => viewBelastingcontrole(data),
  "#/ritten": () => viewRittenFotos(data),
  "#/taken": () => viewTaken(data),
  "#/cloud": viewCloud,
  "#/slim": () => viewSlim(data),
  "#/rompslomp": viewRompslomp,
};

function toast(msg) {
  const el = document.createElement("div");
  el.className = "toast";
  el.textContent = msg;
  document.body.appendChild(el);
  setTimeout(() => el.remove(), 2200);
}

function persist() {
  try {
    save(data);
  } catch (error) {
    window.VakentoHeal?.report?.(error, { kind:"storage-save" });
    alert("Niet opgeslagen: " + error.message);
    return false;
  }
  render();
  return true;
}

function huidigVolgendOfferteNummer() {
  const hoogsteBestaande = (data.offertes || []).reduce((max, offerte) => {
    const match = String(offerte?.nr || "").match(/(?:^|\D)(\d+)$/);
    const n = match ? Number(match[1]) : 0;
    return Number.isFinite(n) ? Math.max(max, n) : max;
  }, 1039);

  const bewaard = Number(data.nextOfferteNummer || 0);
  const nummer = Math.max(1040, hoogsteBestaande + 1, Number.isFinite(bewaard) ? bewaard : 0);
  return "OFF-" + nummer;
}

function volgendeOfferteNummer() {
  const nr = huidigVolgendOfferteNummer();
  const nummer = Number(String(nr).replace(/\D/g, ""));
  data.nextOfferteNummer = nummer + 1;
  return nr;
}

function huidigVolgendFactuurNummer() {
  const hoogsteBestaande = (data.facturen || []).reduce((max, factuur) => {
    const match = String(factuur?.nr || "").match(/(?:^|\D)(\d+)$/);
    const n = match ? Number(match[1]) : 0;
    return Number.isFinite(n) ? Math.max(max, n) : max;
  }, 879);

  const bewaard = Number(data.nextFactuurNummer || 0);
  const nummer = Math.max(880, hoogsteBestaande + 1, Number.isFinite(bewaard) ? bewaard : 0);
  return "FAC-" + nummer;
}

function volgendeFactuurNummer() {
  const nr = huidigVolgendFactuurNummer();
  const nummer = Number(String(nr).replace(/\D/g, ""));
  data.nextFactuurNummer = nummer + 1;
  return nr;
}

function papierSoort() {
  const query = String(location.hash || "").split("?")[1] || "";
  const soort = new URLSearchParams(query).get("soort");
  return soort === "offerte" || soort === "factuur" ? soort : "";
}

function nav(hash) {
  document.querySelectorAll(".app-nav a, .bottom a").forEach((a) => {
    a.classList.toggle("active", a.getAttribute("href") === hash || a.dataset.route === hash || (hash === "#/" && a.dataset.home));
  });
  document.querySelectorAll(".nav-more").forEach((el) => {
    el.open = false;
  });
}

function isLeeg() {
  return !data.klanten.length && !data.klussen.length;
}

function viewStart() {
  return `
    <section class="start-full">
      <div class="start-full-intro">
        <p class="kicker">Eerste keer</p>
        <h1>Zet je zaak erin.<br>Daarna het werk.</h1>
        <p class="muted start-full-lead">Vul één keer de basis in. Daarna gebruik je Vakento over het hele scherm voor klanten, planning, administratie en werk.</p>

        <div class="start-full-points">
          <div><strong>Alles op één plek</strong><span>Klanten, opdrachten, uren, bonnen en bestanden.</span></div>
          <div><strong>Telefoon + laptop</strong><span>Overal dezelfde Vakento-werkplaats.</span></div>
          <div><strong>Snel beginnen</strong><span>Alleen je zaak, plaats en eerste opdracht zijn genoeg.</span></div>
        </div>
      </div>

      <form class="card stack start-full-form" data-start>
        <p class="kicker">Bedrijfsgegevens</p>
        <h2>Maak je werkplaats klaar</h2>
        <label>Jouw zaak
          <input name="firm" required value="${data.firm || ""}" placeholder="Jouw bedrijfsnaam">
        </label>
        <label>Plaats
          <input name="place" required placeholder="Bijvoorbeeld Winterswijk">
        </label>
        <label>Eerste klant
          <input name="klant" required placeholder="Naam klant of bedrijf">
        </label>
        <label>Eerste opdracht
          <input name="klus" required placeholder="Bijvoorbeeld onderhoud, advies of project">
        </label>
        <button class="btn" type="submit">Werkplaats openen</button>
      </form>
    </section>

    <div class="start-grid start-full-links">
      <a class="card" href="#/contacten"><p class="kicker">Relaties</p><h3>Contacten</h3><p class="muted">Klanten en leveranciers centraal bewaren.</p></a>
      <a class="card" href="/offertes.html"><p class="kicker">Offertes</p><h3>Offertes</h3><p class="muted">Zelf maken of met Vakento AI.</p></a>
      <a class="card" href="/facturen.html"><p class="kicker">Facturen</p><h3>Facturen</h3><p class="muted">Maken, bekijken en betalingen volgen.</p></a>
      <a class="card" href="#/cloud"><p class="kicker">Cloud</p><h3>Bestanden</h3><p class="muted">Documenten en foto's bij elkaar.</p></a>
      <a class="card" href="#/slim"><p class="kicker">AI</p><h3>Slim werken</h3><p class="muted">Laat Vakento werk uit handen nemen.</p></a>
    </div>`;
}

function viewVandaag() {
  if (isLeeg()) return viewStart();

  const today = iso(new Date());
  const inzet = data.inzet.filter((i) => i.day === today);
  const openFact = data.facturen.filter((f) => f.status === "open");
  const offertes = data.offertes.filter((o) => o.status === "verstuurd");
  const openAmount = openFact.reduce((a, f) => a + invoiceBookCalc(f).incl, 0);

  const todayRows = inzet.length
    ? inzet.slice(0, 6).map((i) => {
        const k = klus(data, i.klus);
        const c = klant(data, k.klant);
        return `<article class="item">
          <strong>${k.title}</strong>
          <span>${c.name}${c.plaats ? " · " + c.plaats : ""}</span>
          <div class="actions" style="margin-top:8px">
            <a class="btn btn-ghost" href="#/klussen">Open klus</a>
            <a class="btn btn-ghost" href="#/uren">Uren boeken</a>
          </div>
        </article>`;
      }).join("")
    : '<article class="item"><strong>Nog niets gepland</strong><span>Ga naar Planning via Meer als je werk wilt inplannen.</span></article>';

  return `
    <div class="row">
      <div>
        <p class="kicker">${data.place || "Vakento"}</p>
        <h1 class="simple-title">Vandaag</h1>
        <p class="muted simple-subtitle">Wat wil je doen? Kies gewoon één van de grote knoppen.</p>
      </div>
    </div>

    <div class="simple-actions mobile-home-actions">
      <a class="simple-action mobile-priority" href="/app.html#bon">
        <span class="simple-icon">📷</span>
        <strong>Bon scannen</strong>
        <small>Foto maken, automatisch uitlezen en bewaren.</small>
      </a>
      <a class="simple-action" href="#/uren">
        <span class="simple-icon">◷</span>
        <strong>Uren boeken</strong>
        <small>Zet gewerkte tijd direct bij de juiste klus.</small>
      </a>
      <a class="simple-action" href="#/klussen">
        <span class="simple-icon">▤</span>
        <strong>Klussen</strong>
        <small>Open je actieve dossiers.</small>
      </a>
      <a class="simple-action" href="/app.html#werkfoto">
        <span class="simple-icon">◎</span>
        <strong>Werkfoto</strong>
        <small>Maak een foto en zet hem bij de juiste klus.</small>
      </a>
      <a class="simple-action" href="/offertes.html">
        <span class="simple-icon">✎</span>
        <strong>Offerte</strong>
        <small>Zelf maken of met Vakento AI.</small>
      </a>
      <a class="simple-action" href="/facturen.html">
        <span class="simple-icon">€</span>
        <strong>Factuur</strong>
        <small>Nieuwe factuur maken of bestaande bekijken.</small>
      </a>
      <a class="simple-action" href="#/bord">
        <span class="simple-icon">▦</span>
        <strong>Planning</strong>
        <small>Bekijk wat vandaag en deze week gepland staat.</small>
      </a>
    </div>

    <div class="simple-grid">
      <section class="simple-card">
        <p class="kicker">Vandaag</p>
        <h3>Gepland werk</h3>
        <div class="list">${todayRows}</div>
      </section>

      <section class="simple-card">
        <p class="kicker">Geld</p>
        <h3>${openFact.length ? openFact.length + " openstaande factuur/facturen" : "Geen openstaande facturen"}</h3>
        <p>${openFact.length ? "Nog te ontvangen: " + euro(openAmount) : "Je administratie is op dit punt bijgewerkt."}</p>
        <div class="actions">
          <a class="btn btn-ghost" href="#/geld-overzicht">Bekijk geld</a>
        </div>
      </section>
    </div>

    <div class="simple-grid" style="margin-top:14px">
      <section class="simple-card">
        <p class="kicker">Klussen</p>
        <h3>${data.klussen.length} klus${data.klussen.length === 1 ? "" : "sen"}</h3>
        <p>Alle klanten, werk, uren en documenten bij elkaar.</p>
        <div class="actions"><a class="btn btn-ghost" href="#/klussen">Open klussen</a></div>
      </section>

      <section class="simple-card">
        <p class="kicker">Offertes</p>
        <h3>${offertes.length} wacht${offertes.length === 1 ? "" : "en"} op akkoord</h3>
        <p>Bekijk wat nog bij de klant ligt.</p>
        <div class="actions"><a class="btn btn-ghost" href="/offertes.html">Open offertes</a></div>
      </section>
    </div>`;
}

function viewGeldOverzicht() {
  const openFact = data.facturen.filter((f) => f.status === "open");
  const openAmount = openFact.reduce((a, f) => a + invoiceBookCalc(f).incl, 0);
  const paid = data.facturen.filter((f) => f.status === "betaald");
  const paidAmount = paid.reduce((a, f) => a + invoiceBookCalc(f).incl, 0);

  return `
    <div class="row">
      <div>
        <p class="kicker">Geld</p>
        <h1 class="simple-title">Alles rondom geld.</h1>
        <p class="muted simple-subtitle">Je hoeft niet te weten waar boekhouding of openstaand zit. Kies wat je wilt doen.</p>
      </div>
    </div>

    <div class="stat-grid">
      <div class="stat"><span class="muted">Nog te ontvangen</span><b>${euro(openAmount)}</b></div>
      <div class="stat"><span class="muted">Betaald</span><b>${euro(paidAmount)}</b></div>
      <div class="stat"><span class="muted">Facturen open</span><b>${openFact.length}</b></div>
      <div class="stat"><span class="muted">Bonnen / inkoop</span><b>${data.inkoop?.length || 0}</b></div>
    </div>

    <div class="simple-actions">
      <a class="simple-action" href="/facturen.html">
        <span class="simple-icon">€</span>
        <strong>Facturen</strong>
        <small>Maken, bekijken en betalingen volgen.</small>
      </a>
      <a class="simple-action" href="/offertes.html">
        <span class="simple-icon">✎</span>
        <strong>Offertes</strong>
        <small>Bekijk offertes of maak een nieuwe met AI.</small>
      </a>
      <a class="simple-action" href="#/geld">
        <span class="simple-icon">!</span>
        <strong>Openstaand</strong>
        <small>Zie wat klanten nog moeten betalen.</small>
      </a>
      <a class="simple-action" href="#/boekhouding">
        <span class="simple-icon">▦</span>
        <strong>Boekhouding</strong>
        <small>Bonnen, btw en export voor boekhouder.</small>
      </a>
      <a class="simple-action" href="#/winst">
        <span class="simple-icon">↗</span>
        <strong>Winst</strong>
        <small>Bekijk opbrengst en kosten per klus.</small>
      </a>
    </div>
  `;
}

function viewMeer() {
  return `
    <div class="row">
      <div>
        <p class="kicker">Meer</p>
        <h1 class="simple-title">Alle overige functies.</h1>
        <p class="muted simple-subtitle">Alleen openen als je iets specifieks nodig hebt.</p>
      </div>
    </div>

    <div class="simple-more-grid">
      <a class="simple-more-link" href="#/bord"><strong>Planning</strong><span>Plan klussen en medewerkers.</span></a>
      <a class="simple-more-link" href="#/contacten"><strong>Contacten</strong><span>Klanten en leveranciers.</span></a>
      <a class="simple-more-link" href="#/inkoop"><strong>Inkoop</strong><span>Leveranciers en inkopen.</span></a>
      <a class="simple-more-link" href="#/stam"><strong>Artikelen & prijzen</strong><span>Vaste diensten en materialen.</span></a>
      <a class="simple-more-link" href="#/calculatie"><strong>Calculatie</strong><span>Uren, materiaal, overhead, winst en btw doorrekenen.</span></a>
      <a class="simple-more-link" href="#/ritten"><strong>Rittenregistratie</strong><span>Zakelijke kilometers invoeren en exporteren.</span></a>
      <a class="simple-more-link" href="#/belastingcontrole"><strong>Belastingcontrole</strong><span>Automatische controle op btw, KOR, uren en investeringen.</span></a>
      <a class="simple-more-link" href="#/taken"><strong>Taken</strong><span>Korte opdrachten en acties.</span></a>
      <a class="simple-more-link" href="#/spullen"><strong>Materiaal</strong><span>Voorraad en spullen.</span></a>
      <a class="simple-more-link" href="#/slim"><strong>Slim werken</strong><span>Werkbon, meerwerk en AI-hulp.</span></a>
      <a class="simple-more-link" href="#/brein"><strong>AI-assistent</strong><span>Vraag Vakento om hulp.</span></a>
      <a class="simple-more-link" href="#/boekhouding-plus"><strong>Boekhouding Plus</strong><span>Balans, resultaat, activa, periodiek en bankmatching.</span></a>
      <a class="simple-more-link" href="#/rompslomp"><strong>Rompslomp importeren</strong><span>Neem je bestaande administratie mee.</span></a>
      <a class="simple-more-link" href="#/boekhouder"><strong>Mijn boekhouder</strong><span>RGS, UBL en compleet exportpakket voor je boekhouder.</span></a>
      <a class="simple-more-link" href="/app.html#bon"><strong>Bon scannen</strong><span>Open direct de camera en sla de bon op.</span></a>
      <a class="simple-more-link" href="/app.html#werkfoto"><strong>Werkfoto maken</strong><span>Zet een foto rechtstreeks in de juiste klusmap.</span></a>
      <a class="simple-more-link" href="/account.html"><strong>Mijn account</strong><span>Abonnement en app.</span></a>
      <a class="simple-more-link" href="/diagnose.html"><strong>Systeemcontrole</strong><span>Alleen nodig bij problemen.</span></a>
    </div>
  `;
}

function viewBord() {
  const days = weekDays(weekStart);
  const cells = roster
    .map((p) => {
      const cols = days
        .map((d) => {
          const day = iso(d);
          const hit = data.inzet.find((i) => i.person === p.id && i.day === day);
          if (!hit) return `<div class="cell"><button class="job empty" data-add="${p.id}|${day}">+ klus</button></div>`;
          const k = klus(data, hit.klus);
          return `<div class="cell"><button class="job" data-drop="${hit.id}">${k.title}</button></div>`;
        })
        .join("");
      return `<div class="who">${p.name}<br><span class="muted">${p.role}</span></div>${cols}`;
    })
    .join("");
  return `
    <div class="row">
      <div>
        <p class="kicker">Weekbord</p>
        <h1>Ploeg × dagen. Klaar.</h1>
        <p class="muted">Geen Gantt-puzzel. Je ziet wie waar staat, zoals op een bord in de kantine.</p>
      </div>
      <div class="actions">
        <button class="btn" data-act="ai-plan">AI plant vrije vakken</button>
        <button class="btn btn-ghost" data-week="-1">Vorige</button>
        <button class="btn btn-ghost" data-week="1">Volgende</button>
      </div>
    </div>
    <div class="week">
      <div></div>
      ${days.map((d) => `<div class="head">${d.toLocaleDateString(window.VakentoI18n?.locale || "nl-NL", { weekday: "short", day: "numeric" })}</div>`).join("")}
      ${cells}
    </div>`;
}

function viewKlussen() {
  return `
    <div class="row">
      <div><p class="kicker">Klussen</p><h1>Van schuur tot oplevering.</h1></div>
      <button class="btn" data-act="klus">Nieuwe klus</button>
      <button class="btn btn-ghost" data-act="klant">Klant</button>
    </div>
    <div class="list">
      ${
        data.klussen.length
          ? data.klussen
              .map((k) => {
                const c = klant(data, k.klant);
                const winst = k.begroot - k.kost;
                return `<article class="item">
            <strong>${k.title}</strong>
            <span>${c.name} · ${k.status} · ${k.start} t/m ${k.einde}</span>
            <span class="money">Begroot ${euro(k.begroot)} · kosten ${euro(k.kost)} · <b class="${winst < 0 ? "warn" : "ok"}">${euro(winst)}</b></span>
            <div class="actions">
              <a class="btn btn-ghost" href="klant.html?t=${k.token}">Klantlink</a>
              <button class="btn btn-ghost" data-factuur="${k.id}">Factuur maken</button>
            </div>
          </article>`;
              })
              .join("")
          : `<article class="item"><strong>Nog geen klus</strong><span>Eerst een klant, dan een klus. Of begin op Vandaag.</span></article>`
      }
    </div>`;
}

function som(regels) {
  return (regels || []).reduce((a, r) => a + Number(r.bedrag || 0), 0);
}

function btwOverzicht(regels) {
  const rows = (regels || []).map((r) => {
    const btwVerlegd = r.btwVerlegd === true || r.btw === "verlegd";
    const btw = btwVerlegd ? 0 : ([0, 9, 21].includes(Number(r.btw)) ? Number(r.btw) : 21);
    return { bedrag: Number(r.bedrag || 0), btw, btwVerlegd };
  });
  const basis9 = rows.filter((r) => r.btw === 9 && !r.btwVerlegd).reduce((a, r) => a + r.bedrag, 0);
  const basis21 = rows.filter((r) => r.btw === 21 && !r.btwVerlegd).reduce((a, r) => a + r.bedrag, 0);
  const basis0 = rows.filter((r) => r.btw === 0 && !r.btwVerlegd).reduce((a, r) => a + r.bedrag, 0);
  const basisVerlegd = rows.filter((r) => r.btwVerlegd).reduce((a, r) => a + r.bedrag, 0);
  const btw9 = basis9 * 0.09;
  const btw21 = basis21 * 0.21;
  const excl = basis9 + basis21 + basis0 + basisVerlegd;
  return { excl, basis9, basis21, basis0, basisVerlegd, btw9, btw21, incl: excl + btw9 + btw21 };
}


function bookNum(v) {
  const x = Number(String(v ?? "").replace(",", "."));
  return Number.isFinite(x) ? x : 0;
}
function bookRound(v) {
  return Math.round((bookNum(v) + Number.EPSILON) * 100) / 100;
}
function bookMoney(v) {
  return new Intl.NumberFormat(window.VakentoI18n?.locale || "nl-NL", { style: "currency", currency: "EUR" }).format(bookRound(v));
}
function invoiceBookCalc(f) {
  const regels = documentLines(f)
    .map(r => {
      const btwVerlegd = r.btwVerlegd === true || r.btw === "verlegd";
      return {
        bedrag: bookNum(r.bedrag),
        btw: btwVerlegd ? 0 : ([0,9,21].includes(Number(r.btw)) ? Number(r.btw) : 21),
        btwVerlegd
      };
    });
  const ex9 = bookRound(regels.filter(r=>r.btw===9 && !r.btwVerlegd).reduce((s,r)=>s+r.bedrag,0));
  const ex21 = bookRound(regels.filter(r=>r.btw===21 && !r.btwVerlegd).reduce((s,r)=>s+r.bedrag,0));
  const ex0 = bookRound(regels.filter(r=>r.btw===0 && !r.btwVerlegd).reduce((s,r)=>s+r.bedrag,0));
  const exVerlegd = bookRound(regels.filter(r=>r.btwVerlegd).reduce((s,r)=>s+r.bedrag,0));
  const vat9 = bookRound(ex9*.09);
  const vat21 = bookRound(ex21*.21);
  const ex = bookRound(ex9+ex21+ex0+exVerlegd);
  return { ex9, ex21, ex0, exVerlegd, vat9, vat21, ex, vat:bookRound(vat9+vat21), incl:bookRound(ex+vat9+vat21) };
}
function purchaseBookCalc(x) {
  const rate = [0,9,21].includes(Number(x.btw)) ? Number(x.btw) : null;
  let gross = bookNum(x.bedragInclBtw || x.bedrag);
  let net = bookNum(x.bedragExclBtw);
  let vat = bookNum(x.btwBedrag);
  if (!net && gross && rate !== null) net = rate ? bookRound(gross/(1+rate/100)) : gross;
  if (!vat && gross && net) vat = bookRound(gross-net);
  if (!gross && net) gross = bookRound(net+vat);
  return { gross:bookRound(gross), net:bookRound(net), vat:bookRound(vat), rate, deductible:x.btwAftrekbaar === true, category:x.categorie || "4999" };
}
function bookPeriod(date, year, quarter) {
  const d = String(date || "");
  if (!d.startsWith(String(year))) return false;
  if (quarter === "all") return true;
  const m = Number(d.slice(5,7));
  return Math.ceil(m/3) === Number(quarter);
}
async function syncScannedReceiptsFromCloud(year) {
  const y = String(year || new Date().getFullYear());
  data.inkoop ||= [];
  let changed = false;

  for (let month = 1; month <= 12; month++) {
    const m = String(month).padStart(2, "0");
    const folder = `Boekhouding/${y}/${m}/Bonnen`;
    let listing;
    try {
      listing = await api("/api/cloud?pad=" + encodeURIComponent(folder), null, "GET");
    } catch (_) {
      continue;
    }

    for (const item of (listing.items || [])) {
      if (item.soort !== "bestand" || !String(item.name || "").toLowerCase().endsWith(".json")) continue;
      try {
        const res = await fetch("/api/cloud/bestand?pad=" + encodeURIComponent(item.pad), {
          method: "GET",
          credentials: "include",
          cache: "no-store",
          headers: { "Cache-Control":"no-cache", "Pragma":"no-cache" }
        });
        if (!res.ok) continue;
        const meta = await res.json();
        const bestand = String(meta.bestand || item.name.replace(/\.json$/i, ".jpg"));
        const scanKey = "cloud:" + folder + "/" + bestand;
        const existing = data.inkoop.find((x) => x.scanId === scanKey || (x.bestand === bestand && x.cloudPad === folder));

        const gross = bookNum(meta.bedragInclBtw);
        const net = bookNum(meta.bedragExclBtw);
        const vatAmount = bookNum(meta.btwBedrag);
        const rate = [0,9,21].includes(Number(meta.btw)) ? Number(meta.btw) : null;

        if (existing) {
          // Werk scaninformatie bij, maar behoud handmatig gekozen categorie en btw-aftrek.
          const before = JSON.stringify(existing);
          existing.dag = meta.datum || existing.dag || "";
          existing.leverancier = meta.leverancier || existing.leverancier || "";
          existing.tekst = meta.notitie || existing.tekst || "Gescande inkoopbon";
          existing.bedrag = gross || existing.bedrag || 0;
          existing.bedragInclBtw = gross || existing.bedragInclBtw || 0;
          existing.bedragExclBtw = net || existing.bedragExclBtw || 0;
          existing.btwBedrag = vatAmount || existing.btwBedrag || 0;
          existing.btw = rate === null ? existing.btw ?? null : rate;
          existing.betaaldMet = meta.betaaldMet || existing.betaaldMet || "";
          if (!existing.handmatigAangepast) {
            if (meta.categorie) existing.categorie = meta.categorie;
            if (typeof meta.btwAftrekbaar === "boolean") existing.btwAftrekbaar = meta.btwAftrekbaar;
          }
          existing.bestand = bestand;
          existing.cloudPad = folder;
          existing.bron = "bon-scan";
          existing.automatischGelezen = Boolean(meta.automatischGelezen);
          existing.scanId = scanKey;
          if (JSON.stringify(existing) !== before) changed = true;
          continue;
        }

        data.inkoop.unshift({
          id: "cloudscan-" + y + m + "-" + String(item.name).replace(/[^a-zA-Z0-9]/g, "").slice(0, 30),
          scanId: scanKey,
          dag: meta.datum || "",
          leverancier: meta.leverancier || "",
          tekst: meta.notitie || "Gescande inkoopbon",
          bedrag: gross,
          bedragInclBtw: gross,
          bedragExclBtw: net,
          btwBedrag: vatAmount,
          btw: rate,
          btwAftrekbaar: typeof meta.btwAftrekbaar === "boolean" ? meta.btwAftrekbaar : null,
          categorie: meta.categorie || "",
          betaaldMet: meta.betaaldMet || "",
          status: "betaald",
          bestand,
          cloudPad: folder,
          bron: "bon-scan",
          automatischGelezen: Boolean(meta.automatischGelezen)
        });
        changed = true;
      } catch (_) {}
    }
  }

  return changed;
}

function bookTotals() {
  data.boekhouding ||= { jaar:new Date().getFullYear(), kwartaal:"all" };
  const year = Number(data.boekhouding.jaar || new Date().getFullYear());
  const quarter = String(data.boekhouding.kwartaal || "all");
  const sales = (data.facturen||[]).filter(f=>bookPeriod(f.dag,year,quarter)).map(f=>({f,c:invoiceBookCalc(f)}));
  const purchases = (data.inkoop||[]).filter(x=>bookPeriod(x.dag||x.datum,year,quarter)).map(x=>({x,c:purchaseBookCalc(x)}));
  const salesEx = bookRound(sales.reduce((s,x)=>s+x.c.ex,0));
  const salesVat = bookRound(sales.reduce((s,x)=>s+x.c.vat,0));
  const purchaseEx = bookRound(purchases.reduce((s,x)=>s+x.c.net,0));
  const purchaseGross = bookRound(purchases.reduce((s,x)=>s+x.c.gross,0));
  const purchaseVatAll = bookRound(purchases.reduce((s,x)=>s+x.c.vat,0));
  const inputVat = bookRound(purchases.reduce((s,x)=>s+(x.c.deductible?x.c.vat:0),0));
  const unreviewedVat = bookRound(purchases.reduce((s,x)=>s+(x.x.btwAftrekbaar==null?x.c.vat:0),0));
  const spendAfterVat = bookRound(purchaseGross-inputVat);
  const receiptCount = purchases.filter(({x})=>x.bestand).length;
  const open = bookRound(sales.filter(x=>x.f.status==="open").reduce((s,x)=>s+x.c.incl,0));
  const review = purchases.filter(({x,c})=>c.rate===null || !x.categorie || x.btwAftrekbaar==null).length;
  return {year,quarter,sales,purchases,salesEx,salesVat,purchaseEx,purchaseGross,purchaseVatAll,inputVat,unreviewedVat,spendAfterVat,receiptCount,result:bookRound(salesEx-purchaseEx),vatDue:bookRound(salesVat-inputVat),open,review};
}
function bookCsv(rows) {
  const cell = v => '"' + String(v ?? "").replace(/"/g,'""') + '"';
  return "\uFEFF" + rows.map(r=>r.map(cell).join(";")).join("\r\n");
}
function downloadBookBlob(content, name, type="text/csv;charset=utf-8") {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([content],{type}));
  a.download = name;
  a.click();
  setTimeout(()=>URL.revokeObjectURL(a.href),1500);
}
function bookPackageFiles() {
  const t = bookTotals();
  const sales = [["Datum","Factuurnummer","Klant","Omschrijving","Excl 9%","BTW 9%","Excl 21%","BTW 21%","Excl 0%","Btw verlegd","Totaal excl","Totaal btw","Totaal incl","Status","Betaald op"]];
  t.sales.forEach(({f,c})=>sales.push([f.dag||"",f.nr||"",klant(data,f.klant)?.name||"",f.titel||"",c.ex9,c.vat9,c.ex21,c.vat21,c.ex0,c.exVerlegd,c.ex,c.vat,c.incl,f.status||"",f.betaaldOp||""]));
  const purchases = [["Datum","Leverancier","Omschrijving","Categorie","Excl btw","BTW %","BTW bedrag","BTW aftrekbaar","Incl btw","Betaalwijze","Status","Bonbestand"]];
  t.purchases.forEach(({x,c})=>purchases.push([x.dag||x.datum||"",x.leverancier||"",x.tekst||x.notitie||"",x.categorie||"4999",c.net,c.rate??"",c.vat,x.btwAftrekbaar===true?"ja":x.btwAftrekbaar===false?"nee":"controle",c.gross,x.betaaldMet||x.betaalwijze||"",x.status||"betaald",x.bestand||""]));
  const vat = [["Onderdeel","Grondslag","BTW"],
    ["Verkoop 9%",bookRound(t.sales.reduce((s,x)=>s+x.c.ex9,0)),bookRound(t.sales.reduce((s,x)=>s+x.c.vat9,0))],
    ["Verkoop 21%",bookRound(t.sales.reduce((s,x)=>s+x.c.ex21,0)),bookRound(t.sales.reduce((s,x)=>s+x.c.vat21,0))],
    ["Verkoop 0%",bookRound(t.sales.reduce((s,x)=>s+x.c.ex0,0)),0],
    ["Verkoop btw verlegd",bookRound(t.sales.reduce((s,x)=>s+x.c.exVerlegd,0)),0],
    ["Voorbelasting aftrekbaar","",t.inputVat],
    ["Indicatief BTW-saldo","",t.vatDue]
  ];
  const open = [["Soort","Datum","Nummer","Relatie","Bedrag incl","Status"]];
  t.sales.filter(x=>x.f.status==="open").forEach(({f,c})=>open.push(["Verkoop",f.dag||"",f.nr||"",klant(data,f.klant)?.name||"",c.incl,"open"]));
  t.purchases.filter(x=>x.x.status==="open").forEach(({x,c})=>open.push(["Inkoop",x.dag||x.datum||"",x.factuurnr||x.id,x.leverancier||"",c.gross,"open"]));
  const checks = [["Soort","Referentie","Controlepunt"]];
  t.purchases.forEach(({x,c})=>{
    const ref=x.id||x.bestand||"inkoop";
    if(c.rate===null) checks.push(["Inkoop",ref,"BTW-tarief ontbreekt"]);
    if(!x.categorie) checks.push(["Inkoop",ref,"Categorie ontbreekt"]);
    if(x.btwAftrekbaar==null) checks.push(["Inkoop",ref,"BTW-aftrek nog beoordelen"]);
  });
  const period = t.quarter==="all" ? String(t.year) : t.year+"-Q"+t.quarter;
  const summary = `<!doctype html><html lang="nl"><head><meta charset="utf-8"><title>Vakento overzicht ${period}</title>
  <style>body{font:16px Arial,sans-serif;max-width:900px;margin:40px auto;padding:0 24px;color:#172033}h1{margin-bottom:8px}.grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:14px}.card{border:1px solid #d8dee8;border-radius:12px;padding:16px}.card b{display:block;font-size:1.6rem;margin-top:6px}small{color:#687386}</style></head><body>
  <h1>Vakento boekhoudoverzicht ${period}</h1>
  <p>Samenvatting van verkoop, uitgaven en btw voor de gekozen periode.</p>
  <div class="grid">
    <div class="card">Totaal uitgegeven incl. btw<b>${bookMoney(t.purchaseGross)}</b></div>
    <div class="card">BTW terug te vragen*<b>${bookMoney(t.inputVat)}</b></div>
    <div class="card">Uitgaven na aftrek btw<b>${bookMoney(t.spendAfterVat)}</b></div>
    <div class="card">Omzet excl. btw<b>${bookMoney(t.salesEx)}</b></div>
    <div class="card">BTW op verkoop<b>${bookMoney(t.salesVat)}</b></div>
    <div class="card">Indicatief btw-saldo<b>${bookMoney(t.vatDue)}</b></div>
  </div>
  <p><small>* Alleen boekingen die in Vakento als btw-aftrekbaar zijn gemarkeerd. De boekhouder controleert de uiteindelijke fiscale aftrekbaarheid.</small></p>
  <p>Originele gescande bonnen staan, voor zover beschikbaar, in de map <strong>07-bonnen</strong> in dit ZIP-bestand.</p>
  </body></html>`;
  const readme = `Vakento boekhouderspakket ${period}

Inhoud:
- 00-overzicht.html
- verkoopboek.csv
- inkoopboek.csv
- btw-overzicht.csv
- openstaande-posten.csv
- controlepunten.csv
- data-backup.json
- 07-bonnen/ (originele gescande bonnen, indien aanwezig)

Totaal uitgegeven incl. btw: ${bookMoney(t.purchaseGross)}
BTW terug te vragen volgens Vakento: ${bookMoney(t.inputVat)}
Uitgaven na btw-teruggaaf: ${bookMoney(t.spendAfterVat)}

Dit pakket is voorbereid voor de boekhouder. Laat de boekhouder altijd rubricering, fiscale correcties, privégebruik, investeringen/afschrijvingen en btw-aangifte controleren.`;
  return {
    period,
    files:{
      "00-LEESMIJ.txt":readme,
      "00-overzicht.html":summary,
      "01-verkoopboek.csv":bookCsv(sales),
      "02-inkoopboek.csv":bookCsv(purchases),
      "03-btw-overzicht.csv":bookCsv(vat),
      "04-openstaande-posten.csv":bookCsv(open),
      "05-controlepunten.csv":bookCsv(checks),
      "06-data-backup.json":JSON.stringify({exportedAt:new Date().toISOString(),period:{year:t.year,quarter:t.quarter},data},null,2)
    }
  };
}
async function addReceiptFilesToZip(zip, totals) {
  const used = new Set();
  let added = 0;
  for (const {x} of totals.purchases || []) {
    if (!x?.bestand || !x?.cloudPad) continue;
    const pad = [x.cloudPad, x.bestand].filter(Boolean).join("/");
    if (!pad || used.has(pad)) continue;
    used.add(pad);
    try {
      const res = await fetch("/api/cloud/bestand?pad=" + encodeURIComponent(pad), {
        method:"GET",
        credentials:"include",
        cache:"no-store"
      });
      if (!res.ok) continue;
      const blob = await res.blob();
      const safe = String(x.bestand).replace(/[\\/:*?"<>|]/g, "_");
      zip.file("07-bonnen/" + safe, blob);
      added += 1;
    } catch (_) {}
  }
  return added;
}

function viewBoekhouding() {
  data.boekhouding ||= { jaar:new Date().getFullYear(), kwartaal:"all" };
  const t = bookTotals();
  const years = [...new Set([new Date().getFullYear(),...(data.facturen||[]).map(x=>Number(String(x.dag||"").slice(0,4))).filter(Boolean),...(data.inkoop||[]).map(x=>Number(String(x.dag||x.datum||"").slice(0,4))).filter(Boolean)])].sort((a,b)=>b-a);
  return `
    <div class="row"><div><p class="kicker">Boekhouding</p><h1>Klaar voor je boekhouder.</h1>
    <p class="muted">Verkoop, inkoop, btw en open posten in één overzicht.</p></div>
    <div class="actions"><a class="btn btn-ghost" href="/app.html#bon">Bon scannen</a><button class="btn btn-ghost" type="button" data-book-sync>Bonnen uit Cloud laden</button><button class="btn" data-book-export>Boekhouderspakket ZIP</button></div></div>
    <p class="muted" data-book-sync-status>Gescande bonnen uit de Vakento Cloud worden automatisch bijgewerkt.</p>

    <form class="card stack" data-book-filter style="margin-bottom:18px">
      <div class="grid-2">
        <label>Jaar<select name="year">${years.map(y=>`<option value="${y}" ${Number(y)===Number(t.year)?"selected":""}>${y}</option>`).join("")}</select></label>
        <label>Periode<select name="quarter">
          <option value="all" ${t.quarter==="all"?"selected":""}>Heel jaar</option>
          <option value="1" ${t.quarter==="1"?"selected":""}>Kwartaal 1</option>
          <option value="2" ${t.quarter==="2"?"selected":""}>Kwartaal 2</option>
          <option value="3" ${t.quarter==="3"?"selected":""}>Kwartaal 3</option>
          <option value="4" ${t.quarter==="4"?"selected":""}>Kwartaal 4</option>
        </select></label>
      </div>
      <button class="btn btn-ghost" type="submit">Toon periode</button>
    </form>

    <div class="stat-grid">
      <div class="stat"><span>Totaal aankopen incl. btw</span><b>${bookMoney(t.purchaseGross)}</b></div>
      <div class="stat"><span>BTW op aankopen</span><b>${bookMoney(t.purchaseVatAll)}</b></div>
      <div class="stat"><span>BTW terug te vragen*</span><b class="ok">${bookMoney(t.inputVat)}</b></div>
      <div class="stat"><span>BTW nog beoordelen</span><b class="${t.unreviewedVat ? "warn" : "ok"}">${bookMoney(t.unreviewedVat)}</b></div>
      <div class="stat"><span>Uitgaven na bevestigde btw-teruggaaf</span><b>${bookMoney(t.spendAfterVat)}</b></div>
      <div class="stat"><span>Gescande bonnen</span><b>${t.receiptCount}</b></div>
      <div class="stat"><span>Omzet excl.</span><b>${bookMoney(t.salesEx)}</b></div>
      <div class="stat"><span>Kosten excl.</span><b>${bookMoney(t.purchaseEx)}</b></div>
      <div class="stat"><span>Resultaat*</span><b>${bookMoney(t.result)}</b></div>
      <div class="stat"><span>BTW verkoop</span><b>${bookMoney(t.salesVat)}</b></div>
      <div class="stat"><span>BTW-saldo*</span><b>${bookMoney(t.vatDue)}</b></div>
      <div class="stat"><span>Open te ontvangen</span><b>${bookMoney(t.open)}</b></div>
      <div class="stat"><span>Controlepunten</span><b class="${t.review?"warn":"ok"}">${t.review}</b></div>
    </div>
    <p class="muted">* BTW terug te vragen telt alleen boekingen mee die je als <strong>btw aftrekbaar</strong> hebt gemarkeerd. De boekhouder controleert de uiteindelijke fiscale aftrekbaarheid.</p>

    <section class="card" style="margin-top:18px">
      <div class="row">
        <div><p class="kicker">Bonnen</p><h2>Gescande aankoopbonnen</h2><p class="muted">Open de originele bon en geef aan of de btw volgens jou zakelijk aftrekbaar is.</p></div>
        <a class="btn" href="/app.html#bon">Nieuwe bon scannen</a>
      </div>
      <div class="list" style="margin-top:12px">
        ${t.purchases.filter(({x})=>x.bestand).length
          ? t.purchases.filter(({x})=>x.bestand).map(({x,c})=>{
              const fullPad = [x.cloudPad,x.bestand].filter(Boolean).join("/");
              return `<article class="item">
                <div><strong>${esc(x.leverancier||"Bon")}</strong><span>${esc(x.dag||x.datum||"")} · ${bookMoney(c.gross)} incl. btw · btw ${bookMoney(c.vat)}</span></div>
                <div class="actions">
                  ${fullPad ? `<a class="btn btn-ghost" target="_blank" rel="noopener" href="/api/cloud/bestand?pad=${encodeURIComponent(fullPad)}">Open bon</a>` : ""}
                  <button class="btn btn-ghost" type="button" data-book-edit="${esc(x.id||"")}">Aanpassen</button>
                  <label>BTW aftrekbaar
                    <select data-book-deductible="${esc(x.id||"")}">
                      <option value="" ${x.btwAftrekbaar==null?"selected":""}>Nog beoordelen</option>
                      <option value="1" ${x.btwAftrekbaar===true?"selected":""}>Ja</option>
                      <option value="0" ${x.btwAftrekbaar===false?"selected":""}>Nee</option>
                    </select>
                  </label>
                </div>
              </article>`;
            }).join("")
          : '<article class="item"><strong>Nog geen gescande bonnen</strong><span>Scan je eerste bon met de Vakento-app.</span></article>'}
      </div>
    </section>

    <dialog class="contact-dialog" data-book-edit-dialog>
      <form class="contact-form" data-book-edit-form>
        <div class="row">
          <div><p class="kicker">Aankoopbon</p><h2>Bon aanpassen</h2></div>
          <button class="btn btn-ghost" type="button" data-book-edit-close>Sluiten</button>
        </div>
        <input type="hidden" name="id">
        <div class="grid-2">
          <label>Datum<input name="date" type="date" required></label>
          <label>Leverancier<input name="supplier" maxlength="80" required></label>
        </div>
        <label>Omschrijving / notitie<input name="text" maxlength="180"></label>
        <div class="grid-2">
          <label>Totaal incl. btw<input name="gross" type="number" step=".01" min="0" required></label>
          <label>BTW-tarief
            <select name="vat">
              <option value="">Nog bepalen</option>
              <option value="21">21%</option>
              <option value="9">9%</option>
              <option value="0">0%</option>
            </select>
          </label>
        </div>
        <label>Categorie
          <select name="category">
            <option value="">Nog kiezen</option>
            <option value="4000">4000 · Inkoop materialen</option>
            <option value="4100">4100 · Uitbesteed werk</option>
            <option value="4200">4200 · Gereedschap en klein materiaal</option>
            <option value="4300">4300 · Auto en vervoer</option>
            <option value="4500">4500 · Kantoor en administratie</option>
            <option value="4600">4600 · Telefoon, internet en software</option>
            <option value="4700">4700 · Reclame en verkoop</option>
            <option value="4800">4800 · Verzekeringen en bankkosten</option>
            <option value="4900">4900 · Overige bedrijfskosten</option>
            <option value="4999">4999 · Te rubriceren</option>
          </select>
        </label>
        <div class="grid-2">
          <label>Betaald met
            <select name="paidWith">
              <option value="">Niet opgegeven</option>
              <option>Zakelijke rekening</option>
              <option>Pin / betaalpas</option>
              <option>Creditcard</option>
              <option>Contant</option>
              <option>Privé voorgeschoten</option>
            </select>
          </label>
          <label>BTW aftrekbaar
            <select name="deductible">
              <option value="">Nog beoordelen</option>
              <option value="1">Ja</option>
              <option value="0">Nee</option>
            </select>
          </label>
        </div>
        <div class="card" style="padding:12px">
          <div class="grid-2">
            <div><span class="muted">Excl. btw</span><strong data-book-edit-net style="display:block">—</strong></div>
            <div><span class="muted">BTW-bedrag</span><strong data-book-edit-vat style="display:block">—</strong></div>
          </div>
        </div>
        <div class="actions">
          <button class="btn" type="submit">Wijzigingen bewaren</button>
          <button class="btn btn-ghost" type="button" data-book-edit-close>Annuleren</button>
        </div>
        <p class="muted" data-book-edit-status hidden></p>
      </form>
    </dialog>

    <section class="card" style="margin-top:18px">
      <p class="kicker">Nieuwe inkoopboeking</p><h2>Kosten vastleggen</h2>
      <form class="stack" data-book-purchase>
        <div class="grid-2"><label>Datum<input name="date" type="date" value="${iso(new Date())}" required></label><label>Leverancier<input name="supplier" required></label></div>
        <label>Omschrijving<input name="text"></label>
        <div class="grid-2"><label>Bedrag incl. btw<input name="gross" type="number" step=".01" min="0" required></label><label>BTW<select name="vat"><option value="21">21%</option><option value="9">9%</option><option value="0">0%</option></select></label></div>
        <label>Categorie<select name="category"><option value="4000">4000 · Inkoop materialen</option><option value="4100">4100 · Uitbesteed werk</option><option value="4200">4200 · Gereedschap en klein materiaal</option><option value="4300">4300 · Auto en vervoer</option><option value="4500">4500 · Kantoor en administratie</option><option value="4600">4600 · Telefoon, internet en software</option><option value="4700">4700 · Reclame en verkoop</option><option value="4800">4800 · Verzekeringen en bankkosten</option><option value="4900">4900 · Overige bedrijfskosten</option><option value="4999" selected>4999 · Te rubriceren</option></select></label>
        <div class="grid-2"><label>Betaalwijze<select name="paidWith"><option>Bank</option><option>Pin / betaalpas</option><option>Creditcard</option><option>Contant</option></select></label><label>Status<select name="status"><option value="betaald">Betaald</option><option value="open">Nog te betalen</option></select></label></div>
        <label style="display:flex;gap:9px;align-items:flex-start"><input type="checkbox" name="deductible" value="1"><span><strong>BTW aftrekbaar</strong><br><span class="muted">Alleen aanvinken als je zeker weet dat deze btw zakelijk aftrekbaar is.</span></span></label>
        <button class="btn" type="submit">Boeking bewaren</button>
      </form>
    </section>

    <h2 style="margin-top:22px">Verkoopboek</h2>
    <div class="table-wrap"><table class="table"><thead><tr><th>Datum</th><th>Nr</th><th>Klant</th><th>Excl.</th><th>BTW</th><th>Incl.</th><th>Status</th></tr></thead><tbody>
      ${t.sales.map(({f,c})=>`<tr><td>${esc(f.dag||"")}</td><td>${esc(f.nr||"")}</td><td>${esc(klant(data,f.klant)?.name||"")}</td><td>${bookMoney(c.ex)}</td><td>${bookMoney(c.vat)}</td><td>${bookMoney(c.incl)}</td><td>${esc(f.status||"")}</td></tr>`).join("") || '<tr><td colspan="7">Geen verkoopfacturen.</td></tr>'}
    </tbody></table></div>

    <h2 style="margin-top:22px">Inkoopboek</h2>
    <div class="table-wrap"><table class="table"><thead><tr><th>Datum</th><th>Leverancier</th><th>Categorie</th><th>Excl.</th><th>BTW</th><th>Incl.</th><th>BTW aftrek</th><th>Controle</th></tr></thead><tbody>
      ${t.purchases.map(({x,c})=>`<tr><td>${esc(x.dag||x.datum||"")}</td><td>${esc(x.leverancier||"")}</td><td>${esc(x.categorie||"4999")}</td><td>${bookMoney(c.net)}</td><td>${c.rate==null?"?":c.rate+"%"} · ${bookMoney(c.vat)}</td><td>${bookMoney(c.gross)}</td><td><select data-book-deductible="${esc(x.id||"")}"><option value="" ${x.btwAftrekbaar==null?"selected":""}>Nog beoordelen</option><option value="1" ${x.btwAftrekbaar===true?"selected":""}>Ja</option><option value="0" ${x.btwAftrekbaar===false?"selected":""}>Nee</option></select></td><td class="${c.rate===null||!x.categorie||x.btwAftrekbaar==null?"warn":"ok"}">${c.rate===null||!x.categorie||x.btwAftrekbaar==null?"Nakijken":"Compleet"}</td></tr>`).join("") || '<tr><td colspan="8">Geen inkoopboekingen.</td></tr>'}
    </tbody></table></div>
  `;
}

async function saveReceiptCorrectionToCloud(row) {
  if (!row?.cloudPad || !row?.bestand) return false;
  const jsonName = String(row.bestand).replace(/\.[^.]+$/, ".json");
  const jsonPad = [row.cloudPad, jsonName].filter(Boolean).join("/");
  let meta = {};
  try {
    const res = await fetch("/api/cloud/bestand?pad=" + encodeURIComponent(jsonPad), {
      method:"GET",
      credentials:"include",
      cache:"no-store"
    });
    if (res.ok) meta = await res.json();
  } catch (_) {}

  const calc = purchaseBookCalc(row);
  meta = {
    ...meta,
    datum: row.dag || row.datum || "",
    leverancier: row.leverancier || "",
    notitie: row.tekst || row.notitie || "",
    bedragInclBtw: calc.gross,
    bedragExclBtw: calc.net,
    btwBedrag: calc.vat,
    btw: calc.rate,
    btwIsInbegrepen: true,
    betaaldMet: row.betaaldMet || row.betaalwijze || "",
    categorie: row.categorie || "",
    btwAftrekbaar: row.btwAftrekbaar,
    bestand: row.bestand,
    handmatigAangepast: true,
    aangepastOp: new Date().toISOString()
  };

  const q = new URLSearchParams({ pad: row.cloudPad, naam: jsonName });
  const res = await fetch("/api/cloud/upload?" + q, {
    method:"POST",
    credentials:"include",
    body:new Blob([JSON.stringify(meta, null, 2)], {type:"application/json"})
  });
  return res.ok;
}



function offerteEditorRegel(r = {}) {
  const kor = korActive(data);
  const aantal = Number(r.aantal ?? 1) || 1;
  const btwVerlegd = r.btwVerlegd === true || r.btw === "verlegd";
  const btw = kor || btwVerlegd ? 0 : ([0, 9, 21].includes(Number(r.btw)) ? Number(r.btw) : 21);
  const factor = 1 + btw / 100;
  const eenheid = String(r.eenheid || "st");
  const prijsInvoer = r.prijsInvoer === "excl" ? "excl" : "incl";

  let stukprijsExcl = Number(r.stukprijs);
  let stukprijsIncl = Number(r.stukprijsInclBtw ?? r.prijsInclBtw);

  if (!Number.isFinite(stukprijsExcl)) {
    const legacy = Number(r.bedrag);
    stukprijsExcl = Number.isFinite(legacy) ? legacy / aantal : NaN;
  }
  if (!Number.isFinite(stukprijsIncl) && Number.isFinite(stukprijsExcl)) {
    stukprijsIncl = stukprijsExcl * factor;
  }
  if (!Number.isFinite(stukprijsExcl) && Number.isFinite(stukprijsIncl)) {
    stukprijsExcl = stukprijsIncl / factor;
  }
  if (!Number.isFinite(stukprijsExcl)) stukprijsExcl = 0;
  if (!Number.isFinite(stukprijsIncl)) stukprijsIncl = 0;

  const bedragExcl = aantal * stukprijsExcl;
  const bedragIncl = aantal * stukprijsIncl;

  return `<div class="offer-editor-line" data-offer-line data-price-mode="${prijsInvoer}">
    <div class="offer-editor-description">
      <label>Omschrijving
        <input name="regel_tekst" value="${esc(r.tekst || "")}" placeholder="Bijvoorbeeld: schilderen kozijnen" spellcheck="false" lang="nl" autocapitalize="sentences" required>
      </label>
      <label class="offer-extra-label">Extra informatie
        <input name="regel_extra" value="${esc(r.extra || "")}" placeholder="Optioneel: materiaal, kleur, uitvoering..." spellcheck="false" lang="nl" autocapitalize="sentences">
      </label>
    </div>
    <label>Aantal
      <input name="regel_aantal" type="number" min="0" step="0.01" value="${aantal}">
    </label>
    <label>Eenheid
      <select name="regel_eenheid">
        ${["st","uur","m","m²","m³","set","keer","dag"].map((x) => `<option value="${x}" ${x === eenheid ? "selected" : ""}>${x}</option>`).join("")}
      </select>
    </label>
    <label ${kor ? 'hidden style="display:none"' : ""}>Prijs excl. btw
      <input name="regel_prijs_excl" type="number" min="0" step="0.01" value="${stukprijsExcl.toFixed(2)}" inputmode="decimal">
    </label>
    <label class="offer-price-incl">${kor ? "Stukprijs" : "Prijs incl. btw"}
      <input name="regel_prijs_incl" type="number" min="0" step="0.01" value="${stukprijsIncl.toFixed(2)}" inputmode="decimal">
    </label>
    <label ${kor ? 'hidden style="display:none"' : ""}>BTW
      <select name="regel_btw">
        <option value="21" ${btw === 21 ? "selected" : ""}>21%</option>
        <option value="9" ${btw === 9 ? "selected" : ""}>9%</option>
        <option value="0" ${btw === 0 && !btwVerlegd ? "selected" : ""}>0%</option>
        <option value="verlegd" ${btwVerlegd ? "selected" : ""}>Btw verlegd</option>
      </select>
    </label>
    <div class="offer-editor-line-total">
      <span>${kor ? "Regeltotaal" : "Regeltotaal incl."}</span>
      <strong data-offer-line-total>${euro(bedragIncl)}</strong>
      <small data-offer-line-excl ${kor ? 'hidden style="display:none"' : ""}>${euro(bedragExcl)} excl.</small>
    </div>
    <button class="offer-line-remove" type="button" data-offer-remove aria-label="Regel verwijderen">×</button>
  </div>`;
}

function offerteRegelsUitEditor(form) {
  return [...form.querySelectorAll("[data-offer-line]")].map((row) => {
    const aantal = Math.max(0, Number(row.querySelector('[name="regel_aantal"]')?.value || 0));
    const btwKeuze = korActive(data) ? "0" : String(row.querySelector('[name="regel_btw"]')?.value || "21");
    const btwVerlegd = btwKeuze === "verlegd";
    const btw = btwVerlegd ? 0 : Number(btwKeuze || 21);
    const factor = 1 + btw / 100;
    const mode = row.dataset.priceMode === "excl" ? "excl" : "incl";
    const inputExcl = Math.max(0, Number(row.querySelector('[name="regel_prijs_excl"]')?.value || 0));
    const inputIncl = Math.max(0, Number(row.querySelector('[name="regel_prijs_incl"]')?.value || 0));
    const stukprijs = mode === "incl" ? inputIncl / factor : inputExcl;
    const stukprijsInclBtw = mode === "incl" ? inputIncl : inputExcl * factor;
    return {
      tekst: String(row.querySelector('[name="regel_tekst"]')?.value || "").trim(),
      extra: String(row.querySelector('[name="regel_extra"]')?.value || "").trim(),
      aantal,
      eenheid: String(row.querySelector('[name="regel_eenheid"]')?.value || "st"),
      stukprijs: Math.round(stukprijs * 10000) / 10000,
      stukprijsInclBtw: Math.round(stukprijsInclBtw * 100) / 100,
      prijsInvoer: mode,
      bedrag: Math.round(aantal * stukprijs * 100) / 100,
      bedragInclBtw: Math.round(aantal * stukprijsInclBtw * 100) / 100,
      btw,
      btwVerlegd,
    };
  }).filter((r) => r.tekst);
}

function viewPapier(vasteSoort = "") {
  const p = papierVan(data);
  const soort = vasteSoort || papierSoort();
  const lossePagina = vasteSoort === "offerte" || vasteSoort === "factuur";
  const kor = korActive(data);
  return `
    <div class="row"><div>
      <p class="kicker">${soort === "offerte" ? "Offertes" : soort === "factuur" ? "Facturen" : "Administratie"}</p>
      <h1>${soort === "offerte" ? "Offertes" : soort === "factuur" ? "Facturen" : "Wat wil je maken?"}</h1>
      <p class="muted">${soort === "offerte" ? "Maak zelf een offerte of gebruik Vakento AI." : soort === "factuur" ? "Maak en beheer je facturen op één plek." : "Kies een offerte of een factuur."}</p>
    </div>
      <button class="btn btn-ghost" data-act="klant">Klant toevoegen</button></div>

    ${!lossePagina ? `<div class="simple-actions" style="grid-template-columns:repeat(2,minmax(0,1fr));margin-top:14px">
      <a class="simple-action" href="/offertes.html" style="min-height:105px">
        <span class="simple-icon">✎</span>
        <strong>Offertes</strong>
        <small>Zelf maken of met Vakento AI.</small>
      </a>
      <a class="simple-action" href="/facturen.html" style="min-height:105px">
        <span class="simple-icon">€</span>
        <strong>Facturen</strong>
        <small>Nieuwe factuur maken en betalingen beheren.</small>
      </a>
    </div>` : ""}

    <form class="card stack" data-kor-settings>
      <label><input type="checkbox" name="kor" ${kor ? "checked" : ""}> Mijn onderneming neemt deel aan de KOR</label>
      <p class="muted">${kor ? KOR_TEXT : "Na inschakelen worden nieuwe offertes en facturen zonder btw aangemaakt."} Bestaande documenten blijven ongewijzigd. Controleer de ingangsdatum van je deelname.</p>
      <button class="btn btn-ghost" type="submit">Btw-instelling bewaren</button>
    </form>
    <div class="grid-2 papier-set">
      <form class="card stack" data-papier>
        <p class="kicker">Eigen briefpapier</p>
        <h3>Logo erop. Jouw zaak bovenaan.</h3>
        <label>Bedrijfsnaam<input name="firm" value="${esc(data.firm || "")}" required></label>
        <label>Adres<input name="adres" value="${esc(p.adres)}" placeholder="Straat 1"></label>
        <div class="grid-2">
          <label>Postcode<input name="postcode" value="${esc(p.postcode)}"></label>
          <label>Plaats<input name="plaats" value="${esc(p.plaats)}"></label>
        </div>
        <label>Telefoon<input name="tel" value="${esc(p.tel)}"></label>
        <label>E-mail<input name="mail" type="email" value="${esc(p.mail)}"></label>
        <label>KvK<input name="kvk" value="${esc(p.kvk)}"></label>
        <label>btw-nummer<input name="btw" value="${esc(p.btw)}"></label>
        <label>IBAN<input name="iban" value="${esc(p.iban)}"></label>
        <label>Voettekst<textarea name="voet" rows="2" spellcheck="false" lang="nl" autocapitalize="sentences">${esc(p.voet)}</textarea></label>
        <label>Logo (png, jpg, svg)<input name="logo" type="file" accept="image/png,image/jpeg,image/webp,image/svg+xml"></label>
        <div class="actions">
          <button class="btn" type="submit">Briefpapier bewaren</button>
          ${p.logo ? `<button class="btn btn-ghost" type="button" data-logo-weg>Logo eraf</button>` : ""}
        </div>
      </form>
      <div class="card">${previewBrief(data)}</div>
    </div>
    ${soort === "offerte" ? `<form class="card stack offer-editor-card" data-offerte-editor>
      <div class="offer-editor-heading">
        <div>
          <p class="kicker">Nieuwe offerte</p>
          <h2>Hoe wil je de offerte maken?</h2>
          <p class="muted">Kies zelf invullen of laat Vakento AI een eerste opzet berekenen. Je kunt alles daarna nog aanpassen.</p>
        </div>
        <div class="offer-editor-head-meta">
          <span class="offer-number-preview">Offertenummer <strong>${huidigVolgendOfferteNummer()}</strong></span>
          <span class="offer-editor-badge">Concept</span>
        </div>
      </div>

      <div class="offer-mode-switch" role="group" aria-label="Manier van offerte maken">
        <button type="button" class="offer-mode-card active" data-offer-mode="manual" aria-pressed="true">
          <span class="offer-mode-icon">✎</span>
          <span><strong>Zelf offerte maken</strong><small>Vul zelf omschrijving, aantallen, prijzen en btw in.</small></span>
        </button>
        <button type="button" class="offer-mode-card" data-offer-mode="ai" aria-pressed="false">
          <span class="offer-mode-icon">✦</span>
          <span><strong>Offerte maken met AI</strong><small>Beschrijf de klus en laat Vakento uren, regels en prijzen voorstellen.</small></span>
        </button>
      </div>

      <div class="offer-editor-meta">
        <label>Klant
          ${
            data.klanten.length
              ? `<select name="klant" required>${data.klanten.map((c) => `<option value="${c.id}">${esc(c.name)}</option>`).join("")}</select>`
              : `<span class="muted">Nog geen klant. Voeg eerst een contact toe.</span>`
          }
        </label>
        <label>Titel
          <input name="titel" placeholder="Bijvoorbeeld: Buitenschilderwerk woning" spellcheck="false" lang="nl" autocapitalize="sentences" required>
        </label>
        <label>Offertedatum
          <input name="datum" type="date" value="${iso(new Date())}">
        </label>
        <label>Geldig tot
          <input name="geldigTot" type="date" value="${iso(addDays(new Date(), 30))}">
        </label>
      </div>

      <label>Introductie
        <textarea name="intro" rows="3" spellcheck="false" lang="nl" autocapitalize="sentences" placeholder="Bijvoorbeeld: Hierbij ontvangt u onze offerte voor de afgesproken werkzaamheden."></textarea>
      </label>

      <div class="offer-editor-lines-head">
        <div>
          <strong>Offerteregels</strong>
          <span class="muted">Omschrijving, aantal, prijs en btw per onderdeel.</span>
        </div>
        <button class="btn btn-ghost" type="button" data-offer-add>+ Nieuwe regel</button>
      </div>

      <div class="offer-editor-lines" data-offer-lines>
        ${offerteEditorRegel({ aantal: 1, eenheid: "st", stukprijsInclBtw: 0, prijsInvoer: "incl", btw: 21 })}
      </div>

      <div class="offer-editor-ai" data-offer-ai-panel hidden>
        <label>Sneller met Vakento AI
          <textarea name="vraag" rows="2" spellcheck="false" lang="nl" autocapitalize="sentences" placeholder="Bijvoorbeeld: plafond 44 m² spuiten, muren 42 m² schilderen en 3 kozijnen aflakken"></textarea>
        </label>
        <label ${kor ? 'hidden style="display:none"' : ""}>BTW-categorie
          <select name="btwCategorie">
            <option value="standaard21">21% standaard</option>
            <option value="schilder9">9% schilderwerk woning ouder dan 2 jaar</option>
            <option value="stukadoor9">9% stukadoorswerk woning ouder dan 2 jaar</option>
            <option value="behang9">9% behangen woning ouder dan 2 jaar</option>
            <option value="isolatieMix">Isolatie: arbeid 9%, materiaal 21%</option>
            <option value="schoonmaak9">9% schoonmaak in woning</option>
            <option value="verlegd">Btw verlegd</option>
          </select>
        </label>
        <button class="btn btn-ghost" type="button" data-offer-ai>Vul offerteregels met AI</button>
      </div>

      <label>Opmerkingen / afspraken
        <textarea name="opmerkingen" rows="3" spellcheck="false" lang="nl" autocapitalize="sentences" placeholder="Planning, betaling, meerwerk of andere afspraken."></textarea>
      </label>

      <div class="offer-editor-footer">
        <div class="offer-editor-totals" aria-live="polite">
          <span ${kor ? 'hidden style="display:none"' : ""}>Excl. btw <strong data-offer-excl>€ 0,00</strong></span>
          <span ${kor ? 'hidden style="display:none"' : ""}>BTW <strong data-offer-vat>€ 0,00</strong></span>
          <span class="offer-editor-grand">${kor ? "Totaal" : "Incl. btw"} <strong data-offer-incl>€ 0,00</strong></span>
        </div>
        <div class="actions">
          <button class="btn" type="submit">Opslaan als concept</button>
        </div>

      </div>
    </form>` : ""}

    ${soort === "factuur" ? `
    <form class="card stack offer-editor-card" data-factuur-editor>
      <div class="offer-editor-heading">
        <div>
          <p class="kicker">Nieuwe factuur</p>
          <h2>Factuur maken</h2>
          <p class="muted">Vul klant, omschrijving, bedrag en btw in. Daarna kun je de factuur op briefpapier openen of als pdf printen.</p>
        </div>
        <div class="offer-editor-head-meta">
          <span class="offer-number-preview">Factuurnummer <strong>${huidigVolgendFactuurNummer()}</strong></span>
          <span class="offer-editor-badge">Open</span>
        </div>
      </div>

      <div class="offer-editor-meta">
        <label>Klant
          ${
            data.klanten.length
              ? `<select name="klant" required>${data.klanten.map((c) => `<option value="${c.id}">${esc(c.name)}</option>`).join("")}</select>`
              : `<span class="muted">Nog geen klant. Voeg eerst een contact toe.</span>`
          }
        </label>
        <label>Factuurdatum
          <input name="dag" type="date" value="${iso(new Date())}" required>
        </label>
      </div>

      <label>Omschrijving
        <textarea name="titel" rows="3" spellcheck="false" lang="nl" autocapitalize="sentences" placeholder="Bijvoorbeeld: Schilderwerk woonkamer volgens afspraak" required></textarea>
      </label>

      <div class="grid-2">
        <label>${kor ? "Volledig bedrag" : "Volledig bedrag excl. btw"}
          <input name="bedragBasis" type="number" min="0" step="0.01" placeholder="0,00" required>
        </label>
        <label ${kor ? 'hidden style="display:none"' : ""}>BTW
          <select name="btw">
            <option value="21">21%</option>
            <option value="9">9%</option>
            <option value="0" ${kor ? "selected" : ""}>0%</option>
            <option value="verlegd">Btw verlegd</option>
          </select>
        </label>
      </div>

      <div class="grid-2">
        <label>Factuursoort
          <select name="factuurSoort">
            <option value="normaal">Normale factuur</option>
            <option value="aanbetaling">Aanbetalingsfactuur</option>
          </select>
        </label>
        <label data-aanbetaling-percentage hidden>Aanbetaling %
          <input name="aanbetalingPercentage" type="number" min="1" max="100" step="1" value="30" inputmode="numeric">
        </label>
      </div>

      <div class="card" data-aanbetaling-preview hidden style="padding:14px">
        <div class="row">
          <span class="muted">${kor ? "Factuurbedrag" : "Factuurbedrag excl. btw"}</span>
          <strong data-aanbetaling-excl>€ 0,00</strong>
        </div>
        <div class="row" ${kor ? 'hidden style="display:none"' : ""}>
          <span class="muted">BTW</span>
          <strong data-aanbetaling-btw>€ 0,00</strong>
        </div>
        <div class="row" style="margin-top:6px">
          <strong>Te factureren</strong>
          <strong data-aanbetaling-incl>€ 0,00</strong>
        </div>
      </div>

      <div class="offer-editor-footer">
        <p class="muted" style="margin:0" data-factuur-hint>De factuur wordt opgeslagen als openstaand.</p>
        <button class="btn" type="submit">Factuur opslaan</button>
      </div>
    </form>` : ""}

    ${!soort ? `
      <section class="card" style="margin-top:18px">
        <p class="kicker">Nieuwe documenten</p>
        <h3>Kies hierboven wat je wilt maken.</h3>
        <p class="muted">Offerte en factuur hebben ieder hun eigen invoerscherm.</p>
      </section>
    ` : ""}

    <section style="${vasteSoort === "factuur" ? "display:none" : ""}">
    <h2 style="margin-top:22px">Offertes</h2>
    <div class="list" style="margin:10px 0 24px">
      ${data.offertes
        .map((o) => {
          const btw = btwOverzicht(documentLines(o));
          const locked = hasSignatures(o);
          const hideVat = isKor(o) || zeroVatOffer(o);
          return `<article class="item offer-vat-card">
            <div class="row offer-vat-head">
              <div>
                <strong>${o.nr} · ${o.titel}</strong>
                <span class="muted">${klant(data, o.klant).name} · ${o.status}</span>
              </div>
              <div class="offer-vat-total">
                <small>${isKor(o) ? "Totaal · KOR" : hideVat ? "Totaal" : "Incl. btw"}</small>
                <strong>${euro(btw.incl)}</strong>
              </div>
            </div>

            <div class="offer-vat-lines">
              ${(o.regels || []).map((r, index) => {
                const btwVerlegd = r.btwVerlegd === true || r.btw === "verlegd";
                const tarief = btwVerlegd ? 0 : ([0, 9, 21].includes(Number(r.btw)) ? Number(r.btw) : 21);
                return `<div class="offer-vat-line">
                  <div>
                    <strong>${esc(r.tekst || "Regel")}</strong>
                    <span class="muted">${euro(Number(r.bedrag || 0))}${hideVat ? "" : " excl. btw"}</span>
                  </div>
                  <label ${isKor(o) ? 'hidden style="display:none"' : ""}>BTW
                    <select data-offerte-btw="${o.id}|${index}" ${locked || isKor(o) ? "disabled" : ""}>
                      <option value="21" ${tarief === 21 && !btwVerlegd ? "selected" : ""}>21%</option>
                      <option value="9" ${tarief === 9 && !btwVerlegd ? "selected" : ""}>9%</option>
                      <option value="0" ${tarief === 0 && !btwVerlegd ? "selected" : ""}>0%</option>
                      <option value="verlegd" ${btwVerlegd ? "selected" : ""}>Btw verlegd</option>
                    </select>
                  </label>
                </div>`;
              }).join("")}
            </div>

            <div class="offer-vat-summary" ${hideVat ? 'style="display:none"' : ""}>
              ${btw.basis9 ? `<span>9%: ${euro(btw.basis9)} + ${euro(btw.btw9)} btw</span>` : ""}
              ${btw.basis21 ? `<span>21%: ${euro(btw.basis21)} + ${euro(btw.btw21)} btw</span>` : ""}
              ${btw.basis0 ? `<span>0%: ${euro(btw.basis0)}</span>` : ""}
              ${btw.basisVerlegd ? `<span>Btw verlegd: ${euro(btw.basisVerlegd)}</span>` : ""}
              <strong>Excl. btw ${euro(btw.excl)}</strong>
            </div>

            <div class="actions">
              <button class="btn btn-ghost" data-print="offerte|${o.id}">Briefpapier / PDF</button>
              ${isKor(o) ? '<span class="muted">KOR – vrijgesteld</span>' : ""}
              ${["uitvoerder","klant"].map(role=>o.ondertekening?.handtekeningen?.[role] ? '<span class="ok">'+(role==="klant"?"Klant":"Uitvoerder")+' getekend</span>' : '<button type="button" class="btn btn-ghost" data-sign-offerte="'+esc(o.id)+"|"+role+'">'+(role==="klant"?"Klant":"Uitvoerder")+' ondertekenen</button>').join("")}
              ${o.status !== "akkoord" ? (locked ? "" : `<button class="btn" data-ok="${o.id}">Handmatig op akkoord</button>`) : `<button class="btn btn-ghost" data-doc="bevestiging|${o.id}">Opdrachtbevestiging</button><button class="btn btn-ghost" data-doc="pakbon|${o.id}">Pakbon</button>`}
              <button class="btn btn-ghost offer-delete" type="button" data-offerte-delete="${o.id}" ${locked ? "disabled" : ""}>Verwijderen</button>
            </div>
          </article>`;
        })
        .join("")}
    </div>
    </section>
    <section style="${vasteSoort === "offerte" ? "display:none" : ""}">
    <h2>Facturen</h2>
    <div class="list">
      ${data.facturen
        .map(
          (f) => {
          const factuurCalc = invoiceBookCalc(f);
          const btwLabel = isKor(f) ? " · KOR" : factuurCalc.exVerlegd > 0 ? " · Btw verlegd" : "";
          return `<article class="item"><strong>${f.nr}</strong><span>${f.titel} · ${euro(factuurCalc.incl)} · ${f.status}${btwLabel}</span>
          <div class="actions">
            <button class="btn btn-ghost" data-print="factuur|${f.id}">Briefpapier</button>
            ${f.status === "open" ? `<button class="btn" data-betaald="${f.id}">Ontvangen</button>${!f.termijnGesplitst && f.factuurSoort !== "aanbetaling" && !data.facturen.some(x => x.termijnVan === f.id || x.nr === f.nr + "-T1") ? `<button class="btn btn-ghost" data-termijn="${f.id}">Termijn 40%</button>` : ""}` : `<span class="ok">Betaald</span>`}
          </div></article>`;
        }
        )
        .join("")}
    </div>
    </section>`;
}

function viewUren() {
  const today = iso(new Date());
  return `
    <div class="row"><div><p class="kicker">Urenboek</p><h1>Tik in vanaf de klus.</h1></div></div>
    <form class="card stack" data-uren>
      <label>Wie<select name="person">${roster.map((p) => `<option value="${p.id}">${p.name}</option>`).join("")}</select></label>
      <label>Klus<select name="klus">${data.klussen.map((k) => `<option value="${k.id}">${k.title}</option>`).join("")}</select></label>
      <label>Soort<select name="soort"><option value="werk">Werk</option><option value="reis">Reistijd</option><option value="pauze">Pauze</option><option value="weer">Weer</option></select></label>
      <label>Uren<input name="uren" type="number" step="0.5" value="8" required></label>
      <label>Notitie<input name="note" placeholder="Wat is er gedaan"></label>
      <button class="btn" type="submit">Boek ${today}</button>
    </form>
    <div class="list" style="margin-top:16px">
      ${data.uren
        .slice()
        .reverse()
        .map((u) => `<article class="item"><strong>${person(u.person).name} · ${u.uren} u · ${u.soort || "werk"}</strong><span>${klus(data, u.klus).title} · ${u.day}${u.note ? " · " + u.note : ""}</span></article>`)
        .join("")}
    </div>`;
}

function viewPloeg() {
  return `
    <div class="row"><div><p class="kicker">Ploeg</p><h1>Mensen, rollen, vrij.</h1></div>
      <button class="btn" data-act="mens">Iemand erbij</button></div>
    <div class="list">
      ${roster.map((p) => `<article class="item"><strong>${p.name}</strong><span>${p.role}</span></article>`).join("")}
    </div>
    <h2 style="margin:22px 0 10px">Verlof</h2>
    <div class="list">
      ${data.verlof.map((v) => `<article class="item"><strong>${person(v.person).name}</strong><span>${v.soort} · ${v.from} t/m ${v.to}</span></article>`).join("")}
    </div>`;
}

function viewSpullen() {
  return `
    <div class="row"><div><p class="kicker">Bus en schuur</p><h1>Wat op is, zie je hier.</h1></div>
    <button class="btn" data-act="mat">Artikel</button></div>
    <div class="list">
      ${data.materiaal
        .map(
          (m) => `<article class="item"><strong>${m.naam}</strong><span class="${m.voorraad <= m.min ? "warn" : "ok"}">${m.voorraad} stuks</span>
          <div class="actions"><button class="btn btn-ghost" data-plus="${m.id}">+1</button><button class="btn btn-ghost" data-min="${m.id}">−1</button></div></article>`
        )
        .join("")}
    </div>
    <h2 style="margin:22px 0 10px">Werkbonnen</h2>
    <p class="muted">AI kan de bon schrijven uit de geboekte uren.</p>
    <form class="card stack" data-bon>
      <label>Klus<select name="klus">${data.klussen.map((k) => `<option value="${k.id}">${k.title}</option>`).join("")}</select></label>
      <label>Wat is er gedaan<textarea name="tekst" required rows="3"></textarea></label>
      <label>Foto’s (max 8)<input name="fotos" type="file" accept="image/*" multiple></label>
      <div class="actions">
        <button class="btn btn-ghost" type="button" data-act="ai-bon">AI schrijft de tekst</button>
        <button class="btn" type="submit">Bon opslaan</button>
      </div>
    </form>
    <div class="list" style="margin-top:16px">
      ${data.bonnen
        .map((b) => `<article class="item"><strong>${klus(data, b.klus).title}</strong><span>${b.tekst}</span>
        ${b.photos?.length ? `<div class="photos">${b.photos.map((p) => `<img src="${p}" alt="">`).join("")}</div>` : ""}</article>`)
        .join("")}
    </div>`;
}

function viewWinst() {
  const rows = data.klussen.map((k) => ({ ...k, winst: k.begroot - k.kost }));
  const tot = rows.reduce((a, r) => a + r.winst, 0);
  return `
    <div class="row"><div><p class="kicker">Nacalculatie</p><h1>Winst per klus, niet aan het eind van het jaar.</h1></div></div>
    <div class="stat"><span class="muted">Open winst op lopende klussen</span><b class="${tot < 0 ? "warn" : "ok"}">${euro(tot)}</b></div>
    <table class="table" style="margin-top:16px">
      <thead><tr><th>Klus</th><th>Begroot</th><th>Kosten</th><th>Winst</th></tr></thead>
      <tbody>
        ${rows.map((r) => `<tr><td>${r.title}</td><td>${euro(r.begroot)}</td><td>${euro(r.kost)}</td><td class="${r.winst < 0 ? "warn" : "ok"}">${euro(r.winst)}</td></tr>`).join("")}
      </tbody>
    </table>`;
}

function viewBerichten() {
  return `
    <div class="row"><div><p class="kicker">Ploegchat</p><h1>Kort. Op de klus.</h1></div></div>
    <div class="list">
      ${data.berichten.map((b) => `<article class="item"><strong>${b.who}</strong><span>${b.tekst}</span></article>`).join("")}
    </div>
    <form class="card stack" data-msg style="margin-top:16px">
      <input name="tekst" required placeholder="Bericht naar de ploeg">
      <button class="btn" type="submit">Stuur</button>
    </form>`;
}

function viewBrein() {
  return `
    <div class="row">
      <div>
        <p class="kicker">Brein</p>
        <h1>AI als voorman, jij houdt de sleutel.</h1>
        <p class="muted">Eerst vakregels (uren, voorrijden, materiaal). Daarna scherpt AI de tekst. Jij drukt pas op akkoord.</p>
      </div>
    </div>
    <div class="grid-3">
      <article class="card"><h3>Offerte</h3><p class="muted">Zin van de klant → meetstaat + prijs.</p><a class="btn" href="/offertes.html">Naar offertes</a></article>
      <article class="card"><h3>Week</h3><p class="muted">Vrije vakken vullen met open klussen.</p><a class="btn" href="#/bord">Naar bord</a></article>
      <article class="card"><h3>Bon</h3><p class="muted">Uren worden een tekst voor de klant.</p><a class="btn" href="#/spullen">Naar bonnen</a></article>
    </div>
    <form class="card stack" data-ai-vraag style="margin-top:18px">
      <label>Vraag aan het brein<textarea name="vraag" rows="3" required placeholder="Wat moet ik morgen meenemen naar de camping?"></textarea></label>
      <button class="btn" type="submit">Vraag</button>
    </form>
    <div class="card" id="brein-out" hidden style="margin-top:12px;white-space:pre-wrap"></div>`;
}

function acceptOffer(id) {
  const o = data.offertes.find((x) => x.id === id);
  if (!o) return;
  if (hasSignatures(o) && !fullySigned(o)) return toast("Wacht op de tweede handtekening.");
  o.status = "akkoord";
  const k = klus(data, o.klus);
  if (k) {
    k.status = "ingepland";
    k.people.forEach((pid) => {
      if (!data.inzet.some((i) => i.person === pid && i.day === k.start && i.klus === k.id)) {
        data.inzet.push({ id: "i" + Date.now() + pid, person: pid, klus: k.id, day: k.start });
      }
    });
  }
  toast("Op het bord gezet");
  return persist();
}

function compress(file) {
  return new Promise((resolve) => {
    const img = new Image();
    const url = URL.createObjectURL(file);
    img.onload = () => {
      const c = document.createElement("canvas");
      const scale = Math.min(1, 1200 / img.width);
      c.width = img.width * scale;
      c.height = img.height * scale;
      c.getContext("2d").drawImage(img, 0, 0, c.width, c.height);
      URL.revokeObjectURL(url);
      resolve(c.toDataURL("image/jpeg", 0.72));
    };
    img.src = url;
  });
}

function bind(root) {
  root.querySelector("form[data-start]")?.addEventListener("submit", (e) => {
    e.preventDefault();
    const f = new FormData(e.target);
    const firm = String(f.get("firm") || "").trim();
    const place = String(f.get("place") || "").trim();
    const klantNaam = String(f.get("klant") || "").trim();
    const klusTitel = String(f.get("klus") || "").trim();
    if (!firm || !klantNaam || !klusTitel) return;
    data.firm = firm;
    data.place = place;
    data.papier = data.papier || {};
    data.papier.plaats = place;
    data.ploeg = [{ id: "p1", name: firm, role: "Baas" }];
    const kid = "c" + Date.now();
    data.klanten.unshift({ id: kid, name: klantNaam, plaats: place, tel: "", contact: "" });
    data.klussen.unshift({
      id: "k" + Date.now(),
      title: klusTitel,
      klant: kid,
      status: "ingepland",
      start: iso(new Date()),
      einde: iso(new Date()),
      begroot: 0,
      kost: 0,
      people: ["p1"],
      token: "klus-" + Math.floor(Math.random() * 9000 + 1000),
    });
    try {
      sessionStorage.setItem("vakento.firm", firm);
    } catch (_) {}
    toast("Zaak staat klaar");
    persist();
  });
  root.querySelector("[data-act='briefing']")?.addEventListener("click", async () => {
    const box = root.querySelector("#briefing-out");
    const local = briefing(data, roster);
    box.hidden = false;
    box.innerHTML = "<p class='muted'>Brein leest de dag…</p>";
    const out = await verrijkMetServer("briefing", local, { firm: data.firm });
    box.innerHTML = `<p class="kicker">${out.bron}</p><p>${out.tekst}</p>`;
  });
  root.querySelector("[data-act='ai-plan']")?.addEventListener("click", async () => {
    toast("Brein vult vrije vakken");
    const days = weekDays(weekStart);
    const local = planWeek(data, roster, days);
    const out = await verrijkMetServer("plan", local, { klussen: data.klussen.map((k) => k.title) });
    (out.extra || local.extra).forEach((x) => {
      if (!data.inzet.some((i) => i.person === x.person && i.day === x.day)) {
        data.inzet.push({ id: "i" + Date.now() + x.person + x.day, person: x.person, klus: x.klus, day: x.day });
      }
    });
    persist();
  });


  const offerForm = root.querySelector("form[data-offerte-editor]");
  if (offerForm) {
    const linesBox = offerForm.querySelector("[data-offer-lines]");
    const aiPanel = offerForm.querySelector("[data-offer-ai-panel]");
    const modeButtons = [...offerForm.querySelectorAll("[data-offer-mode]")];

    const setOfferMode = (mode = "manual") => {
      const next = mode === "ai" ? "ai" : "manual";
      offerForm.dataset.offerMode = next;
      modeButtons.forEach((btn) => {
        const active = btn.dataset.offerMode === next;
        btn.classList.toggle("active", active);
        btn.setAttribute("aria-pressed", active ? "true" : "false");
      });
      if (aiPanel) aiPanel.hidden = next !== "ai";
      if (next === "ai") {
        setTimeout(() => offerForm.querySelector('[name="vraag"]')?.focus(), 0);
      } else {
        setTimeout(() => offerForm.querySelector('[name="regel_tekst"]')?.focus(), 0);
      }
    };

    modeButtons.forEach((btn) => btn.addEventListener("click", () => setOfferMode(btn.dataset.offerMode)));

    const syncOfferRow = (row, changedName = "") => {
      if (!row) return;
      if (changedName === "regel_prijs_excl") row.dataset.priceMode = "excl";
      if (changedName === "regel_prijs_incl") row.dataset.priceMode = "incl";

      const mode = row.dataset.priceMode === "excl" ? "excl" : "incl";
      const btwKeuze = korActive(data) ? "0" : String(row.querySelector('[name="regel_btw"]')?.value || "21");
      const btw = btwKeuze === "verlegd" ? 0 : Number(btwKeuze || 21);
      const factor = 1 + btw / 100;
      const exclInput = row.querySelector('[name="regel_prijs_excl"]');
      const inclInput = row.querySelector('[name="regel_prijs_incl"]');
      const aantal = Math.max(0, Number(row.querySelector('[name="regel_aantal"]')?.value || 0));

      let excl = Math.max(0, Number(exclInput?.value || 0));
      let incl = Math.max(0, Number(inclInput?.value || 0));

      if (mode === "incl") {
        excl = factor ? incl / factor : incl;
        if (exclInput) exclInput.value = excl.toFixed(2);
      } else {
        incl = excl * factor;
        if (inclInput) inclInput.value = incl.toFixed(2);
      }

      const totalIncl = row.querySelector("[data-offer-line-total]");
      const totalExcl = row.querySelector("[data-offer-line-excl]");
      if (totalIncl) totalIncl.textContent = euro(aantal * incl);
      if (totalExcl) totalExcl.textContent = euro(aantal * excl) + " excl.";
    };

    const updateOfferTotals = (source = null) => {
      if (source?.closest?.("[data-offer-line]")) {
        syncOfferRow(source.closest("[data-offer-line]"), source.name || "");
      } else {
        offerForm.querySelectorAll("[data-offer-line]").forEach((row) => syncOfferRow(row));
      }

      const regels = offerteRegelsUitEditor(offerForm);
      const excl = regels.reduce((sum, r) => sum + Number(r.bedrag || 0), 0);
      const incl = regels.reduce((sum, r) => sum + Number(r.bedragInclBtw || 0), 0);
      const vat = incl - excl;

      const exclEl = offerForm.querySelector("[data-offer-excl]");
      const vatEl = offerForm.querySelector("[data-offer-vat]");
      const inclEl = offerForm.querySelector("[data-offer-incl]");
      if (exclEl) exclEl.textContent = euro(excl);
      if (vatEl) vatEl.textContent = euro(vat);
      if (inclEl) inclEl.textContent = euro(incl);
    };

    offerForm.querySelector("[data-offer-add]")?.addEventListener("click", () => {
      linesBox?.insertAdjacentHTML("beforeend", offerteEditorRegel({
        aantal:1, eenheid:"st", stukprijsInclBtw:0, prijsInvoer:"incl", btw:21
      }));
      updateOfferTotals();
      linesBox?.lastElementChild?.querySelector('[name="regel_tekst"]')?.focus();
    });

    offerForm.addEventListener("input", (e) => {
      if (e.target.closest("[data-offer-line]")) updateOfferTotals(e.target);
    });
    offerForm.addEventListener("change", (e) => {
      if (e.target.closest("[data-offer-line]")) updateOfferTotals(e.target);
    });

    offerForm.addEventListener("click", (e) => {
      const remove = e.target.closest("[data-offer-remove]");
      if (!remove) return;
      const rows = offerForm.querySelectorAll("[data-offer-line]");
      if (rows.length <= 1) {
        const row = remove.closest("[data-offer-line]");
        row.querySelector('[name="regel_tekst"]').value = "";
        row.querySelector('[name="regel_extra"]').value = "";
        row.querySelector('[name="regel_aantal"]').value = "1";
        row.querySelector('[name="regel_prijs_excl"]').value = "0.00";
        row.querySelector('[name="regel_prijs_incl"]').value = "0.00";
        row.dataset.priceMode = "incl";
      } else {
        remove.closest("[data-offer-line]")?.remove();
      }
      updateOfferTotals();
    });

    offerForm.querySelector("[data-offer-ai]")?.addEventListener("click", async (e) => {
      const btn = e.currentTarget;
      const formData = new FormData(offerForm);
      const vraag = String(formData.get("vraag") || "").trim();
      if (!vraag) return toast("Beschrijf eerst de opdracht");

      const btwCategorie = String(formData.get("btwCategorie") || "standaard21");
      const oldLabel = btn.textContent;

      const regelBtw = (r) => {
        if (korActive(data)) return 0;
        const tekst = String(r?.tekst || "").toLowerCase();
        if (btwCategorie === "verlegd") return 0;
        if (btwCategorie === "standaard21") return 21;
        if (["schilder9","stukadoor9","behang9","schoonmaak9"].includes(btwCategorie)) return 9;
        if (btwCategorie === "isolatieMix") {
          return /(materiaal|isolatieplaat|isolatiemateriaal|pir|pur|glaswol|steenwol|eps|xps|folie|regelwerk|bevestiging)/i.test(tekst) ? 21 : 9;
        }
        return 21;
      };

      const vulRegels = (resultaat) => {
        const bronRegels = Array.isArray(resultaat?.regels) ? resultaat.regels : [];
        if (!bronRegels.length || !linesBox) return false;

        if (offerForm.elements.titel && resultaat?.titel) {
          offerForm.elements.titel.value = resultaat.titel;
        }

        linesBox.innerHTML = bronRegels.map((r) => {
          const btw = regelBtw(r);
          const tekst = String(r?.tekst || "");
          const uurMatch = tekst.match(/([0-9]+(?:[.,][0-9]+)?)\s*(?:uur|u\b)/i);
          const eenheid = String(r?.eenheid || (uurMatch ? "uur" : "st"));
          const aantal = Number(r?.aantal || (uurMatch ? uurMatch[1].replace(",", ".") : 1)) || 1;
          const isArbeid = eenheid === "uur" || /\b(arbeid|uren|uurtarief)\b/i.test(tekst);

          if (isArbeid) {
            const serverPrijsIncl = Number(r?.stukprijsInclBtw ?? r?.prijsInclBtw);
            return offerteEditorRegel({
              tekst:r?.tekst || "Arbeid",
              extra:korActive(data) ? "" : (r?.extra || "Uurtarief € 65,00 inclusief btw"),
              aantal,
              eenheid:"uur",
              stukprijsInclBtw:Number.isFinite(serverPrijsIncl) && serverPrijsIncl > 0 ? serverPrijsIncl : 65,
              prijsInvoer:"incl",
              btw
            });
          }

          const prijsIncl = Number(r?.stukprijsInclBtw ?? r?.prijsInclBtw);
          const bedrag = Number(r?.bedrag || 0);
          const prijsExcl = Number(r?.stukprijs ?? (aantal ? bedrag / aantal : 0));
          return offerteEditorRegel({
            tekst:r?.tekst || "",
            extra:r?.extra || "",
            aantal,
            eenheid,
            stukprijsInclBtw:Number.isFinite(prijsIncl) ? prijsIncl : undefined,
            stukprijs:Number.isFinite(prijsExcl) ? prijsExcl : 0,
            prijsInvoer:Number.isFinite(prijsIncl) ? "incl" : "excl",
            btw
          });
        }).join("");

        updateOfferTotals();
        return true;
      };

      btn.disabled = true;
      btn.textContent = "Regels invullen…";

      try {
        const local = offerteUitTekst(vraag, data.place);
        const lokaalGelukt = vulRegels(local);
        if (!lokaalGelukt) throw new Error("Geen lokale offerteregels");
        toast("Offerteregels ingevuld. AI verfijnt ze nog.");

        btn.textContent = "AI verfijnt…";
        const out = await verrijkMetServer("offerte", local, {
          vraag,
          plaats:data.place,
          uurtariefInclBtw:65,
          prijsVoorkeur:"inclusief btw"
        }, 8000);

        if (Array.isArray(out?.regels) && out.regels.length) {
          vulRegels(out);
        }

        toast(out?.bron === "vakverstand"
          ? "Offerteregels staan klaar."
          : "AI-offerteregels staan klaar. Controleer de bedragen.");
      } catch (err) {
        console.error("Vakento AI-offerte:", err);
        window.VakentoHeal?.report?.(err, { kind:"offerte-ai" });
        toast("Regels konden niet automatisch worden ingevuld");
      } finally {
        btn.disabled = false;
        btn.textContent = oldLabel;
      }
    });


    offerForm.addEventListener("submit", (e) => {
      e.preventDefault();
      const formData = new FormData(offerForm);
      const klantId = String(formData.get("klant") || "");
      const titel = String(formData.get("titel") || "").trim();
      const regels = offerteRegelsUitEditor(offerForm);

      if (!klantId) return toast("Kies eerst een klant");
      if (!titel) return toast("Geef de offerte een titel");
      if (!regels.length) return toast("Voeg minimaal één offerteregel toe");

      const kId = "k" + Date.now();
      const begroot = regels.reduce((sum,r) => sum + Number(r.bedrag || 0), 0);

      data.klussen.unshift({
        id:kId,
        title:titel,
        klant:klantId,
        status:"offerte",
        start:iso(new Date()),
        einde:iso(new Date()),
        begroot,
        kost:0,
        people:[roster[0].id],
        token:"off-" + Math.floor(Math.random()*9000+1000)
      });

      data.offertes.unshift(newDocument(data,{
        id:"o" + Date.now(),
        nr:volgendeOfferteNummer(),
        klant:klantId,
        titel,
        regels,
        status:"concept",
        klus:kId,
        risico:"",
        datum:String(formData.get("datum") || iso(new Date())),
        geldigTot:String(formData.get("geldigTot") || ""),
        intro:String(formData.get("intro") || "").trim(),
        opmerkingen:String(formData.get("opmerkingen") || "").trim(),
        btwCategorie:korActive(data) ? "kor" : String(formData.get("btwCategorie") || "standaard21")
      }));

      toast("Offerte als concept opgeslagen");
      persist();
    });

    setOfferMode("manual");
    updateOfferTotals();
  }

  const invoiceForm = root.querySelector("form[data-factuur-editor]");
  invoiceForm?.addEventListener("submit", (e) => {
    e.preventDefault();
    const formData = new FormData(invoiceForm);
    const klantId = String(formData.get("klant") || "");
    const titel = String(formData.get("titel") || "").trim();
    const basisBedrag = Math.max(0, Number(formData.get("bedragBasis") || 0));
    const factuurSoort = String(formData.get("factuurSoort") || "normaal");
    const percentageRaw = Math.max(1, Math.min(100, Number(formData.get("aanbetalingPercentage") || 30)));
    const percentage = factuurSoort === "aanbetaling" ? percentageRaw : 100;
    const bedrag = Math.round((basisBedrag * percentage / 100) * 100) / 100;
    const btwKeuze = korActive(data) ? "0" : String(formData.get("btw") || "21");
    const btwVerlegd = btwKeuze === "verlegd";
    const btwRaw = btwVerlegd ? 0 : Number(btwKeuze);
    const btw = [0, 9, 21].includes(btwRaw) ? btwRaw : 21;
    const dag = String(formData.get("dag") || iso(new Date()));

    if (!klantId) return toast("Kies eerst een klant");
    if (!titel) return toast("Geef de factuur een omschrijving");
    if (!(basisBedrag > 0)) return toast("Vul een bedrag groter dan 0 in");

    const factuurTitel = factuurSoort === "aanbetaling"
      ? `Aanbetaling ${percentage}% · ${titel}`
      : titel;

    data.facturen.unshift(newDocument(data,{
      id: "f" + Date.now(),
      nr: volgendeFactuurNummer(),
      klant: klantId,
      klus: "",
      titel: factuurTitel,
      bedrag,
      basisBedrag,
      factuurSoort,
      aanbetalingPercentage: percentage,
      regels: [{ tekst: factuurTitel, bedrag, btw, btwVerlegd }],
      status: "open",
      dag,
    }));

    toast("Factuur opgeslagen");
    persist();
  });

  if (invoiceForm) {
    const soortEl = invoiceForm.elements.factuurSoort;
    const pctWrap = invoiceForm.querySelector("[data-aanbetaling-percentage]");
    const pctEl = invoiceForm.elements.aanbetalingPercentage;
    const basisEl = invoiceForm.elements.bedragBasis;
    const btwEl = invoiceForm.elements.btw;
    const preview = invoiceForm.querySelector("[data-aanbetaling-preview]");
    const hint = invoiceForm.querySelector("[data-factuur-hint]");

    const updateAanbetalingPreview = () => {
      const isAanbetaling = String(soortEl?.value || "normaal") === "aanbetaling";
      if (pctWrap) pctWrap.hidden = !isAanbetaling;
      if (preview) preview.hidden = !isAanbetaling;

      const basis = Math.max(0, Number(basisEl?.value || 0));
      const pct = isAanbetaling ? Math.max(1, Math.min(100, Number(pctEl?.value || 30))) : 100;
      const excl = Math.round((basis * pct / 100) * 100) / 100;
      const btwKeuze = korActive(data) ? "0" : String(btwEl?.value || "21");
      const verlegd = btwKeuze === "verlegd";
      const rate = verlegd ? 0 : ([0,9,21].includes(Number(btwKeuze)) ? Number(btwKeuze) : 21);
      const vat = Math.round((excl * rate / 100) * 100) / 100;
      const incl = Math.round((excl + vat) * 100) / 100;

      const exclEl = invoiceForm.querySelector("[data-aanbetaling-excl]");
      const vatEl = invoiceForm.querySelector("[data-aanbetaling-btw]");
      const inclEl = invoiceForm.querySelector("[data-aanbetaling-incl]");
      if (exclEl) exclEl.textContent = euro(excl);
      if (vatEl) vatEl.textContent = verlegd ? "Btw verlegd" : euro(vat);
      if (inclEl) inclEl.textContent = euro(incl);
      if (hint) hint.textContent = isAanbetaling
        ? `Aanbetalingsfactuur: ${pct}% van het volledige bedrag wordt gefactureerd.`
        : "De factuur wordt opgeslagen als openstaand.";
    };

    [soortEl, pctEl, basisEl, btwEl].forEach((el) => {
      el?.addEventListener("input", updateAanbetalingPreview);
      el?.addEventListener("change", updateAanbetalingPreview);
    });
    updateAanbetalingPreview();
  }

  root.querySelectorAll("[data-offerte-btw]").forEach((select) => {
    select.addEventListener("change", () => {
      const [offerteId, indexRaw] = String(select.dataset.offerteBtw || "").split("|");
      const index = Number(indexRaw);
      const offerte = data.offertes.find((o) => o.id === offerteId);
      const regel = offerte?.regels?.[index];
      if (!regel || hasSignatures(offerte) || isKor(offerte)) return;
      const btwKeuze = String(select.value || "21");
      regel.btwVerlegd = btwKeuze === "verlegd";
      regel.btw = regel.btwVerlegd ? 0 : ([0, 9, 21].includes(Number(btwKeuze)) ? Number(btwKeuze) : 21);

      // Offerte aanpassen verandert geen bestaande facturen.

      toast(regel.btwVerlegd ? "BTW aangepast naar verlegd" : "BTW aangepast naar " + regel.btw + "%");
      persist();
    });
  });

  root.querySelector("[data-act='ai-bon']")?.addEventListener("click", async () => {
    const form = root.querySelector("form[data-bon]");
    const klusId = new FormData(form).get("klus");
    const local = werkbonUitUren(data, klusId);
    const out = await verrijkMetServer("bon", local, { klus: klus(data, klusId)?.title });
    form.tekst.value = out.tekst || local.tekst;
    toast("Tekst gezet — check en sla op");
  });
  root.querySelector("form[data-ai-vraag]")?.addEventListener("submit", async (e) => {
    e.preventDefault();
    const vraag = new FormData(e.target).get("vraag");
    const box = root.querySelector("#brein-out");
    box.hidden = false;
    box.textContent = "Even nadenken…";
    const local = { tekst: offerteUitTekst(vraag, data.place).toelichting };
    const out = await verrijkMetServer("vraag", local, { vraag, briefing: briefing(data, roster) });
    box.innerHTML = `<p class="kicker">${out.bron}</p>${out.tekst || local.tekst}`;
  });
  root.querySelector("[data-act='start-uren']")?.addEventListener("click", () => {
    location.hash = "#/uren";
  });
  root.querySelector("[data-act='bon']")?.addEventListener("click", () => {
    location.hash = "#/spullen";
  });
  root.querySelectorAll("[data-offerte-delete]").forEach((btn) => btn.addEventListener("click", () => {
    const id = String(btn.dataset.offerteDelete || "");
    const offerte = data.offertes.find((o) => String(o.id) === id);
    if (!offerte || hasSignatures(offerte)) return toast("Een ondertekende offerte kan niet worden verwijderd.");

    const nummer = String(offerte.nr || "deze offerte");
    if (!confirm(nummer + " verwijderen? Het offertenummer wordt niet opnieuw gebruikt.")) return;

    data.offertes = data.offertes.filter((o) => String(o.id) !== id);
    toast(nummer + " verwijderd. Nummer blijft overgeslagen.");
    persist();
  }));
  root.querySelector("form[data-kor-settings]")?.addEventListener("submit", e => {
    e.preventDefault();
    const enabled = new FormData(e.currentTarget).get("kor") === "on";
    if (enabled !== korActive(data) && !confirm("Deze instelling geldt voor nieuwe documenten. Bestaande documenten worden niet gewijzigd. Klopt dit?")) return;
    data.taxSettings = {...data.taxSettings, kor:enabled};
    toast("Btw-instelling opgeslagen"); persist();
  });
  root.querySelectorAll("[data-sign-offerte]").forEach(btn=>btn.addEventListener("click",()=>{
    const [id,role]=btn.dataset.signOfferte.split("|");
    const o=data.offertes.find(x=>String(x.id)===id); if(!o)return;
    try {
      openSigningDialog(data,o,role,{
        preview:snapshot=>openPapier(htmlOfferte(snapshot,snapshot.offer)),
        onSigned:signed=>{
          const before={...o}, oldInzet=[...data.inzet], k=klus(data,o.klus), oldStatus=k?.status;
          Object.assign(o,signed);
          const saved=fullySigned(o) ? acceptOffer(o.id) : persist();
          if(!saved){
            Object.keys(o).forEach(key=>delete o[key]); Object.assign(o,before);
            data.inzet=oldInzet; if(k)k.status=oldStatus;
            throw new Error("Ondertekening niet opgeslagen. Ververs en probeer opnieuw.");
          }
          if(!fullySigned(o))toast("Handtekening geregistreerd. Wacht op tweede partij.");
        }
      });
    } catch(err){toast(err.message);}
  }));
  root.querySelectorAll("[data-ok]").forEach((btn) => btn.addEventListener("click", () => acceptOffer(btn.dataset.ok)));
  root.querySelector("[data-week='-1']")?.addEventListener("click", () => {
    weekStart = addDays(weekStart, -7);
    persist();
  });
  root.querySelector("[data-week='1']")?.addEventListener("click", () => {
    weekStart = addDays(weekStart, 7);
    persist();
  });
  root.querySelectorAll("[data-add]").forEach((btn) =>
    btn.addEventListener("click", () => {
      const [personId, day] = btn.dataset.add.split("|");
      const k = data.klussen.find((x) => x.status !== "klaar") || data.klussen[0];
      if (!k) {
        toast("Eerst een klus maken");
        return;
      }
      data.inzet.push({ id: "i" + Date.now(), person: personId, klus: k.id, day });
      toast(k.title + " gezet");
      persist();
    })
  );
  root.querySelectorAll("[data-drop]").forEach((btn) =>
    btn.addEventListener("click", () => {
      data.inzet = data.inzet.filter((i) => i.id !== btn.dataset.drop);
      persist();
    })
  );
  root.querySelector("[data-act='klant']")?.addEventListener("click", () => {
    const name = prompt("Naam van de klant of het bedrijf");
    if (!name) return;
    const plaats = prompt("Plaats") || "";
    data.klanten.unshift({ id: "c" + Date.now(), name, contact: "", tel: "", plaats });
    toast("Klant gezet");
    persist();
  });
  root.querySelector("[data-act='mens']")?.addEventListener("click", () => {
    const name = prompt("Naam");
    if (!name) return;
    const role = prompt("Rol, bijvoorbeeld monteur of schilder") || "Ploeg";
    data.ploeg = data.ploeg || [];
    data.ploeg.push({ id: "p" + Date.now(), name, role });
    toast("In de ploeg");
    persist();
  });
  root.querySelector("[data-act='klus']")?.addEventListener("click", () => {
    if (!data.klanten[0]) {
      toast("Eerst een klant");
      return;
    }
    const title = prompt("Naam van de klus");
    if (!title) return;
    data.klussen.unshift({
      id: "k" + Date.now(),
      title,
      klant: data.klanten[0].id,
      status: "ingepland",
      start: iso(new Date()),
      einde: iso(new Date()),
      begroot: 0,
      kost: 0,
      people: [roster[0].id],
      token: "klus-" + Math.floor(Math.random() * 9000 + 1000),
    });
    persist();
  });
  root.querySelectorAll("[data-factuur]").forEach((btn) =>
    btn.addEventListener("click", () => {
      const k = klus(data, btn.dataset.factuur);
      const offerte = data.offertes.find((o) => o.klus === k.id);
      if (offerte && isKor(offerte) !== korActive(data)) return toast("Btw-regime gewijzigd sinds de offerte. Maak een nieuwe factuur met het juiste regime.");
      const regels = offerte?.regels?.length
        ? documentLines(offerte).map(r=>({...r}))
        : [{ tekst: k.title, bedrag: k.begroot, btw: 21 }];
      data.facturen.unshift(newDocument(data,{
        id: "f" + Date.now(),
        nr: volgendeFactuurNummer(),
        klant: k.klant,
        klus: k.id,
        titel: k.title,
        bedrag: k.begroot,
        regels,
        status: "open",
        dag: iso(new Date()),
      }));
      toast("Factuur klaar");
      location.href = "/facturen.html";
      persist();
    })
  );
  root.querySelectorAll("[data-betaald]").forEach((btn) =>
    btn.addEventListener("click", () => {
      const factuur = data.facturen.find((f) => f.id === btn.dataset.betaald);
      if (!factuur) return;
      factuur.status = "betaald";
      factuur.betaaldOp = iso(new Date());
      persist();
    })
  );
  root.querySelector("form[data-uren]")?.addEventListener("submit", (e) => {
    e.preventDefault();
    const f = new FormData(e.target);
    const uren = Number(f.get("uren"));
    const klusId = f.get("klus");
    if (!Number.isFinite(uren) || uren <= 0 || !data.klussen.some(k => String(k.id) === String(klusId))) {
      return toast("Kies een bestaande klus en vul geldige uren in.");
    }
    data.uren.push({
      id: "u" + Date.now(),
      person: f.get("person"),
      klus: klusId,
      day: iso(new Date()),
      uren,
      soort: f.get("soort") || "werk",
      note: f.get("note"),
    });
    const k = klus(data, klusId);
    k.kost = Number(k.kost || 0) + Math.round(uren * 55);
    toast("Uren geboekt");
    persist();
  });
  root.querySelectorAll("[data-plus]").forEach((b) =>
    b.addEventListener("click", () => {
      data.materiaal.find((m) => m.id === b.dataset.plus).voorraad += 1;
      persist();
    })
  );
  root.querySelectorAll("[data-min]").forEach((b) =>
    b.addEventListener("click", () => {
      const m = data.materiaal.find((x) => x.id === b.dataset.min);
      m.voorraad = Math.max(0, m.voorraad - 1);
      persist();
    })
  );
  root.querySelector("[data-act='mat']")?.addEventListener("click", () => {
    const naam = prompt("Artikel");
    if (!naam) return;
    data.materiaal.push({ id: "m" + Date.now(), naam, voorraad: 1, min: 1 });
    persist();
  });
  root.querySelector("form[data-bon]")?.addEventListener("submit", async (e) => {
    e.preventDefault();
    const f = new FormData(e.target);
    const files = [...(e.target.fotos.files || [])].slice(0, 8);
    const photos = [];
    for (const file of files) photos.push(await compress(file));
    data.bonnen.unshift({ id: "b" + Date.now(), klus: f.get("klus"), tekst: f.get("tekst"), photos });
    toast("Bon bewaard");
    persist();
  });
  root.querySelector("form[data-msg]")?.addEventListener("submit", (e) => {
    e.preventDefault();
    const tekst = new FormData(e.target).get("tekst");
    data.berichten.push({ id: "g" + Date.now(), who: "Jij", tekst, at: Date.now() });
    persist();
  });
  root.querySelectorAll("[data-termijn]").forEach((btn) =>
    btn.addEventListener("click", () => {
      const f = data.facturen.find((x) => x.id === btn.dataset.termijn);
      if (!f || f.status !== "open" || f.factuurSoort === "aanbetaling" || f.termijnGesplitst ||
          data.facturen.some(x => x.termijnVan === f.id || x.nr === f.nr + "-T1")) {
        return toast("Deze factuur is al gesplitst of kan niet worden gesplitst.");
      }
      if (isKor(f) !== korActive(data)) return toast("Btw-regime gewijzigd. Maak de termijnfactuur handmatig met het juiste regime.");
      if (!confirm("Deze actie wijzigt het bestaande openstaande factuurbedrag. Alleen gebruiken voor nog niet verstuurde facturen. Doorgaan?")) return;
      const deel = Math.round(f.bedrag * 0.4 * 100) / 100;
      const factor = f.bedrag > 0 ? deel / f.bedrag : 0;
      const termijnRegels = (f.regels || []).map((r) => ({
        ...r,
        bedrag: Math.round(bookNum(r.bedrag) * factor * 100) / 100,
        bedragInclBtw: r.bedragInclBtw != null ? Math.round(bookNum(r.bedragInclBtw) * factor * 100) / 100 : undefined,
      }));
      data.facturen.unshift({
        id: "f" + Date.now(),
        nr: volgendeFactuurNummer(),
        termijnVan: f.id,
        btwRegime: f.btwRegime,
        factuurSoort: "aanbetaling",
        klant: f.klant,
        klus: f.klus || "",
        titel: "Termijn 40% · " + f.titel,
        bedrag: deel,
        regels: termijnRegels.length ? termijnRegels : [{ tekst: "Termijn 40% · " + f.titel, bedrag: deel, btw: f.btw ?? 21, btwVerlegd: f.btwVerlegd === true }],
        status: "open",
        dag: iso(new Date()),
      });
      f.termijnGesplitst = true;
      f.bedrag = Math.round((f.bedrag - deel) * 100) / 100;
      if (Array.isArray(f.regels) && f.regels.length) {
        f.regels = f.regels.map((r) => ({
          ...r,
          bedrag: Math.round(bookNum(r.bedrag) * (1 - factor) * 100) / 100,
          bedragInclBtw: r.bedragInclBtw != null ? Math.round(bookNum(r.bedragInclBtw) * (1 - factor) * 100) / 100 : undefined,
        }));
      }
      toast("Termijnfactuur 40%");
      persist();
    })
  );
  root.querySelectorAll("[data-doc]").forEach((btn) =>
    btn.addEventListener("click", () => {
      const [soort, id] = btn.dataset.doc.split("|");
      const o = data.offertes.find((x) => x.id === id);
      openPapier(htmlDoc(data, o, soort));
    })
  );
  root.querySelectorAll("[data-print]").forEach((btn) =>
    btn.addEventListener("click", () => {
      const [soort, id] = btn.dataset.print.split("|");
      if (soort === "factuur") {
        const f = data.facturen.find((x) => x.id === id);
        openPapier(htmlFactuur(data, f));
        return;
      }
      const o = data.offertes.find((x) => x.id === id);
      openPapier(htmlOfferte(data, o));
    })
  );
  root.querySelector("[data-book-filter]")?.addEventListener("submit", (e) => {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    data.boekhouding = { jaar:Number(f.get("year")), kwartaal:String(f.get("quarter")||"all") };
    persist();
  });

  root.querySelector("[data-book-purchase]")?.addEventListener("submit", (e) => {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const gross = bookNum(f.get("gross"));
    const rate = Number(f.get("vat"));
    const net = rate ? bookRound(gross/(1+rate/100)) : gross;
    const vat = bookRound(gross-net);
    data.inkoop ||= [];
    data.inkoop.unshift({
      id:"bk"+Date.now(),
      dag:String(f.get("date")),
      leverancier:String(f.get("supplier")||"").trim(),
      tekst:String(f.get("text")||"").trim(),
      bedrag:gross,
      bedragInclBtw:gross,
      bedragExclBtw:net,
      btwBedrag:vat,
      btw:rate,
      btwAftrekbaar:f.get("deductible")==="1",
      categorie:String(f.get("category")||"4999"),
      betaaldMet:String(f.get("paidWith")||"Bank"),
      status:String(f.get("status")||"betaald"),
      bron:"handmatig"
    });
    toast("Inkoopboeking bewaard");
    persist();
  });

  async function runBookSync(showToast = false) {
    const syncBtn = root.querySelector("[data-book-sync]");
    const syncStatus = root.querySelector("[data-book-sync-status]");
    if (!syncBtn && !syncStatus) return;
    if (syncBtn) syncBtn.disabled = true;
    if (syncStatus) syncStatus.textContent = "Bonnen uit Cloud laden…";
    try {
      const year = Number(data.boekhouding?.jaar || new Date().getFullYear());
      const changed = await syncScannedReceiptsFromCloud(year);
      if (syncStatus) syncStatus.textContent = changed
        ? "Nieuwe of gewijzigde bonnen uit Cloud geladen."
        : "Bonnen zijn bijgewerkt.";
      if (changed) {
        save(data);
        if (showToast) toast("Bonnen uit Cloud geladen");
        setTimeout(() => render(), 50);
      } else if (showToast) {
        toast("Bonnen zijn al bijgewerkt");
      }
    } catch (ex) {
      if (syncStatus) syncStatus.textContent = "Bonnen laden is niet gelukt: " + (ex.message || ex);
      if (showToast) toast("Bonnen laden mislukt");
    } finally {
      if (syncBtn) syncBtn.disabled = false;
    }
  }

  root.querySelector("[data-book-sync]")?.addEventListener("click", () => runBookSync(true));

  if (location.hash.startsWith("#/boekhouding")) {
    const year = Number(data.boekhouding?.jaar || new Date().getFullYear());
    const autoKey = "vakento.book.sync." + year;
    const last = Number(sessionStorage.getItem(autoKey) || 0);
    if (Date.now() - last > 30000) {
      sessionStorage.setItem(autoKey, String(Date.now()));
      setTimeout(() => runBookSync(false), 20);
    }
  }

  const editDialog = root.querySelector("[data-book-edit-dialog]");
  const editForm = root.querySelector("[data-book-edit-form]");

  function updateBookEditCalc() {
    if (!editForm) return;
    const gross = bookNum(editForm.elements.gross?.value);
    const rateRaw = editForm.elements.vat?.value;
    const rate = rateRaw === "" ? null : Number(rateRaw);
    const net = rate === null ? 0 : rate ? bookRound(gross/(1+rate/100)) : gross;
    const vat = rate === null ? 0 : bookRound(gross-net);
    const netEl = editForm.querySelector("[data-book-edit-net]");
    const vatEl = editForm.querySelector("[data-book-edit-vat]");
    if (netEl) netEl.textContent = rate === null ? "Nog bepalen" : bookMoney(net);
    if (vatEl) vatEl.textContent = rate === null ? "Nog bepalen" : bookMoney(vat);
  }

  root.querySelectorAll("[data-book-edit]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const row = (data.inkoop || []).find((x) => String(x.id) === String(btn.dataset.bookEdit));
      if (!row || !editForm || !editDialog) return;
      const calc = purchaseBookCalc(row);
      editForm.elements.id.value = row.id || "";
      editForm.elements.date.value = row.dag || row.datum || "";
      editForm.elements.supplier.value = row.leverancier || "";
      editForm.elements.text.value = row.tekst || row.notitie || "";
      editForm.elements.gross.value = calc.gross || "";
      editForm.elements.vat.value = calc.rate === null ? "" : String(calc.rate);
      editForm.elements.category.value = row.categorie || "";
      editForm.elements.paidWith.value = row.betaaldMet || row.betaalwijze || "";
      editForm.elements.deductible.value = row.btwAftrekbaar == null ? "" : row.btwAftrekbaar ? "1" : "0";
      const status = editForm.querySelector("[data-book-edit-status]");
      if (status) status.hidden = true;
      updateBookEditCalc();
      editDialog.showModal();
    });
  });

  root.querySelectorAll("[data-book-edit-close]").forEach((btn) => {
    btn.addEventListener("click", () => editDialog?.close());
  });

  editForm?.elements.gross?.addEventListener("input", updateBookEditCalc);
  editForm?.elements.vat?.addEventListener("change", updateBookEditCalc);

  editForm?.addEventListener("submit", async (e) => {
    e.preventDefault();
    const fd = new FormData(editForm);
    const row = (data.inkoop || []).find((x) => String(x.id) === String(fd.get("id")));
    if (!row) return;

    const gross = bookNum(fd.get("gross"));
    const rateRaw = String(fd.get("vat") ?? "");
    const rate = rateRaw === "" ? null : Number(rateRaw);
    const net = rate === null ? 0 : rate ? bookRound(gross/(1+rate/100)) : gross;
    const vat = rate === null ? 0 : bookRound(gross-net);

    row.dag = String(fd.get("date") || "");
    row.leverancier = String(fd.get("supplier") || "").trim();
    row.tekst = String(fd.get("text") || "").trim();
    row.bedrag = gross;
    row.bedragInclBtw = gross;
    row.bedragExclBtw = net;
    row.btwBedrag = vat;
    row.btw = rate;
    row.categorie = String(fd.get("category") || "");
    row.betaaldMet = String(fd.get("paidWith") || "");
    row.btwAftrekbaar = fd.get("deductible") === "" ? null : fd.get("deductible") === "1";
    row.handmatigAangepast = true;

    save(data);
    const status = editForm.querySelector("[data-book-edit-status]");
    if (status) {
      status.hidden = false;
      status.textContent = "Wijzigingen opslaan…";
    }

    let cloudOk = true;
    try {
      cloudOk = await saveReceiptCorrectionToCloud(row);
    } catch (_) {
      cloudOk = false;
    }

    if (status) status.textContent = cloudOk
      ? "Opgeslagen in Boekhouding en Cloud."
      : "Opgeslagen in Boekhouding. Cloud bijwerken is niet gelukt.";

    setTimeout(() => {
      editDialog?.close();
      render();
    }, 450);
  });

  root.querySelectorAll("[data-book-deductible]").forEach((select) => {
    select.addEventListener("change", () => {
      const row = (data.inkoop || []).find((x) => String(x.id) === String(select.dataset.bookDeductible));
      if (!row) return;
      row.btwAftrekbaar = select.value === "" ? null : select.value === "1";
      toast(select.value === "1" ? "BTW gemarkeerd als aftrekbaar" : select.value === "0" ? "BTW gemarkeerd als niet aftrekbaar" : "BTW-aftrek staat op beoordelen");
      persist();
    });
  });

  root.querySelector("[data-book-export]")?.addEventListener("click", async () => {
    const pack = bookPackageFiles();
    if (window.JSZip) {
      const zip = new window.JSZip();
      Object.entries(pack.files).forEach(([name,content])=>zip.file(name,content));
      const totals = bookTotals();
      const receiptCount = await addReceiptFilesToZip(zip, totals);
      zip.file("07-bonnen/LEESMIJ.txt", receiptCount
        ? receiptCount + " originele gescande bon(nen) toegevoegd."
        : "Voor deze periode zijn geen originele gescande bonbestanden gevonden.");
      const blob = await zip.generateAsync({type:"blob"});
      const a = document.createElement("a");
      a.href = URL.createObjectURL(blob);
      a.download = "Vakento-boekhouderspakket-"+pack.period+".zip";
      a.click();
      setTimeout(()=>URL.revokeObjectURL(a.href),2000);
      toast("Boekhouderspakket is klaar, inclusief " + receiptCount + " originele bon(nen)");
    } else {
      downloadBookBlob(pack.files["01-verkoopboek.csv"],"Vakento-"+pack.period+"-verkoopboek.csv");
      toast("ZIP-module niet geladen; verkoopboek los gedownload");
    }
  });

  bindPapier(root, { data, persist, toast });
  bindKantoor(root, { data, persist, toast });
  bindSlim(root, { data, persist, toast });
  bindContacten(root, { data, toast });
  bindBoekhoudingPlus(root, { data, persist, toast });
  bindBoekhouder(root, { data, persist, toast });
  bindCalculatie(root, { data, persist, toast });
  bindBelastingcontrole(root, { data, persist, toast });
  bindRittenFotos(root, { data, persist, toast });
  bindBetalingsherinneringen(root, { data, toast });
  bindRompslomp(root, { toast, commitImport: async (imported, owner) => {
    const user = await me();
    if (!owner || !hasWorkspaceAccess(user) || String(user.id ?? user.user_id ?? "") !== owner || sessionStorage.getItem("vakento.uid") !== owner) throw new Error("Je sessie is veranderd. Niets opgeslagen.");
    if (!location.hash.startsWith("#/rompslomp")) throw new Error("Open de import opnieuw. Niets opgeslagen.");
    const staged = load();
    const fields = { contacts:"klanten", invoices:"facturen", expenses:"inkoop", hours:"uren", products:"artikelen" };
    const before = Object.fromEntries(Object.entries(fields).map(([k,v])=>[k,staged[v].length]));
    mergeImportedData(staged, imported);
    const counts = Object.fromEntries(Object.entries(fields).map(([k,v])=>[k,staged[v].length-before[k]]));
    save(staged);
    data = staged;
    return counts;
  } });
  const cloudBox = root.querySelector("[data-cloud-app]");
  if (cloudBox) mountCloud(cloudBox);
}

function render() {
  data = load();
  const pad = String(location.pathname || "").toLowerCase();
  const standaardHash = pad.endsWith("/offertes.html") ? "#/offertes"
    : pad.endsWith("/facturen.html") ? "#/facturen"
    : "#/";
  const hash = (location.hash || standaardHash).split("?")[0];
  nav(hash);
  const view = routes[hash] || viewVandaag;
  const root = $("#stage");
  root.innerHTML = view();
  bind(root);
}

window.addEventListener("hashchange", render);
render();
