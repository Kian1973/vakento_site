/**
 * Vakento Rompslomp importer (VPS-side)
 *
 * Mount this handler inside the existing Vakento Node server:
 *   import { handleRompslompImport } from "./rompslomp-import.mjs";
 *   if (await handleRompslompImport(req, res, { user })) return;
 *
 * Optional VPS packages for .xls/.xlsx and .zip:
 *   npm i xlsx adm-zip
 */

import fs from "node:fs/promises";
import path from "node:path";
import crypto from "node:crypto";

const BASE = process.env.VAKENTO_IMPORT_DIR || "/var/lib/vakento/imports";
const MAX_FILE = Number(process.env.VAKENTO_IMPORT_MAX_FILE || 50 * 1024 * 1024);
const MAX_BATCH = Number(process.env.VAKENTO_IMPORT_MAX_BATCH || 250 * 1024 * 1024);
const ALLOWED_EXT = new Set([".csv", ".xls", ".xlsx", ".xml", ".zip", ".pdf"]);

function send(res, status, body) {
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
  });
  res.end(JSON.stringify(body));
}

function safeUserId(user) {
  const id = String(user?.id ?? user?.user_id ?? "");
  return /^[a-zA-Z0-9_-]{1,128}$/.test(id) ? id : "";
}

function safeBatch(value) {
  const v = String(value || "");
  if (!/^rompslomp-[0-9]+-[a-z0-9]{4,20}$/i.test(v)) return "";
  return v;
}

function safeName(value) {
  const base = path.basename(String(value || "bestand"));
  return base.replace(/[^a-zA-Z0-9._() -]/g, "_").slice(0, 180) || "bestand";
}

function batchDir(userId, batch) {
  return path.join(BASE, userId, batch);
}

async function readJson(req, limit = 2 * 1024 * 1024) {
  const chunks = [];
  let total = 0;
  for await (const chunk of req) {
    total += chunk.length;
    if (total > limit) throw new Error("Aanvraag is te groot.");
    chunks.push(chunk);
  }
  const raw = Buffer.concat(chunks).toString("utf8");
  return raw ? JSON.parse(raw) : {};
}

async function readRawFile(req, declaredSize) {
  if (!Number.isSafeInteger(declaredSize) || declaredSize < 0 || declaredSize > MAX_FILE) throw new Error("Ongeldige bestandsgrootte.");
  const chunks = [];
  let total = 0;
  for await (const chunk of req) {
    total += chunk.length;
    if (total > MAX_FILE) throw new Error("Bestand is groter dan de toegestane bestandsgrootte.");
    chunks.push(chunk);
  }
  if (declaredSize && total !== declaredSize) throw new Error("Bestandsgrootte komt niet overeen.");
  return Buffer.concat(chunks);
}

// Serialize mutations for a batch within this server process.
const batchLocks = new Map();
async function withBatchLock(dir, operation) {
  const prior = batchLocks.get(dir) || Promise.resolve();
  let release;
  const current = new Promise(resolve => { release = resolve; });
  batchLocks.set(dir, current);
  await prior;
  try { return await operation(); }
  finally { release(); if (batchLocks.get(dir) === current) batchLocks.delete(dir); }
}

async function listBatch(dir) {
  let names = [];
  try { names = await fs.readdir(dir); } catch { return []; }
  const out = [];
  for (const name of names.sort()) {
    if (name.startsWith(".")) continue;
    const full = path.join(dir, name);
    const stat = await fs.stat(full).catch(() => null);
    if (stat?.isFile()) out.push({ name, full, bytes: stat.size, ext: path.extname(name).toLowerCase() });
  }
  return out;
}

