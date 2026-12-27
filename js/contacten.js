import { api } from "./api.js?v=repair20261227";
import { load, save, adoptSaved } from "./store.js?v=repair20261227";

const esc = (s) => String(s ?? "")
  .replace(/&/g, "&amp;")
  .replace(/</g, "&lt;")
  .replace(/>/g, "&gt;")
  .replace(/"/g, "&quot;");

function num(c) {
  return String(c.klantnr || c.customerNumber || c.customer_number || "—");
}

export function nextContactNumber(contacts) {
  const claimed = new Set(contacts.map(c => String(c.klantnr || c.customerNumber || c.customer_number || "").trim()));
  let candidate = 1001;
  for (const number of claimed) {
    if (/^\d+$/.test(number) && Number.isSafeInteger(Number(number)) && Number(number) < Number.MAX_SAFE_INTEGER) {
      candidate = Math.max(candidate, Number(number) + 1);
    }
  }
  while (claimed.has(String(candidate))) candidate++;
  return String(candidate);
}

function normalize(c = {}) {
  return {
    id: String(c.id || ""),
    entityType: c.entityType || c.entity_type || "bedrijf",
    type: c.type || c.contactType || c.contact_type || "klant",
    name: c.name || c.companyName || c.company_name || "",
    contact: c.contact || c.contactPerson || c.contact_person || "",
    email: c.email || "",
    factuurEmail: c.factuurEmail || c.invoiceEmail || c.invoice_email || "",
    tel: c.tel || c.phone || "",
    adres: c.adres || c.address || "",
    postcode: c.postcode || c.postalCode || c.postal_code || "",
    plaats: c.plaats || c.city || "",
    land: c.land || c.country || "Nederland",
    kvk: c.kvk || c.kvkNumber || c.kvk_number || "",
    btw: c.btw || c.vatNumber || c.vat_number || "",
    oin: c.oin || "",
    klantnr: c.klantnr || c.customerNumber || c.customer_number || "",
    betaaltermijn: Number(c.betaaltermijn ?? c.paymentTermDays ?? c.payment_term_days ?? 30),
    notitie: c.notitie || c.notes || "",
  };
}

// IDs zijn de enige veilige koppeling; nooit op naam of e-mail raden.
export function mergeContacts(local, remote) {
  const byId = new Map(remote.map(c => [String(c.id), c]));
  if (byId.size !== remote.length || byId.has("")) throw new Error("Ongeldige of dubbele contact-ID's in de database.");
  let localOnly = 0;
  const merged = local.map(c => {
    const id = String(c.id);
    const match = byId.get(id);
    if (!match) { localOnly++; return c; }
    byId.delete(id);
    // Behoud onbekende lokale velden en bestaande referenties.
    return { ...c, ...match, id: c.id };
  });
  return { contacts: [...merged, ...byId.values()], localOnly };
}

// Volg CSV-aanhalingstekens, ook bij scheidingstekens en nieuwe regels in notities.
export function parseContactCsv(text) {
  text = String(text).replace(/^\uFEFF/, "");
  const header = text.split(/\r?\n/, 1)[0];
  const delimiter = header.includes(";") ? ";" : ",";
  const rows = [];
  let row = [], cell = "", quoted = false;
  const finish = () => {
    row.push(cell);
    if (row.some(v => v.trim())) rows.push(row);
    row = []; cell = "";
  };
  for (let i=0; i<text.length; i++) {
    const ch = text[i];
    if (ch === '"') {
      if (quoted && text[i+1] === '"') { cell += '"'; i++; }
      else quoted = !quoted;
    } else if (ch === delimiter && !quoted) {
      row.push(cell); cell = "";
    } else if ((ch === "\r" || ch === "\n") && !quoted) {
      if (ch === "\r" && text[i+1] === "\n") i++;
      finish();
    } else cell += ch;
  }
  if (quoted) throw new Error("CSV bevat een niet-afgesloten aanhalingsteken.");
  if (cell || row.length) finish();
  return rows;
}

// Voorspel de import zonder iets op te slaan. Klantnummers zijn verplicht:
// namen en e-mailadressen zijn niet betrouwbaar genoeg om klanten te koppelen.
export function planContactImport(rows, existing) {
  if (!Array.isArray(rows) || rows.length < 2) throw new Error("Geen contacten gevonden.");
  const headers = rows[0].map(v => String(v).trim().toLowerCase());
  if (new Set(headers).size !== headers.length) throw new Error("CSV bevat dubbele kolomnamen.");
  if (!headers.includes("klantnummer")) throw new Error("CSV moet een kolom Klantnummer bevatten.");
  const key = value => String(value ?? "").trim().toLowerCase();
  const numberOf = c => key(c.klantnr || c.customerNumber || c.customer_number);
  const known = new Map();
  for (const contact of existing) {
    const number = numberOf(contact);
    if (!number) continue;
    if (!known.has(number)) known.set(number, []);
    known.get(number).push(contact);
  }
  const seen = new Set(), additions = [], skipped = [], conflicts = [];
  for (const vals of rows.slice(1)) {
    if (vals.length !== headers.length) throw new Error("CSV bevat een rij met een afwijkend aantal kolommen.");
    const get = (...names) => {
      for (const n of names) {
        const i = headers.indexOf(n);
        if (i >= 0) return String(vals[i] ?? "").trim();
      }
      return "";
    };
    const name = get("naam","bedrijfsnaam","contact");
    const klantnr = get("klantnummer");
    const number = key(klantnr);
    if (!name || !number) throw new Error("Iedere contactregel moet een naam en klantnummer bevatten.");
    if (seen.has(number)) throw new Error("Dubbel klantnummer in CSV. Er is niets geïmporteerd.");
    seen.add(number);
    const matches = known.get(number);
    if (matches) {
      // Bestaande gegevens altijd behouden. Afwijkende namen apart signaleren.
      const ids = new Set(matches.map(c => String(c.id || "")));
      const sameName = matches.every(c => key(c.name || c.companyName || c.company_name) === key(name));
      (ids.size === 1 && sameName ? skipped : conflicts).push(klantnr);
      continue;
    }
    const term = get("betaaltermijn");
    const betaaltermijn = term === "" ? 30 : Number(term);
    if (!Number.isInteger(betaaltermijn) || betaaltermijn < 0) throw new Error("Ongeldige betaaltermijn in CSV.");
    additions.push({
      entityType:"bedrijf",
      type:(get("type") || "klant").toLowerCase().includes("lever") ? "leverancier" : "klant",
      name, contact:get("contactpersoon"), email:get("e-mail","email"), tel:get("telefoon","telefoonnummer"),
      adres:get("adres"), postcode:get("postcode"), plaats:get("plaats"), land:get("land") || "Nederland",
      kvk:get("kvk","kvk-nummer"), btw:get("btw","btw-nummer"), oin:get("oin"), klantnr,
      factuurEmail:get("factuur e-mail"), betaaltermijn, notitie:get("notitie")
    });
  }
  return { additions, skipped, conflicts };
}

function payloadFrom(form) {
  const f = new FormData(form);
  return {
    entityType: String(f.get("entityType") || "bedrijf"),
    type: String(f.get("type") || "klant"),
    name: String(f.get("name") || "").trim(),
    contact: String(f.get("contact") || "").trim(),
    email: String(f.get("email") || "").trim(),
    factuurEmail: String(f.get("factuurEmail") || "").trim(),
    tel: String(f.get("tel") || "").trim(),
    adres: String(f.get("adres") || "").trim(),
    postcode: String(f.get("postcode") || "").trim(),
    plaats: String(f.get("plaats") || "").trim(),
    land: String(f.get("land") || "Nederland").trim(),
    kvk: String(f.get("kvk") || "").trim(),
    btw: String(f.get("btw") || "").trim(),
    oin: String(f.get("oin") || "").trim(),
    klantnr: String(f.get("klantnr") || "").trim(),
    betaaltermijn: Number(f.get("betaaltermijn") || 30),
    notitie: String(f.get("notitie") || "").trim(),
  };
}

function rowsHtml(contacts = []) {
  if (!contacts.length) {
    return '<tr class="contact-empty"><td colspan="5"><strong>Nog geen contacten</strong><span class="muted">Voeg je eerste klant of leverancier toe.</span></td></tr>';
  }
  return contacts.map((ct, index) => {
    const c = normalize(ct);
    const search = [c.name,c.contact,c.email,c.factuurEmail,c.plaats,c.tel,c.klantnr,c.kvk,c.btw,c.type]
      .filter(Boolean).join(" ").toLowerCase();
    const meta = [c.contact, "nr. " + num(c)].filter(Boolean).join(" · ");
    const reach = [
      c.email ? `<a href="mailto:${esc(c.email)}">${esc(c.email)}</a>` : "",
      c.tel ? `<a href="tel:${esc(c.tel)}">${esc(c.tel)}</a>` : ""
    ].filter(Boolean).join("");
    return `<tr data-contact-row data-id="${esc(c.id)}" data-type="${esc(c.type)}" data-search="${esc(search)}">
      <td class="contact-main">
        <strong>${esc(c.name || "Naamloos contact")}</strong>
        <small>${esc(meta)}</small>
      </td>
      <td class="contact-type-cell"><span class="contact-pill ${c.type === "leverancier" ? "contact-pill-supplier" : "contact-pill-customer"}">${c.type === "leverancier" ? "Leverancier" : "Klant"}</span></td>
      <td class="contact-place-cell">${esc(c.plaats || "—")}</td>
      <td class="contact-reach">${reach || '<span class="muted">Geen contactgegevens</span>'}</td>
      <td class="contact-action"><button class="contact-open" type="button" data-contact-edit="${esc(c.id)}" aria-label="Open ${esc(c.name || "contact")}">Open</button></td>
    </tr>`;
  }).join("");
}

export function viewContacten(data) {
  const contacten = data.klanten || [];
  return `
    <div class="contacts-page-head">
      <div>
        <p class="kicker">Relaties</p>
        <div class="contacts-title-row">
          <h1>Contacten</h1>
          <span class="contacts-count" data-contacts-count>${contacten.length}</span>
        </div>
        <p class="muted">Klanten en leveranciers overzichtelijk bij elkaar.</p>
      </div>

      <div class="contacts-head-actions">
        <details class="contact-tools-menu">
          <summary class="btn btn-ghost">Import / export</summary>
          <div class="contact-tools-popover">
            <label>Importeer CSV<input type="file" accept=".csv,text/csv" data-contact-import hidden></label>
            <button type="button" data-contact-export>Exporteer CSV</button>
          </div>
        </details>
        <button class="btn" type="button" data-contact-new>+ Nieuw contact</button>
      </div>
    </div>

    <div class="contacts-db-state" data-contacts-db-state data-no-translate aria-live="polite">
      <span class="contacts-status-dot" aria-hidden="true"></span>
      <span class="muted" data-contacts-db-text>Database controleren…</span>
    </div>

    <section class="contacts-controlbar">
      <label class="contacts-search">
        <span aria-hidden="true">⌕</span>
        <input type="search" data-contact-search aria-label="Contacten zoeken" placeholder="Zoek op naam, plaats, e-mail of telefoon">
      </label>
      <div class="contacts-summary" role="group" aria-label="Contacttype">
        <button type="button" class="contact-filter active" data-contact-type="">Alle</button>
        <button type="button" class="contact-filter" data-contact-type="klant">Klanten</button>
        <button type="button" class="contact-filter" data-contact-type="leverancier">Leveranciers</button>
      </div>
    </section>

    <div class="contacts-table-wrap">
      <table class="table contacts-table">
        <thead><tr><th>Contact</th><th>Type</th><th>Plaats</th><th>Bereikbaar</th><th></th></tr></thead>
        <tbody data-contact-list>${rowsHtml(contacten)}</tbody>
      </table>
    </div>

    <dialog class="contact-dialog" data-contact-dialog>
      <form class="contact-form" data-contact-form>
        <input type="hidden" name="id">
        <div class="contact-dialog-head">
          <div><p class="kicker">Contact</p><h2 data-contact-title>Nieuw contact</h2></div>
          <button class="contact-dialog-x" type="button" data-contact-close aria-label="Sluiten">×</button>
        </div>

        <div class="contact-choice-grid">
          <fieldset>
            <legend>Soort</legend>
            <label><input type="radio" name="entityType" value="bedrijf" checked><span>Bedrijf</span></label>
            <label><input type="radio" name="entityType" value="particulier"><span>Particulier</span></label>
          </fieldset>
          <fieldset>
            <legend>Relatie</legend>
            <label><input type="radio" name="type" value="klant" checked><span>Klant</span></label>
            <label><input type="radio" name="type" value="leverancier"><span>Leverancier</span></label>
          </fieldset>
        </div>

        <div class="contact-section">
          <h3>Basisgegevens</h3>
          <div class="contact-grid">
            <label class="wide">Naam / bedrijfsnaam *<input name="name" required maxlength="160"></label>
            <label>Contactpersoon<input name="contact" maxlength="160"></label>
            <label>Telefoonnummer<input name="tel" maxlength="50"></label>
            <label>E-mailadres<input name="email" type="email" maxlength="190"></label>
            <label class="wide">Adres<input name="adres" maxlength="190"></label>
            <label>Postcode<input name="postcode" maxlength="20"></label>
            <label>Plaats<input name="plaats" maxlength="120"></label>
          </div>
        </div>

        <details class="contact-extra">
          <summary>Extra administratiegegevens</summary>
          <div class="contact-grid">
            <label>Land<input name="land" maxlength="100" value="Nederland"></label>
            <label>Klantnummer<input name="klantnr" maxlength="40"></label>
            <label>KvK-nummer<input name="kvk" maxlength="32"></label>
            <label>Btw-nummer<input name="btw" maxlength="40"></label>
            <label>OIN<input name="oin" maxlength="50"></label>
            <label>Factuur e-mail<input name="factuurEmail" type="email" maxlength="190"></label>
            <label>Betaaltermijn
              <input name="betaaltermijn" type="number" min="0" step="1" value="30" required>
            </label>
            <label class="wide">Notitie<textarea name="notitie" rows="3" maxlength="2000"></textarea></label>
          </div>
        </details>

        <div class="contact-form-actions">
          <button class="contact-delete" type="button" data-contact-delete hidden>Verwijderen</button>
          <span class="contact-form-spacer"></span>
          <button class="btn btn-ghost" type="button" data-contact-close>Annuleren</button>
          <button class="btn" type="submit">Opslaan</button>
        </div>
      </form>
    </dialog>
  `;
}

export function bindContacten(root, { data, toast }) {
  const list = root.querySelector("[data-contact-list]");
  if (!list) return;

  const state = root.querySelector("[data-contacts-db-state]");
  const dialog = root.querySelector("[data-contact-dialog]");
  const form = root.querySelector("[data-contact-form]");

  const setState = (text, ok = true) => {
    if (!state) return;
    const label = state.querySelector("[data-contacts-db-text]");
    if (label) label.textContent = text;
    state.title = text;
    state.classList.toggle("warn", !ok);
    state.classList.toggle("ok", ok);
  };

  const renderRows = () => {
    list.innerHTML = rowsHtml(data.klanten || []);
    const count = root.querySelector("[data-contacts-count]");
    if (count) count.textContent = String((data.klanten || []).length);
    bindEditButtons();
    applyFilter();
  };

  const ownerId = sessionStorage.getItem("vakento.uid");
  let remoteIds = null;
  let busy = false;

  // Lees vlak voor een wijziging de meest recente administratie. Een antwoord
  // van een oude pagina mag nooit offertes, uren of facturen terugdraaien.
  const updateContacts = (change) => {
    if (!ownerId || sessionStorage.getItem("vakento.uid") !== ownerId) {
      throw new Error("De sessie is gewijzigd; lokale administratie niet aangepast.");
    }
    const latest = load();
    latest.klanten = change(latest.klanten);
    save(latest);
    adoptSaved(data, latest);
    if (list.isConnected) renderRows();
  };

  const readRemoteContact = (value) => {
    if (!value || typeof value !== "object" || Array.isArray(value)) {
      throw new Error("Ongeldig contactantwoord van de database.");
    }
    const contact = normalize(value);
    // Een lijst- of schrijfantwoord kan slechts enkele velden bevatten.
    // Vul ontbrekende velden niet met defaults: dat zou bestaande data wissen.
    const fields = {
      entityType:["entityType","entity_type"], type:["type","contactType","contact_type"],
      contact:["contact","contactPerson","contact_person"], email:["email"],
      factuurEmail:["factuurEmail","invoiceEmail","invoice_email"], tel:["tel","phone"],
      adres:["adres","address"], postcode:["postcode","postalCode","postal_code"],
      plaats:["plaats","city"], land:["land","country"], kvk:["kvk","kvkNumber","kvk_number"],
      btw:["btw","vatNumber","vat_number"], oin:["oin"],
      klantnr:["klantnr","customerNumber","customer_number"],
      betaaltermijn:["betaaltermijn","paymentTermDays","payment_term_days"], notitie:["notitie","notes"]
    };
    for (const [field, aliases] of Object.entries(fields)) {
      if (!aliases.some(alias => Object.hasOwn(value, alias) && value[alias] != null)) {
        delete contact[field];
      }
    }
    if (!contact.id || !contact.name) throw new Error("Ongeldig contactantwoord van de database.");
    return contact;
  };

  const assertOwner = async () => {
    if (!ownerId || sessionStorage.getItem("vakento.uid") !== ownerId) {
      throw new Error("Sessie gewijzigd. Contactactie gestopt.");
    }
    const user = await api("/api/me?t=" + Date.now(), null, "GET");
    if (String(user?.id ?? "") !== ownerId || user?.paid !== true ||
        sessionStorage.getItem("vakento.uid") !== ownerId) {
      throw new Error("Account kon niet worden gecontroleerd. Contactactie gestopt.");
    }
  };

  const syncFromDatabase = async () => {
    try {
      await assertOwner();
      const out = await api("/api/contacts", null, "GET");
      const rows = out?.contacts ?? out?.contacten;
      if (!Array.isArray(rows)) throw new Error("Ongeldige contactenlijst van de database.");
      const remote = rows.map(readRemoteContact);
      if (new Set(remote.map(c => c.id)).size !== remote.length) throw new Error("Dubbele contact-ID's in de database.");
      await assertOwner();
      if (!list.isConnected || busy) return;
      remoteIds = new Set(remote.map(c => c.id));
      let localOnly = 0;
      updateContacts(current => {
        const merged = mergeContacts(current, remote);
        localOnly = merged.localOnly;
        return merged.contacts;
      });
      setState(localOnly
        ? `Database verbonden · ${localOnly} lokale contacten bewaard (niet gesynchroniseerd)`
        : "Database verbonden", !localOnly);
    } catch (err) {
      setState("Database niet bereikbaar of onvolledig · lokale contacten bewaard", false);
    }
  };

  const openContact = (ct = null) => {
    if (!dialog || !form) return;
    const c = ct ? normalize(ct) : null;
    form.reset();
    form.elements.id.value = c?.id || "";
    form.elements.name.value = c?.name || "";
    form.elements.contact.value = c?.contact || "";
    form.elements.email.value = c?.email || "";
    form.elements.adres.value = c?.adres || "";
    form.elements.postcode.value = c?.postcode || "";
    form.elements.plaats.value = c?.plaats || "";
    form.elements.land.value = c?.land || "Nederland";
    form.elements.kvk.value = c?.kvk || "";
    form.elements.btw.value = c?.btw || "";
    form.elements.tel.value = c?.tel || "";
    form.elements.oin.value = c?.oin || "";
    form.elements.klantnr.value = c?.klantnr || (c ? "" : nextContactNumber(data.klanten || []));
    form.elements.factuurEmail.value = c?.factuurEmail || "";
    form.elements.betaaltermijn.value = String(c?.betaaltermijn ?? 30);
    form.elements.notitie.value = c?.notitie || "";
    const entity = form.querySelector(`[name="entityType"][value="${c?.entityType || "bedrijf"}"]`);
    if (entity) entity.checked = true;
    const type = form.querySelector(`[name="type"][value="${c?.type || "klant"}"]`);
    if (type) type.checked = true;
    root.querySelector("[data-contact-title]").textContent = c ? "Contact bewerken" : "Nieuw contact";
    root.querySelector("[data-contact-delete]").hidden = !c;
    dialog.showModal();
  };

  const bindEditButtons = () => {
    root.querySelectorAll("[data-contact-edit]").forEach((btn) => {
      btn.onclick = () => {
        const ct = (data.klanten || []).find((x) => String(x.id) === String(btn.dataset.contactEdit));
        if (ct) openContact(ct);
      };
    });
  };

  root.querySelector("[data-contact-new]")?.addEventListener("click", () => openContact());
  root.querySelectorAll("[data-contact-close]").forEach((btn) => btn.addEventListener("click", () => dialog?.close()));

  form?.addEventListener("submit", async (e) => {
    e.preventDefault();
    const payload = payloadFrom(form);
    if (!payload.name) return;
    if (!Number.isInteger(payload.betaaltermijn) || payload.betaaltermijn < 0) return toast("Vul een geldige betaaltermijn in dagen in.");
    const id = String(form.elements.id.value || "");
    if (busy) return;
    if (!ownerId || sessionStorage.getItem("vakento.uid") !== ownerId) return toast("Sessie gewijzigd. Vernieuw de pagina.");
    busy = true;
    const submit = form.querySelector('button[type="submit"]');
    if (submit) submit.disabled = true;
    try {
      await assertOwner();
      if (payload.klantnr && load().klanten.some(c =>
        String(c.id) !== id &&
        String(c.klantnr || c.customerNumber || c.customer_number || "").trim().toLowerCase() === payload.klantnr.trim().toLowerCase()
      )) throw new Error("Dit klantnummer is al in gebruik. Kies een uniek klantnummer.");
      const localOnly = !!(id && remoteIds && !remoteIds.has(id));
      let saved;
      if (localOnly) {
        saved = { ...payload, id };
      } else {
        const out = id
          ? await api("/api/contacts/" + encodeURIComponent(id), payload, "PUT")
          : await api("/api/contacts", payload, "POST");
        saved = readRemoteContact(out?.contact || out);
        if (id && saved.id !== id) throw new Error("De database gaf een afwijkend contact-ID terug.");
        remoteIds?.add(saved.id);
      }
      await assertOwner();
      updateContacts(current => id
        ? current.map(c => String(c.id) === id ? { ...c, ...saved } : c)
        : [saved, ...current.filter(c => String(c.id) !== saved.id)]);
      dialog.close();
      toast(localOnly ? "Contact lokaal bijgewerkt (niet gesynchroniseerd)" : id ? "Contact bijgewerkt" : "Contact toegevoegd");
      setState(localOnly ? "Contact lokaal opgeslagen · niet gesynchroniseerd" : "Contact opgeslagen", !localOnly);
    } catch (err) {
      setState(err.message || "Opslaan in database mislukt.", false);
      toast("Contact kon niet worden opgeslagen. Controleer de melding.");
    } finally {
      busy = false;
      if (submit) submit.disabled = false;
    }
  });

  root.querySelector("[data-contact-delete]")?.addEventListener("click", async () => {
    const id = String(form?.elements.id.value || "");
    if (!id) return;
    if (busy) return;
    if (!ownerId || sessionStorage.getItem("vakento.uid") !== ownerId) return toast("Sessie gewijzigd. Vernieuw de pagina.");
    let latest;
    try { latest = load(); } catch (_) { return toast("Administratie niet leesbaar. Er is niets verwijderd."); }
    const linked = latest.klussen.some((k) => String(k.klant) === id) ||
      latest.offertes.some((o) => String(o.klant) === id) ||
      latest.facturen.some((f) => String(f.klant) === id);
    if (linked) return toast("Contact is gekoppeld aan een opdracht, offerte of factuur.");
    const ct = data.klanten.find((x) => String(x.id) === id);
    if (!confirm("Contact verwijderen: " + (ct?.name || "") + "?")) return;
    busy = true;
    try {
      await assertOwner();
      if (!remoteIds || remoteIds.has(id)) {
        await api("/api/contacts/" + encodeURIComponent(id), {}, "DELETE");
        remoteIds?.delete(id);
      }
      await assertOwner();
      updateContacts(current => current.filter(x => String(x.id) !== id));
      dialog.close();
      toast("Contact verwijderd");
    } catch (err) {
      toast(err.message || "Verwijderen mislukt");
    } finally {
      busy = false;
    }
  });

  const applyFilter = () => {
    const q = String(root.querySelector("[data-contact-search]")?.value || "").trim().toLowerCase();
    const type = root.querySelector(".contact-filter.active")?.dataset.contactType || "";
    root.querySelectorAll("[data-contact-row]").forEach((row) => {
      row.hidden = !((!type || row.dataset.type === type) && (!q || (row.dataset.search || "").includes(q)));
    });
  };

  root.querySelector("[data-contact-search]")?.addEventListener("input", applyFilter);
  root.querySelectorAll("[data-contact-type]").forEach((btn) => btn.addEventListener("click", () => {
    root.querySelectorAll("[data-contact-type]").forEach((b) => b.classList.remove("active"));
    btn.classList.add("active");
    applyFilter();
  }));

  root.querySelector("[data-contact-export]")?.addEventListener("click", () => {
    const headers = ["Klantnummer","Type","Naam","Contactpersoon","E-mail","Telefoon","Adres","Postcode","Plaats","Land","KvK","BTW","OIN","Factuur e-mail","Betaaltermijn","Notitie"];
    const rows = (data.klanten || []).map((raw,index) => {
      const c = normalize(raw);
      return [c.klantnr,c.type,c.name,c.contact,c.email,c.tel,c.adres,c.postcode,c.plaats,c.land,c.kvk,c.btw,c.oin,c.factuurEmail,c.betaaltermijn,c.notitie];
    });
    const cell = (v) => '"' + String(v ?? "").replace(/"/g, '""') + '"';
    const csv = "\uFEFF" + [headers,...rows].map((r) => r.map(cell).join(";")).join("\r\n");
    const url = URL.createObjectURL(new Blob([csv], {type:"text/csv;charset=utf-8"}));
    const a = document.createElement("a");
    a.href = url; a.download = "vakento-contacten.csv"; a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  });

  root.querySelector("[data-contact-import]")?.addEventListener("change", async (e) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    if (busy) return toast("Wacht totdat de huidige contactactie klaar is.");
    busy = true;
    const imported = [];
    let plan;
    let interrupted = false;
    try {
      const rows = parseContactCsv(await file.text());
      await assertOwner();
      // Gebruik een actuele en geldige serverlijst, niet een eerder geladen tabel.
      const response = await api("/api/contacts", null, "GET");
      const remoteRows = response?.contacts ?? response?.contacten;
      if (!Array.isArray(remoteRows)) throw new Error("Contacten op server niet controleerbaar. Niets geïmporteerd.");
      const remote = remoteRows.map(readRemoteContact);
      if (new Set(remote.map(c => c.id)).size !== remote.length) throw new Error("Dubbele contact-ID's op de server. Niets geïmporteerd.");
      const local = load().klanten;
      plan = planContactImport(rows, [...local, ...remote]);
      const summary = plan.additions.length + " nieuwe contacten, " + plan.skipped.length +
        " bestaande overgeslagen en " + plan.conflicts.length + " conflicterende klantnummers overgeslagen.";
      if (!plan.additions.length) return toast(summary + " Er is niets gewijzigd.");
      if (!confirm(summary + "\n\nAlleen nieuwe klantnummers toevoegen? Bestaande contacten worden niet gewijzigd.")) {
        return toast("Import geannuleerd. Er is niets gewijzigd.");
      }
      remoteIds = new Set(remote.map(c => c.id));
      for (const payload of plan.additions) {
        // Stop bij de eerste fout: een netwerkfout kan een reeds uitgevoerde POST betekenen.
        // Opnieuw importeren begint altijd met een nieuwe servercontrole.
        await assertOwner();
        const latest = load().klanten;
        if (latest.some(c => String(c.klantnr || c.customerNumber || c.customer_number || "").trim().toLowerCase() === payload.klantnr.toLowerCase())) {
          throw new Error("Contacten zijn tijdens de import gewijzigd. Controleer de import opnieuw.");
        }
        const out = await api("/api/contacts", payload, "POST");
        const saved = readRemoteContact(out?.contact || out);
        if (remoteIds.has(saved.id) || String(saved.klantnr).trim().toLowerCase() !== payload.klantnr.toLowerCase()) {
          throw new Error("Onverwacht contactantwoord. Controleer de server voordat je opnieuw importeert.");
        }
        imported.push(saved);
        remoteIds.add(saved.id);
        setState("Import: " + imported.length + " van " + plan.additions.length + " bevestigd");
      }
    } catch (err) {
      interrupted = true;
      setState(err.message || "Import gestopt.", false);
      toast((imported.length ? imported.length + " contacten bevestigd. " : "") + "Import gestopt. Controleer de server alvorens opnieuw te proberen. " + (err.message || ""));
    } finally {
      try {
        if (imported.length) await assertOwner();
        if (imported.length) updateContacts(current => {
          const ids = new Set(current.map(c => String(c.id)));
          return [...current, ...imported.filter(c => !ids.has(c.id))];
        });
        if (plan && !interrupted && imported.length) {
          toast(imported.length + " contacten geïmporteerd · " + (plan.skipped.length + plan.conflicts.length) + " overgeslagen");
          setState("Import voltooid", true);
        }
      } catch (err) {
        toast("Contacten op server bevestigd, maar lokaal bijwerken mislukt.");
        setState(err.message, false);
      } finally { busy = false; }
    }
  });

  bindEditButtons();
  syncFromDatabase();
}
