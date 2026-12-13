import { api } from "./api.js";

const state = {
  files: [],
  batch: "",
  analysis: null,
  busy: false,
};

const esc = (s) => String(s ?? "")
  .replace(/&/g, "&amp;")
  .replace(/</g, "&lt;")
  .replace(/>/g, "&gt;")
  .replace(/"/g, "&quot;");

function sizeLabel(bytes) {
  const n = Number(bytes || 0);
  if (n < 1024) return n + " B";
  if (n < 1024 * 1024) return (n / 1024).toFixed(0) + " kB";
  return (n / (1024 * 1024)).toFixed(1) + " MB";
}

function batchId() {
  if (state.batch) return state.batch;
  const rnd = Math.random().toString(36).slice(2, 10);
  state.batch = "rompslomp-" + Date.now() + "-" + rnd;
  return state.batch;
}

function summaryCards(a = {}) {
  const s = a.summary || {};
  const cards = [
    ["Contacten", s.contacts ?? s.contacten ?? 0],
    ["Auditfiles", s.auditfiles ?? 0],
    ["Boekingen", s.transactions ?? 0],
    ["Boekingsregels", s.transactionLines ?? 0],
    ["Facturen", s.invoices ?? s.facturen ?? 0],
    ["Uitgaven", s.expenses ?? s.uitgaven ?? 0],
    ["Uren", s.hours ?? s.uren ?? 0],
    ["Artikelen", s.products ?? s.artikelen ?? 0],
    ["Bestanden", s.documents ?? s.bestanden ?? state.files.length],
  ];
  return cards.map(([label, value]) =>
    `<div class="stat"><span>${esc(label)}</span><b>${esc(value)}</b></div>`
  ).join("");
}

function fileRows() {
  if (!state.files.length) {
    return '<article class="item"><strong>Nog geen bestanden gekozen</strong><span>Download eerst je exports uit Rompslomp en voeg ze hier toe.</span></article>';
  }
  return state.files.map((file, index) => `
    <article class="item">
      <div>
        <strong>${esc(file.name)}</strong>
        <span>${sizeLabel(file.size)} · ${esc(file.type || "bestand")}</span>
      </div>
      <button class="btn btn-ghost" type="button" data-rompslomp-remove="${index}">Verwijderen</button>
    </article>
  `).join("");
}

function analysisHtml() {
  if (!state.analysis) return "";
  const a = state.analysis;
  const warnings = Array.isArray(a.warnings) ? a.warnings : [];
  const duplicates = a.duplicates || {};
  const duplicateTotal = Object.values(duplicates).reduce((n, x) => n + Number(x || 0), 0);

  return `
    <section class="card" style="margin-top:18px" data-rompslomp-analysis>
      <div class="row">
        <div>
          <p class="kicker">Controle vóór importeren</p>
          <h2>Dit heeft Vakento gevonden</h2>
          <p class="muted">Er is nog niets definitief geïmporteerd.</p>
        </div>
      </div>
      <div class="stat-grid" style="margin-top:14px">${summaryCards(a)}</div>
      ${duplicateTotal ? `<p class="warn" style="margin-top:14px">${duplicateTotal} mogelijke dubbele records gevonden. Deze worden bij de import niet blind overschreven.</p>` : ""}
      ${warnings.length ? `
        <div class="card" style="margin-top:14px;padding:14px">
          <strong>Controlepunten</strong>
          <ul>${warnings.map((x) => `<li>${esc(x)}</li>`).join("")}</ul>
        </div>` : ""}
      <label style="display:flex;gap:10px;align-items:flex-start;margin-top:18px">
        <input type="checkbox" data-rompslomp-confirm>
        <span>Ik heb de aantallen gecontroleerd. Bestaande Vakento-gegevens mogen niet worden overschreven.</span>
      </label>
      <div class="actions" style="margin-top:14px">
        <button class="btn" type="button" data-rompslomp-import disabled>Importeer naar Vakento</button>
        <button class="btn btn-ghost" type="button" data-rompslomp-reset>Opnieuw beginnen</button>
      </div>
      <p class="muted" data-rompslomp-result hidden style="margin-top:12px"></p>
    </section>
  `;
}

export function viewRompslomp() {
  return `
    <div class="row">
      <div>
        <p class="kicker">Overstappen</p>
        <h1>Overstappen van Rompslomp</h1>
        <p class="muted">Importeer contacten en open historische boekingen uit een Rompslomp-auditfile.</p>
      </div>
    </div>

    <section class="card">
      <div class="row">
        <div>
          <p class="kicker">Stap 1</p>
          <h2>Voeg je Rompslomp-exports toe</h2>
          <p class="muted">Je kunt meerdere bestanden tegelijk kiezen. Ondersteund: CSV, XLS, XLSX, XAF, XML, ZIP en PDF.</p>
        </div>
        <label class="btn" style="cursor:pointer">
          Bestanden kiezen
          <input type="file" data-rompslomp-files multiple accept=".csv,.xls,.xlsx,.xaf,.xml,.zip,.pdf,text/csv,application/xml,application/pdf" hidden>
        </label>
      </div>

      <div class="list" data-rompslomp-file-list style="margin-top:14px">${fileRows()}</div>

      <div class="card" style="margin-top:16px;padding:14px">
        <strong>Wat Vakento doet</strong>
        <p class="muted" style="margin-top:6px">De bestanden worden eerst veilig op de VPS gezet en geanalyseerd. Pas na jouw controle wordt er geïmporteerd. Bestaande Vakento-data blijft staan.</p>
      </div>

      <div class="actions" style="margin-top:16px">
        <button class="btn" type="button" data-rompslomp-analyse ${state.files.length ? "" : "disabled"}>Analyseer bestanden</button>
        <span class="muted" data-rompslomp-status></span>
      </div>
    </section>

    <section class="card" style="margin-top:18px">
      <p class="kicker">Wat kun je meenemen?</p>
      <div class="grid-2">
        <div><strong>Relaties</strong><p class="muted">Klanten en leveranciers, adressen, e-mail, KvK en btw-nummers.</p></div>
        <div><strong>Verkoop</strong><p class="muted">Facturen, factuurnummers, datums, bedragen, btw en betaalstatus.</p></div>
        <div><strong>Inkoop</strong><p class="muted">Uitgaven, leveranciers en waar mogelijk de originele bon of bijlage.</p></div>
        <div><strong>Uren & artikelen</strong><p class="muted">Urenregistratie en product- of dienstenlijsten wanneer die in de export aanwezig zijn.</p></div>
      </div>
    </section>

    <p><a href="#/auditfiles">Opgeslagen Rompslomp-auditfiles bekijken</a></p>
    <div data-rompslomp-analysis-host>${analysisHtml()}</div>
  `;
}

async function uploadFile(file, batch) {
  const q = new URLSearchParams({ batch, naam: file.name });
  const res = await fetch("/api/import/rompslomp/upload?" + q.toString(), {
    method: "POST",
    credentials: "include",
    cache: "no-store",
    headers: {
      "Content-Type": file.type || "application/octet-stream",
      "X-File-Size": String(file.size || 0),
    },
    body: file,
  });
  const out = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(out.error || (file.name + " kon niet worden geüpload"));
  return out;
}


async function mergeImportedData(data, imported = {}) {
  data.klanten ||= [];
  data.facturen ||= [];
  data.inkoop ||= [];
  data.uren ||= [];
  data.artikelen ||= [];
  data.klussen ||= [];
  data.ploeg ||= [];

  const contactByName = new Map(
    data.klanten.map((c) => [String(c.name || "").trim().toLowerCase(), c])
  );

  const counts = { added: 0, existing: 0 };
  const clean = (value) => String(value ?? "").trim().toLowerCase();
  const numberOf = (contact) => clean(contact.klantnr || contact.customer_number);
  const identity = (contact) => clean(contact.name) + "|" + clean(contact.email);
  const incoming = imported.contacts || [];
  if (incoming.length) {
    const response = await api("/api/contacts", null, "GET");
    const remote = response.contacts || response.contacten;
    if (!Array.isArray(remote)) throw new Error("Vakento kon bestaande contacten niet controleren.");
    const byNumber = new Map(remote.filter(numberOf).map((contact) => [numberOf(contact), contact]));
    const unnumbered = new Map(remote.filter((contact) => !numberOf(contact)).map((contact) => [identity(contact), contact]));
    const byId = new Map(data.klanten.map((contact, index) => [String(contact.id), index]));
    for (const raw of incoming) {
      let saved = numberOf(raw) ? byNumber.get(numberOf(raw)) : unnumbered.get(identity(raw));
      if (saved) {
        counts.existing++;
      } else {
        const { id, bron, ...payload } = raw;
        const out = await api("/api/contacts", payload, "POST");
        saved = out.contact;
        if (!saved?.id) throw new Error("Vakento heeft de opslag van een contact niet bevestigd.");
        if (numberOf(raw)) byNumber.set(numberOf(raw), saved);
        else unnumbered.set(identity(raw), saved);
        counts.added++;
      }
      const cachedIndex = byId.get(String(saved.id));
      if (cachedIndex === undefined) {
        byId.set(String(saved.id), data.klanten.length);
        data.klanten.push(saved);
      } else {
        data.klanten[cachedIndex] = { ...data.klanten[cachedIndex], ...saved };
      }
      contactByName.set(clean(saved.name || raw.name), saved);
    }
  }

  const ensureContact = (name) => {
    const key = String(name || "").trim().toLowerCase();
    if (!key) return "";
    const found = contactByName.get(key);
    if (found) return found.id || "";
    const c = { id:"romp-auto-c-" + Date.now() + Math.random().toString(36).slice(2,7), name:String(name).trim(), type:"klant", entityType:"bedrijf", bron:"rompslomp" };
    data.klanten.push(c);
    contactByName.set(key, c);
    return c.id;
  };

  const invoiceNumbers = new Set(data.facturen.map((x) => String(x.nr || "").trim().toLowerCase()));
  for (const f of imported.invoices || []) {
    const key = String(f.nr || "").trim().toLowerCase();
    if (key && invoiceNumbers.has(key)) continue;
    const klantId = ensureContact(f.klantNaam);
    data.facturen.push({ ...f, klant:klantId });
    if (key) invoiceNumbers.add(key);
  }

  const expenseKeys = new Set((data.inkoop || []).map((x) =>
    [x.dag || x.datum || "", x.leverancier || "", Number(x.bedragInclBtw || x.bedrag || 0).toFixed(2)].join("|").toLowerCase()
  ));
  for (const x of imported.expenses || []) {
    const key = [x.dag || "", x.leverancier || "", Number(x.bedragInclBtw || x.bedrag || 0).toFixed(2)].join("|").toLowerCase();
    if (expenseKeys.has(key)) continue;
    data.inkoop.push(x);
    expenseKeys.add(key);
  }

  const articleNames = new Set((data.artikelen || []).map((x) => String(x.naam || "").trim().toLowerCase()));
  for (const a of imported.products || []) {
    const key = String(a.naam || "").trim().toLowerCase();
    if (!key || articleNames.has(key)) continue;
    data.artikelen.push(a);
    articleNames.add(key);
  }

  const personId = data.ploeg?.[0]?.id || "p1";
  const jobByName = new Map((data.klussen || []).map((k) => [String(k.title || "").trim().toLowerCase(), k]));
  const hourKeys = new Set((data.uren || []).map((u) =>
    [u.day || "", u.uren || 0, u.note || "", u.klus || ""].join("|").toLowerCase()
  ));

  for (const u of imported.hours || []) {
    let klusId = "";
    const title = String(u.klusNaam || u.klantNaam || "Rompslomp uren").trim();
    const keyTitle = title.toLowerCase();
    let job = jobByName.get(keyTitle);
    if (!job) {
      const klantId = ensureContact(u.klantNaam);
      job = {
        id:"romp-k-" + Date.now() + Math.random().toString(36).slice(2,7),
        title,
        klant:klantId,
        status:"historisch",
        start:u.day || "",
        einde:u.day || "",
        begroot:0,
        kost:0,
        people:[personId],
        token:"rompslomp-" + Math.random().toString(36).slice(2,9),
        bron:"rompslomp",
      };
      data.klussen.push(job);
      jobByName.set(keyTitle, job);
    }
    klusId = job.id;
    const hKey = [u.day || "", u.uren || 0, u.note || "", klusId].join("|").toLowerCase();
    if (hourKeys.has(hKey)) continue;
    data.uren.push({ ...u, person:personId, klus:klusId });
    hourKeys.add(hKey);
  }
  return counts;
}

export function bindRompslomp(root, { data, persist, toast }) {
  const input = root.querySelector("[data-rompslomp-files]");
  if (!input) return;
  const list = root.querySelector("[data-rompslomp-file-list]");
  const analyse = root.querySelector("[data-rompslomp-analyse]");
  const status = root.querySelector("[data-rompslomp-status]");
  const host = root.querySelector("[data-rompslomp-analysis-host]");

  const setBusy = (busy) => {
    state.busy = busy;
    input.disabled = busy;
    if (analyse) analyse.disabled = busy || !state.files.length;
    root.querySelectorAll("[data-rompslomp-remove], [data-rompslomp-reset]").forEach((button) => {
      button.disabled = busy;
    });
  };

  const rerenderFiles = () => {
    if (list) list.innerHTML = fileRows();
    if (analyse) analyse.disabled = !state.files.length || state.busy;
    bindRemove();
  };

  const bindAnalysis = () => {
    const confirmBox = root.querySelector("[data-rompslomp-confirm]");
    const importBtn = root.querySelector("[data-rompslomp-import]");
    confirmBox?.addEventListener("change", () => {
      if (importBtn) importBtn.disabled = !confirmBox.checked || state.busy;
    });

    root.querySelector("[data-rompslomp-reset]")?.addEventListener("click", () => {
      state.files = [];
      state.analysis = null;
      state.batch = "";
      state.busy = false;
      if (host) host.innerHTML = "";
      rerenderFiles();
      if (status) status.textContent = "";
    });

    importBtn?.addEventListener("click", async () => {
      if (!state.analysis || !confirmBox?.checked || state.busy) return;
      setBusy(true);
      importBtn.disabled = true;
      const result = root.querySelector("[data-rompslomp-result]");
      if (result) {
        result.hidden = false;
        result.textContent = "Importeren…";
      }
      try {
        const out = await api("/api/import/rompslomp/import", {
          batch: state.batch,
          archiveOriginals: true,
          overwriteExisting: false,
        });
        const counts = await mergeImportedData(data, out.data || {});
        await persist();
        state.files = [];
        state.analysis = null;
        state.batch = "";
        if (result) {
          const c = out.summary || {};
          result.textContent = "Import voltooid: " +
            [c.contacts ? counts.added + " contacten toegevoegd, " + counts.existing + " al aanwezig" : "", c.auditfiles ? c.auditfiles + " auditfile(s) beschikbaar in het historische journaal" : "", c.invoices ? c.invoices + " facturen" : "", c.expenses ? c.expenses + " uitgaven" : "", c.hours ? c.hours + " urenregels" : "", c.products ? c.products + " artikelen" : ""].filter(Boolean).join(", ") + ".";
          result.classList.remove("warn");
          result.classList.add("ok");
        }
        toast("Rompslomp-import voltooid");
        rerenderFiles();
      } catch (err) {
        if (result) {
          result.textContent = err.message || "Importeren is niet gelukt.";
          result.classList.add("warn");
        }
      } finally {
        setBusy(false);
        importBtn.disabled = !state.analysis || !confirmBox.checked;
      }
    });
  };

  const bindRemove = () => {
    root.querySelectorAll("[data-rompslomp-remove]").forEach((btn) => {
      btn.onclick = () => {
        state.files.splice(Number(btn.dataset.rompslompRemove), 1);
        state.analysis = null;
        state.batch = "";
        if (host) host.innerHTML = "";
        rerenderFiles();
      };
    });
  };

  input?.addEventListener("change", () => {
    const incoming = [...(input.files || [])];
    input.value = "";
    for (const file of incoming) {
      if (!state.files.some((x) => x.name === file.name && x.size === file.size)) state.files.push(file);
    }
    state.analysis = null;
    state.batch = "";
    if (host) host.innerHTML = "";
    rerenderFiles();
  });

  analyse?.addEventListener("click", async () => {
    if (!state.files.length || state.busy) return;
    setBusy(true);
    const batch = batchId();
    if (status) status.textContent = "Bestanden veilig naar de VPS sturen…";
    try {
      for (let i = 0; i < state.files.length; i++) {
        if (status) status.textContent = `Upload ${i + 1} van ${state.files.length}: ${state.files[i].name}`;
        await uploadFile(state.files[i], batch);
      }
      if (status) status.textContent = "Bestanden analyseren…";
      state.analysis = await api("/api/import/rompslomp/analyse", { batch });
      if (host) host.innerHTML = analysisHtml();
      bindAnalysis();
      if (status) status.textContent = "Analyse klaar. Controleer de aantallen hieronder.";
    } catch (err) {
      if (status) status.textContent = err.message || "De Rompslomp-importservice op de VPS is nog niet bereikbaar.";
      toast("Importservice niet bereikbaar");
    } finally {
      setBusy(false);
      const confirmBox = root.querySelector("[data-rompslomp-confirm]");
      const importBtn = root.querySelector("[data-rompslomp-import]");
      if (importBtn) importBtn.disabled = !confirmBox?.checked;
    }
  });

  bindRemove();
  bindAnalysis();

  api("/api/import/rompslomp/status", null, "GET").catch(() => null);
}

export function viewAuditfiles() {
  return `
    <div class="row"><div>
      <h1>Rompslomp-journaal</h1>
      <p class="muted">Historische boekingen en beginbalansen uit auditfiles. De cijfers van Vakento worden afzonderlijk berekend.</p>
    </div><a class="btn" href="#/rompslomp">Auditfile importeren</a></div>
    <div data-auditfiles aria-live="polite">Auditfiles laden…</div>
  `;
}

function auditfileTable(lines, accounts) {
  if (!lines.length) return "<p>Geen boekingsregels.</p>";
  return `<div style="overflow:auto"><table class="table">
    <thead><tr><th>Rekening</th><th>Document</th><th>Omschrijving</th><th>Debet</th><th>Credit</th></tr></thead>
    <tbody>${lines.map((line) => `<tr>
      <td>${esc([line.account, accounts.get(line.account)].filter(Boolean).join(" · "))}</td>
      <td>${esc(line.document)}</td><td>${esc(line.description)}</td>
      <td class="money">${line.direction === "D" ? esc(line.amount) : ""}</td>
      <td class="money">${line.direction === "C" ? esc(line.amount) : ""}</td>
    </tr>`).join("")}</tbody>
  </table></div>`;
}

function auditfileView(file) {
  const accounts = new Map(file.accounts.map(({code, name}) => [code, name]));
  return `
    <p><a href="#/auditfiles">Alle auditfiles</a></p>
    <section class="card">
      <h2>${esc(file.company)} · ${esc(file.year)}</h2>
      <p>${esc(file.start)} t/m ${esc(file.end)} · ${esc(file.currency)}</p>
      <details><summary>Beginbalans · ${file.opening.length} regels</summary>
        ${auditfileTable(file.opening, accounts)}
      </details>
    </section>
    ${file.journals.map((journal) => `<section class="card">
      <h2>${esc(journal.name || journal.code)}</h2>
      ${journal.transactions.map((transaction) => `<details>
        <summary>${esc(transaction.date)} · ${esc(transaction.number)} · ${esc(transaction.description)} (${transaction.lines.length})</summary>
        ${auditfileTable(transaction.lines, accounts)}
      </details>`).join("")}
    </section>`).join("")}
  `;
}

export async function bindAuditfiles(root) {
  const target = root.querySelector("[data-auditfiles]");
  if (!target) return;
  const id = new URLSearchParams(location.hash.split("?")[1]).get("id");
  try {
    const route = "/api/import/rompslomp/auditfiles";
    if (id) {
      const { auditfile } = await api(route + "?" + new URLSearchParams({ id }), null, "GET");
      target.innerHTML = auditfileView(auditfile);
      return;
    }
    const { auditfiles } = await api(route, null, "GET");
    target.innerHTML = auditfiles.length ? auditfiles.map((file) => `
      <article class="card">
        <h2><a href="#/auditfiles?id=${encodeURIComponent(file.id)}">${esc(file.company)} · ${esc(file.year)}</a></h2>
        <p>${esc(file.start)} t/m ${esc(file.end)} · ${file.transactions} boekingen · ${file.transactionLines} boekingsregels</p>
      </article>
    `).join("") : "<p>Er zijn nog geen auditfiles geïmporteerd.</p>";
  } catch (error) {
    target.textContent = error.message || "De auditfiles konden niet worden geladen.";
  }
}