function parseCsvText(text) {
  const clean = String(text || "").replace(/^\uFEFF/, "");
  const header = clean.split(/\r?\n/, 1)[0];
  const delimiter = (header.match(/;/g) || []).length >= (header.match(/,/g) || []).length ? ";" : ",";
  const records = [];
  let row = [], cell = "", quote = false;
  function finish() {
    row.push(cell.trim());
    if (row.some(Boolean)) records.push(row);
    row = []; cell = "";
  }
  for (let i=0; i<clean.length; i++) {
    const ch = clean[i];
    if (ch === '"') {
      if (quote && clean[i+1] === '"') { cell += '"'; i++; }
      else quote = !quote;
    } else if (ch === delimiter && !quote) { row.push(cell.trim()); cell = ""; }
    else if ((ch === "\r" || ch === "\n") && !quote) {
      if (ch === "\r" && clean[i+1] === "\n") i++;
      finish();
    } else cell += ch;
  }
  if (quote) throw new Error("CSV bevat een onafgesloten aanhalingsteken.");
  if (row.length || cell) finish();
  if (!records.length) return [];
  const headers = records.shift().map(normalizeHeader);
  return records.map(vals => {
    if (vals.length !== headers.length) throw new Error("CSV bevat een afwijkend aantal kolommen.");
    return Object.fromEntries(headers.map((h,i) => [h, vals[i] ?? ""]));
  });
}

function normalizeHeader(s) {
  return String(s || "").trim().toLowerCase()
    .normalize("NFD").replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, "");
}

function value(row, ...keys) {
  for (const k of keys) {
    const nk = normalizeHeader(k);
    if (row[nk] != null && String(row[nk]).trim() !== "") return String(row[nk]).trim();
  }
  return "";
}

function money(v) {
  let s = String(v ?? "").trim().replace(/\s/g, "").replace(/[€]/g, "");
  if (s.includes(",") && s.includes(".")) {
    if (s.lastIndexOf(",") > s.lastIndexOf(".")) s = s.replace(/\./g, "").replace(",", ".");
    else s = s.replace(/,/g, "");
  } else if (s.includes(",")) s = s.replace(",", ".");
  const n = Number(s);
  return Number.isFinite(n) ? Math.round(n * 100) / 100 : 0;
}

function dateIso(v) {
  const s = String(v || "").trim();
  if (!s) return "";
  if (/^\d{4}-\d{2}-\d{2}/.test(s)) return s.slice(0, 10);
  const m = s.match(/^(\d{1,2})[-\/.](\d{1,2})[-\/.](\d{4})$/);
  if (m) return [m[3], m[2].padStart(2,"0"), m[1].padStart(2,"0")].join("-");
  return s;
}

function classify(headers, filename = "") {
  const h = new Set(headers);
  const f = filename.toLowerCase();
  const has = (...x) => x.some((k) => h.has(normalizeHeader(k)));
  if (/contact|klant|relatie/.test(f) || (has("naam","bedrijfsnaam") && has("email","e-mail","adres"))) return "contacts";
  if (/factu/.test(f) || has("factuurnummer","factuurnr","invoice_number")) return "invoices";
  if (/uitga|inkoop|kosten|bon/.test(f) || (has("leverancier") && has("bedrag","totaal"))) return "expenses";
  if (/uren|time/.test(f) || (has("uren","hours") && has("datum"))) return "hours";
  if (/product|artikel|voorraad/.test(f) || has("artikel","product","eenheid","prijs")) return "products";
  return "unknown";
}

function normalizeContact(row, index) {
  const name = value(row, "naam", "bedrijfsnaam", "bedrijf", "relatie", "contact");
  if (!name) return null;
  return {
    id: "romp-c-" + crypto.createHash("sha1").update(name + "|" + value(row,"email","e-mail") + "|" + index).digest("hex").slice(0,12),
    entityType: value(row,"type")?.toLowerCase().includes("particul") ? "particulier" : "bedrijf",
    type: value(row,"soort","contacttype","type").toLowerCase().includes("lever") ? "leverancier" : "klant",
    name,
    contact: value(row,"contactpersoon","contact_person"),
    email: value(row,"email","e-mail"),
    factuurEmail: value(row,"factuur_email","factuuremail"),
    tel: value(row,"telefoon","telefoonnummer","tel","mobiel"),
    adres: value(row,"adres","straat","straat_huisnummer"),
    postcode: value(row,"postcode"),
    plaats: value(row,"plaats","woonplaats"),
    land: value(row,"land") || "Nederland",
    kvk: value(row,"kvk","kvk_nummer"),
    btw: value(row,"btw","btw_nummer"),
    oin: value(row,"oin"),
    klantnr: value(row,"klantnummer","relatienummer","nummer"),
    betaaltermijn: Number(value(row,"betaaltermijn","betalingstermijn") || 30),
    notitie: value(row,"notitie","opmerking"),
    bron: "rompslomp",
  };
}

