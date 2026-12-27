const people = [];
const loadedState = new WeakMap();
const ARRAY_FIELDS = ["ploeg", "klanten", "klussen", "inzet", "offertes", "facturen", "uren", "verlof", "materiaal", "bonnen", "berichten", "artikelen", "inkoop", "taken", "documenten", "werkbonnen", "meerwerk", "fotos", "onderhoud", "dagnotities", "activa", "periodiekeFacturen", "bankMutaties", "ritten", "auditLog"];

function validateData(data) {
  if (!data || typeof data !== "object" || Array.isArray(data)) {
    throw new Error("Onleesbare administratie: geen geldig object.");
  }
  for (const field of ARRAY_FIELDS) {
    if (data[field] != null && !Array.isArray(data[field])) {
      throw new Error("Onleesbare administratie: " + field + " is geen lijst.");
    }
  }
}


function storageKey() {
  try {
    const uid = sessionStorage.getItem("vakento.uid") || "";
    return uid ? "vakento.v3." + uid : "vakento.v3";
  } catch {
    return "vakento.v3";
  }
}

function iso(d) {  return d.toISOString().slice(0, 10);
}
function addDays(d, n) {
  const x = new Date(d);
  x.setDate(x.getDate() + n);
  return x;
}
function monday(d) {
  const x = new Date(d);
  const day = (x.getDay() + 6) % 7;
  x.setDate(x.getDate() - day);
  x.setHours(12, 0, 0, 0);
  return x;
}

function emptyStart() {
  let firm = "Mijn zaak";
  try {
    firm = sessionStorage.getItem("vakento.firm") || firm;
  } catch (_) {}
  return {
    firm,
    place: "",
    ploeg: [{ id: "p1", name: firm, role: "Baas" }],
    klanten: [],
    klussen: [],
    inzet: [],
    offertes: [],
    facturen: [],
    uren: [],
    verlof: [],
    materiaal: [],
    bonnen: [],
    berichten: [],
    artikelen: [
      { id: "a1", naam: "Arbeid", eenheid: "uur", prijs: 65 },
      { id: "a2", naam: "Voorrijden", eenheid: "keer", prijs: 45 },
    ],
    inkoop: [],
    taken: [],
    documenten: [],
    werkbonnen: [],
    meerwerk: [],
    fotos: [],
    onderhoud: [],
    dagnotities: [],
    activa: [],
    periodiekeFacturen: [],
    bankMutaties: [],
    ritten: [],
    auditLog: [],
    boekhoudingPlus: { year: new Date().getFullYear(), administrationName: firm, accountantEmail: "", bankOpeningBalance: 0 },
    boekhouder: { year: new Date().getFullYear(), software: "other" },
    toeslag: 12,
    kantoorZit: 2,
    papier: {
      adres: "",
      postcode: "",
      plaats: "",
      kvk: "",
      btw: "",
      iban: "",
      tel: "",
      mail: "",
      voet: "Prijzen excl. btw. Offerte 30 dagen geldig.",
      logo: "",
    },
  };
}

function syncPloeg(data) {
  if (!data.ploeg || !data.ploeg.length) {
    data.ploeg = [{ id: "p1", name: data.firm || "Jij", role: "Baas" }];
  }
  people.length = 0;
  data.ploeg.forEach((p) => people.push(p));
}

export const roster = people;

