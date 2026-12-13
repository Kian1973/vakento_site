import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Readable } from "node:stream";
import { after, test } from "node:test";

const directory = await mkdtemp(join(tmpdir(), "vakento-rompslomp-test-"));
process.env.VAKENTO_IMPORT_DIR = directory;
const { handleRompslompImport } = await import("../../backend/rompslomp-import.mjs");
after(() => rm(directory, { force: true, recursive: true }));

const batch = "rompslomp-2026-test";
const prefix = "/api/import/rompslomp";
const company = "Voorbeeld &amp; Zoon";
const xaf = `
<auditfile xmlns="http://www.auditfiles.nl/XAF/3.2">
  <header><fiscalYear>2026</fiscalYear><startDate>2026-01-01</startDate><endDate>2026-12-31</endDate><curCode>EUR</curCode></header>
  <company><companyName>${company}</companyName>
    <generalLedger><ledgerAccount><accID>1000</accID><accDesc>Bank</accDesc></ledgerAccount></generalLedger>
    <openingBalance><opBalDate>2026-01-01</opBalDate><obLine><accID>1000</accID><amnt>0.10</amnt><amntTp>D</amntTp></obLine></openingBalance>
    <transactions><journal><jrnID>21</jrnID><transaction><nr>1</nr><trDt>2026-02-01</trDt>
      <trLine><accID>1000</accID><amnt>0.20</amnt><amntTp>D</amntTp><docRef>V-41</docRef></trLine>
      <trLine><accID>8000</accID><amnt>0.20</amnt><amntTp>C</amntTp></trLine>
    </transaction></journal></transactions>
  </company>
</auditfile>`;

async function request(action, { method = "POST", body = "", user = "test-a", headers = {} } = {}) {
  const req = Object.assign(Readable.from([Buffer.from(body)]), {
    method, url: `${prefix}/${action}`, headers,
  });
  const result = {};
  const res = {
    writeHead(status) { result.status = status; },
    end(payload) { result.body = JSON.parse(payload); },
  };
  await handleRompslompImport(req, res, user ? { user: { id: user } } : {});
  return result;
}

async function upload(filename, body) {
  return request("upload?" + new URLSearchParams({ batch, naam: filename }), {
    body, headers: { "x-file-size": Buffer.byteLength(body) },
  });
}

test("XAF and Rompslomp contacts can be analysed and saved per account", async () => {
  assert.equal((await upload("2026.xaf", xaf)).status, 200);
  assert.equal((await upload("kopie.xml", xaf)).status, 200);
  assert.equal((await upload("contacten.csv", [
    "Klantnummer;Bedrijfsnaam;Contactpersoon;Contactpersoon e-mail;Is leverancier?",
    "A1;;Voorbeeld Eén;voorbeeld@example.test;Nee",
    "A2;Voorbeeldbedrijf;Voorbeeld Twee;;Ja",
  ].join("\n"))).status, 200);
  const analysis = await request("analyse", { body: JSON.stringify({ batch }) });
  assert.equal(analysis.body.summary.auditfiles, 1);
  assert.equal(analysis.body.summary.transactions, 1);
  assert.equal(analysis.body.summary.transactionLines, 2);
  assert.equal(analysis.body.summary.contacts, 2);
  assert.equal(analysis.body.duplicates.auditfiles, 1);
  assert.deepEqual((await request("auditfiles", { method: "GET" })).body.auditfiles, []);

  const options = { body: JSON.stringify({ batch, overwriteExisting: false }) };
  const imported = await request("import", options);
  assert.equal(imported.status, 200);
  assert.equal(imported.body.data.contacts[0].name, "Voorbeeld Eén");
  assert.equal(imported.body.data.contacts[0].email, "voorbeeld@example.test");
  assert.equal(imported.body.data.contacts[1].type, "leverancier");
  assert.equal(imported.body.data.invoices.length, 0);
  assert.equal((await request("import", options)).status, 200);
  const list = (await request("auditfiles", { method: "GET" })).body.auditfiles;
  assert.equal(list.length, 1);
  const id = "auditfiles?id=" + list[0].id;
  const { auditfile } = (await request(id, { method: "GET" })).body;
  assert.equal(auditfile.company, "Voorbeeld & Zoon");
  assert.equal(auditfile.opening[0].amount, "0.10");
  assert.equal(auditfile.journals[0].transactions[0].lines[1].direction, "C");
  assert.equal((await request(id, { method: "GET", user: "test-b" })).status, 404);
  assert.equal((await request(id, { method: "GET", user: null })).status, 401);
});