const roundMoney = n => Math.round((n + Number.EPSILON) * 100) / 100;

// Never guess a VAT rate where the original amounts are ambiguous.
function readMoney(raw) {
  if (raw === "") return null;
  let normalized = String(raw).trim().replace(/[€\s]/g, "");
  if (normalized.includes(",") && normalized.includes(".")) {
    if (normalized.lastIndexOf(",") > normalized.lastIndexOf(".")) normalized = normalized.replace(/\./g, "").replace(",", ".");
    else normalized = normalized.replace(/,/g, "");
  } else normalized = normalized.replace(",", ".");
  if (!/^[+-]?\d+(?:\.\d+)?$/.test(normalized)) throw new Error("ongeldig geldbedrag");
  const parsed = Number(normalized);
  if (!Number.isFinite(parsed)) throw new Error("ongeldig geldbedrag");
  return roundMoney(parsed);
}
function explicitRate(row) {
  const raw = value(row,"btw_percentage","btw_tarief","btw_pct").toLowerCase().replace(/%/g,"").trim();
  if (!raw) return null;
  if (/verlegd|reverse.?charge/.test(raw)) return "verlegd";
  const rate = Number(raw.replace(",","."));
  if (![0,9,21].includes(rate)) throw new Error("onbekend of gemengd btw-tarief");
  return rate;
}
function invoiceAmounts(row) {
  let gross = readMoney(value(row,"totaal_incl_btw","totaal","bedrag_incl_btw","bedrag"));
  let net = readMoney(value(row,"totaal_excl_btw","bedrag_excl_btw"));
  let vat = readMoney(value(row,"btw_bedrag","btw"));
  let rate = explicitRate(row);
  if (gross === null && net === null) throw new Error("factuurbedrag ontbreekt");
  if (rate === null) {
    if (net === null && vat !== null && gross !== null) net = roundMoney(gross-vat);
    if (vat === null && gross !== null && net !== null) vat = roundMoney(gross-net);
    if (net === null || vat === null || net === 0) throw new Error("btw-tarief niet vast te stellen");
    const compatible = [0,9,21].filter(r => roundMoney(net*r/100) === vat);
    if (compatible.length !== 1) throw new Error("btw-tarief niet eenduidig of gemengd");
    rate = compatible[0];
  }
  const numericRate = rate === "verlegd" ? 0 : rate;
  if (net === null) net = vat !== null ? roundMoney(gross-vat) : roundMoney(gross/(1+numericRate/100));
  const calculatedVat = roundMoney(net*numericRate/100);
  if (vat !== null && vat !== calculatedVat) throw new Error("btw-bedrag wijkt af; controleer originele factuur");
  vat = calculatedVat;
  const calculatedGross = roundMoney(net+vat);
  if (gross !== null && gross !== calculatedGross) throw new Error("factuurtotaal wijkt af; controleer originele factuur");
  return { net, vat, gross:calculatedGross, rate };
}
function isPaid(raw) {
  return /^(betaald|paid|voldaan|volledig betaald|fully paid)$/.test(String(raw).trim().toLowerCase());
}
function normalizeInvoice(row, index) {
  const nr = value(row,"factuurnummer","factuurnr","nummer","invoice_number");
  if (!nr) throw new Error("factuurnummer ontbreekt");
  const { net, gross, rate } = invoiceAmounts(row);
  const title = value(row,"omschrijving","onderwerp","titel") || "Rompslomp factuur";
  return {
    id: "romp-f-" + crypto.createHash("sha1").update(nr + "|" + value(row,"datum","factuurdatum")).digest("hex").slice(0,12),
    nr, klantNaam: value(row,"klant","klantnaam","relatie","debiteur"),
    titel:title, bedrag:net, btw:rate,
    regels: [{ tekst:title, bedrag:net, btw:rate }],
    status:isPaid(value(row,"status","betaalstatus")) ? "betaald" : "open",
    dag: dateIso(value(row,"datum","factuurdatum","date")),
    betaaldOp: dateIso(value(row,"betaald_op","betaaldatum")),
    bedragInclBtw:gross, bron:"rompslomp",
  };
}