export function load() {
  try {
    const key = storageKey();
    const raw = localStorage.getItem(key);
    if (raw !== null) {
      const data = JSON.parse(raw);
      validateData(data);
      data.artikelen ||= [];
      data.inkoop ||= [];
      data.taken ||= [];
      data.documenten ||= [];
      data.werkbonnen ||= [];
      data.meerwerk ||= [];
      data.fotos ||= [];
      data.onderhoud ||= [];
      data.dagnotities ||= [];
      data.activa ||= [];
      data.periodiekeFacturen ||= [];
      data.bankMutaties ||= [];
      data.ritten ||= [];
      data.auditLog ||= [];
      data.boekhoudingPlus ||= { year:new Date().getFullYear(), administrationName:data.firm || "", accountantEmail:"", bankOpeningBalance:0 };
      data.boekhouder ||= { year:new Date().getFullYear(), software:"other" };
      data.klanten ||= [];
      data.klussen ||= [];
      data.offertes ||= [];
      if (!Number.isFinite(Number(data.nextOfferteNummer))) {
        const hoogste = data.offertes.reduce((max, offerte) => {
          const match = String(offerte?.nr || "").match(/(?:^|\D)(\d+)$/);
          const n = match ? Number(match[1]) : 0;
          return Number.isFinite(n) ? Math.max(max, n) : max;
        }, 1039);
        data.nextOfferteNummer = Math.max(1040, hoogste + 1);
      }
      data.facturen ||= [];
      data.uren ||= [];
      data.verlof ||= [];
      data.materiaal ||= [];
      data.bonnen ||= [];
      data.berichten ||= [];
      data.inzet ||= [];
      data.toeslag ??= 12;
      data.kantoorZit ||= 2;
      data.papier ||= {
        adres: "",
        postcode: "",
        plaats: data.place || "",
        kvk: "",
        btw: "",
        iban: "",
        tel: "",
        mail: "",
        voet: "Prijzen excl. btw. Offerte 30 dagen geldig.",
        logo: "",
      };
      syncPloeg(data);
      loadedState.set(data, { key, raw });
      return data;
    }
  } catch (error) {
    // Bestaande onleesbare administratie nooit door een lege vervangen.
    let existing;
    try { existing = localStorage.getItem(storageKey()); }
    catch (storageError) {
      throw new Error("Vakento kan de administratieopslag niet lezen; gegevens zijn niet gewijzigd.", { cause: storageError });
    }
    if (existing !== null) {
      throw new Error("Opgeslagen administratie is beschadigd of onleesbaar; gegevens zijn niet gewijzigd.", { cause: error });
    }
    throw error;
  }
  const data = emptyStart();
  loadedState.set(data, { key: storageKey(), raw: null });
  syncPloeg(data);
  save(data);
  return data;
}

export function save(data) {
  validateData(data);
  const key = storageKey();
  const previous = loadedState.get(data);
  if (!previous || previous.key !== key) {
    throw new Error("De administratie hoort bij een andere of niet-gecontroleerde sessie. Niets opgeslagen.");
  }
  if (localStorage.getItem(key) !== previous.raw) {
    throw new Error("De administratie is elders gewijzigd. Ververs eerst de pagina; niets overschreven.");
  }
  syncPloeg(data);
  const raw = JSON.stringify(data);
  localStorage.setItem(key, raw);
  loadedState.set(data, { key, raw });
}

// Keep the app's long-lived object usable after a fresh, saved contact update.
// Never attach an unverified, cross-account or subsequently altered snapshot.
export function adoptSaved(target, source) {
  const key = storageKey();
  const prior = loadedState.get(target);
  const next = loadedState.get(source);
  if (!prior || !next || prior.key !== key || next.key !== key ||
      localStorage.getItem(key) !== next.raw || JSON.stringify(source) !== next.raw) {
    throw new Error("De administratie kon niet veilig worden ververst. Ververs de pagina.");
  }
  Object.assign(target, source);
  loadedState.set(target, next);
}

export function euro(n) {
  return new Intl.NumberFormat(window.VakentoI18n?.locale || "nl-NL", { style: "currency", currency: "EUR", minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(n);
}

export function klant(data, id) {
  return data.klanten.find((c) => String(c.id) === String(id)) || { id: "", name: "Klant", plaats: "", tel: "", contact: "" };
}

export function klus(data, id) {
  return data.klussen.find((k) => String(k.id) === String(id)) || { id: "", title: "Klus", klant: "", people: [] };
}

export function person(id) {
  return people.find((p) => p.id === id) || { id: "", name: "—", role: "" };
}

export function weekDays(start) {
  return Array.from({ length: 7 }, (_, i) => addDays(start, i));
}

export { monday, iso, addDays };