function normalizeExpense(row, index) {
  const gross = money(value(row,"totaal_incl_btw","totaal","bedrag","bedrag_incl_btw"));
  const net = money(value(row,"bedrag_excl_btw","totaal_excl_btw"));
  const vat = money(value(row,"btw_bedrag","btw"));
  const specified = value(row,"btw_percentage","btw_tarief","btw_pct");
  const rate = specified !== "" ? explicitRate(row) : (vat && net ? Math.round(vat / net * 100) : null);
  if (!gross && !net) return null;
  return {
    id: "romp-i-" + crypto.createHash("sha1").update(value(row,"leverancier") + "|" + value(row,"datum") + "|" + gross + "|" + index).digest("hex").slice(0,12),
    dag: dateIso(value(row,"datum","boekdatum","date")),
    leverancier: value(row,"leverancier","crediteur","naam") || "Onbekende leverancier",
    tekst: value(row,"omschrijving","notitie","factuurnummer") || "Rompslomp uitgave",
    bedrag: gross || net,
    bedragInclBtw: gross || (net + vat),
    bedragExclBtw: net || (gross && rate != null ? Math.round((gross / (1 + rate/100))*100)/100 : 0),
    btwBedrag: vat,
    btw: [0,9,21].includes(rate) ? rate : null,
    btwAftrekbaar: null,
    categorie: "",
    status: isPaid(value(row,"status","betaalstatus")) ? "betaald" : "open",
    bron: "rompslomp",
  };
}

function normalizeHour(row, index) {
  const hours = Number(String(value(row,"uren","aantal_uren","hours") || "0").replace(",", "."));
  if (!Number.isFinite(hours) || hours <= 0) return null;
  return {
    id: "romp-u-" + crypto.createHash("sha1").update(value(row,"datum") + "|" + value(row,"klant","klus","project") + "|" + hours + "|" + index).digest("hex").slice(0,12),
    day: dateIso(value(row,"datum","date")),
    uren: hours,
    soort: value(row,"soort","type") || "werk",
    note: value(row,"omschrijving","notitie","activiteit"),
    klantNaam: value(row,"klant","relatie"),
    klusNaam: value(row,"klus","project","opdracht"),
    bron: "rompslomp",
  };
}

function normalizeProduct(row, index) {
  const name = value(row,"artikel","product","naam","omschrijving");
  if (!name) return null;
  return {
    id: "romp-a-" + crypto.createHash("sha1").update(name + "|" + index).digest("hex").slice(0,12),
    naam: name,
    eenheid: value(row,"eenheid","unit") || "st",
    prijs: money(value(row,"prijs","verkoopprijs","bedrag")),
    btw: value(row,"btw","btw_percentage","btw_tarief") === "" ? 21 : Number(value(row,"btw","btw_percentage","btw_tarief").replace("%","").trim()),
    leverancier: value(row,"leverancier"),
    bron: "rompslomp",
  };
}

async function rowsFromFile(file) {
  if (file.ext === ".csv") return parseCsvText(await fs.readFile(file.full, "utf8"));
  if (file.ext === ".xml") {
    const text = await fs.readFile(file.full, "utf8");
    const rows = [];
    const records = text.match(/<(?:row|record|invoice|contact|transaction)[^>]*>[\s\S]*?<\/(?:row|record|invoice|contact|transaction)>/gi) || [];
    for (const rec of records) {
      const obj = {};
      for (const m of rec.matchAll(/<([a-zA-Z0-9_:-]+)[^>]*>([^<]*)<\/\1>/g)) obj[normalizeHeader(m[1])] = m[2].trim();
      if (Object.keys(obj).length) rows.push(obj);
    }
    return rows;
  }
  if (file.ext === ".xls" || file.ext === ".xlsx") {
    try {
      const XLSX = await import("xlsx");
      const wb = XLSX.read(await fs.readFile(file.full), { type: "buffer", cellDates: false });
      const rows = [];
      for (const sheet of wb.SheetNames) {
        const arr = XLSX.utils.sheet_to_json(wb.Sheets[sheet], { defval: "", raw: false });
        for (const row of arr) {
          const normalized = {};
          for (const [k,v] of Object.entries(row)) normalized[normalizeHeader(k)] = String(v ?? "");
          rows.push(normalized);
        }
      }
      return rows;
    } catch {
      return [];
    }
  }
  return [];
}

async function collectData(dir) {
  const files = await listBatch(dir);
  const data = { contacts: [], invoices: [], expenses: [], hours: [], products: [], documents: [] };
  const warnings = [];
  for (const file of files) {
    if (file.ext === ".pdf") { data.documents.push({ name:file.name, bytes:file.bytes, type:"pdf" }); continue; }
    if (file.ext === ".zip") {
      data.documents.push({ name:file.name, bytes:file.bytes, type:"zip" });
      warnings.push(file.name + ": ZIP wordt als origineel archief bewaard; losse bestanden in ZIP worden in deze eerste versie niet automatisch uitgepakt.");
      continue;
    }
    let rows;
    try { rows = await rowsFromFile(file); } catch (error) { warnings.push(file.name + ": " + error.message); continue; }
    if (!rows.length) {
      warnings.push(file.name + ": geen leesbare rijen gevonden. Voor oude .xls/.xlsx bestanden moet op de VPS het npm-pakket 'xlsx' zijn geïnstalleerd.");
      continue;
    }
    const kind = classify(Object.keys(rows[0] || {}), file.name);
    if (kind === "unknown") {
      warnings.push(file.name + ": bestandstype niet automatisch herkend.");
      continue;
    }
    rows.forEach((row, i) => {
      try {
      const item = kind === "contacts" ? normalizeContact(row,i)
        : kind === "invoices" ? normalizeInvoice(row,i)
        : kind === "expenses" ? normalizeExpense(row,i)
        : kind === "hours" ? normalizeHour(row,i)
        : kind === "products" ? normalizeProduct(row,i)
        : null;
      if (item) data[kind].push(item);
      else warnings.push(file.name + " rij " + (i+2) + ": onvolledige rij; niet geïmporteerd.");
      } catch (error) { warnings.push(file.name + " rij " + (i+2) + ": " + error.message + "; niet geïmporteerd."); }
    });
  }
  return { files, data, warnings };
}

function dedupe(items, keyFn) {
  const seen = new Set();
  const out = [];
  let duplicates = 0;
  for (const item of items) {
    const key = keyFn(item);
    if (seen.has(key)) { duplicates++; continue; }
    seen.add(key); out.push(item);
  }
  return { items: out, duplicates };
}

async function analyse(dir) {
  const { files, data, warnings } = await collectData(dir);
  const dc = dedupe(data.contacts, x => (x.klantnr || "") + "|" + x.name.toLowerCase() + "|" + (x.email || "").toLowerCase());
  const df = dedupe(data.invoices, x => String(x.nr || "").toLowerCase());
  const de = dedupe(data.expenses, x => [x.dag,x.leverancier,x.bedragInclBtw].join("|").toLowerCase());
  const dh = dedupe(data.hours, x => [x.day,x.uren,x.klantNaam,x.klusNaam,x.note].join("|").toLowerCase());
  const dp = dedupe(data.products, x => x.naam.toLowerCase());
  return {
    summary: {
      contacts: dc.items.length,
      invoices: df.items.length,
      expenses: de.items.length,
      hours: dh.items.length,
      products: dp.items.length,
      documents: data.documents.length,
      files: files.length,
    },
    duplicates: {
      contacts: dc.duplicates,
      invoices: df.duplicates,
      expenses: de.duplicates,
      hours: dh.duplicates,
      products: dp.duplicates,
    },
    warnings,
    normalized: {
      contacts: dc.items,
      invoices: df.items,
      expenses: de.items,
      hours: dh.items,
      products: dp.items,
      documents: data.documents,
    },
  };
}

async function archiveOriginals(dir) {
  const archive = path.join(dir, "archive");
  await fs.mkdir(archive, { recursive: true, mode: 0o700 });
  const files = await listBatch(dir);
  for (const f of files) await fs.copyFile(f.full, path.join(archive, f.name));
}

export async function handleRompslompImport(req, res, ctx = {}) {
  const url = new URL(req.url, "http://localhost");
  if (!url.pathname.startsWith("/api/import/rompslomp/")) return false;

  const userId = safeUserId(ctx.user || ctx.session?.user);
  if (!userId) { send(res, 401, { error:"Niet ingelogd." }); return true; }

  try {
    if (req.method === "GET" && url.pathname === "/api/import/rompslomp/status") {
      send(res, 200, { ok:true, service:"rompslomp-import", maxFileBytes:MAX_FILE, maxBatchBytes:MAX_BATCH });
      return true;
    }

    if (req.method === "POST" && url.pathname === "/api/import/rompslomp/upload") {
      const batch = safeBatch(url.searchParams.get("batch"));
      const name = safeName(url.searchParams.get("naam"));
      const ext = path.extname(name).toLowerCase();
      if (!batch || name.startsWith(".") || !ALLOWED_EXT.has(ext)) { send(res, 400, { error:"Ongeldig bestand of importnummer." }); return true; }

      const dir = batchDir(userId, batch);
      await fs.mkdir(dir, { recursive:true, mode:0o700 });
      await withBatchLock(dir, async () => {
        const payload = await readRawFile(req, Number(req.headers["x-file-size"] || 0));
        const existing = await listBatch(dir);
        const previous = existing.find(file => file.name === name);
        if (previous) {
          if (!(await fs.readFile(previous.full)).equals(payload)) {
            send(res, 409, {error:"Er bestaat al een ander bestand met deze naam in de import. Geef het een unieke naam."});
            return;
          }
          send(res, 200, {ok:true,batch,name,bytes:payload.length});
          return;
        }
        const used = existing.reduce((n,x)=>n+x.bytes,0);
        if (used + payload.length > MAX_BATCH) { send(res, 413, {error:"Deze import overschrijdt de batchlimiet."}); return; }
        await fs.writeFile(path.join(dir,name),payload,{mode:0o600,flag:"wx"});
        await fs.rm(path.join(dir,".analysis.json"),{force:true});
        send(res, 200, {ok:true,batch,name,bytes:payload.length});
      });
      return true;
    }

    if (req.method === "POST" && url.pathname === "/api/import/rompslomp/analyse") {
      const body = await readJson(req);
      const batch = safeBatch(body.batch);
      if (!batch) { send(res, 400, { error:"Ongeldig importnummer." }); return true; }
      const dir = batchDir(userId, batch);
      await withBatchLock(dir, async () => {
        const result = await analyse(dir);
        await fs.writeFile(path.join(dir, ".analysis.json"), JSON.stringify(result), { mode:0o600 });
        send(res, 200, { batch, summary:result.summary, duplicates:result.duplicates, warnings:result.warnings });
      });
      return true;
    }

    if (req.method === "POST" && url.pathname === "/api/import/rompslomp/import") {
      const body = await readJson(req);
      const batch = safeBatch(body.batch);
      if (!batch || body.overwriteExisting !== false) {
        send(res, 400, { error:"Veilige import vereist overwriteExisting=false." }); return true;
      }
      const dir = batchDir(userId, batch);
      await withBatchLock(dir, async () => {
      let previous;
      try { previous = JSON.parse(await fs.readFile(path.join(dir, ".analysis.json"), "utf8")); }
      catch { send(res, 409, {error:"Analyseer de bestanden eerst opnieuw."}); return; }
      const result = await analyse(dir);
      if (JSON.stringify(result) !== JSON.stringify(previous)) { send(res, 409, {error:"De importgegevens zijn gewijzigd. Analyseer de bestanden opnieuw."}); return; }

      if (body.archiveOriginals !== false) await archiveOriginals(dir);

      const audit = {
        importedAt:new Date().toISOString(),
        userId,
        batch,
        summary:result.summary,
        mode:"merge-no-overwrite",
      };
      await fs.writeFile(path.join(dir, ".imported.json"), JSON.stringify(audit, null, 2), { mode:0o600 });

      send(res, 200, {
        ok:true,
        batch,
        message:"Analyse voltooid. De gegevens zijn veilig klaargezet om in Vakento samen te voegen.",
        summary:result.summary,
        data:result.normalized,
      });
      });
      return true;
    }

    send(res, 404, { error:"Importactie niet gevonden." });
    return true;
  } catch (err) {
    send(res, 500, { error:err?.message || "Rompslomp-import is mislukt." });
    return true;
  }
}
