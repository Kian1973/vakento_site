import { createHash } from "node:crypto";
import { SaxesParser } from "saxes";

const children = (node, name) => node?.children.filter((child) => child.name === name) || [];
const child = (node, name) => children(node, name)[0];
const value = (node, name) => child(node, name)?.text.trim() || "";

function readXml(bytes) {
  const text = bytes[0] === 0xff && bytes[1] === 0xfe
    ? new TextDecoder("utf-16le", { fatal: true }).decode(bytes)
    : bytes[0] === 0xfe && bytes[1] === 0xff
      ? new TextDecoder("utf-16be", { fatal: true }).decode(bytes)
      : new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  const parser = new SaxesParser({ xmlns: true });
  const stack = [];
  let root;
  let count = 0;
  parser.on("doctype", () => { throw new Error("DOCTYPE wordt niet ondersteund."); });
  parser.on("error", () => { throw new Error("Ongeldige XML."); });
  parser.on("opentag", (tag) => {
    if (++count > 1_000_000 || stack.length >= 64) throw new Error("De XML-structuur is te groot.");
    const node = { name: tag.local, text: "", children: [] };
    if (stack.length) stack.at(-1).children.push(node);
    else root = node;
    stack.push(node);
  });
  const append = (text) => { if (stack.length) stack.at(-1).text += text; };
  parser.on("text", append);
  parser.on("cdata", append);
  parser.on("closetag", () => { stack.pop(); });
  parser.write(text).close();
  return root;
}

function readLine(node) {
  const account = value(node, "accID");
  const amount = value(node, "amnt");
  const direction = value(node, "amntTp");
  if (!account || !/^[+-]?\d+(?:\.\d+)?$/.test(amount) || !/^[DC]$/.test(direction)) {
    throw new Error("Een boekingsregel mist een rekening, bedrag of debet/credit.");
  }
  return {
    number: value(node, "nr"),
    account,
    amount,
    direction,
    relation: value(node, "custSupID"),
    document: value(node, "docRef"),
    date: value(node, "effDate"),
    description: value(node, "desc"),
  };
}

export function readAuditfile(bytes, filename) {
  const root = readXml(bytes);
  if (root?.name !== "auditfile") return null;
  const header = child(root, "header");
  const companies = children(root, "company");
  if (!header || !companies.length) throw new Error("De auditfile mist een kop of onderneming.");
  const period = {
    year: value(header, "fiscalYear"),
    start: value(header, "startDate"),
    end: value(header, "endDate"),
    currency: value(header, "curCode"),
  };
  if (!period.year || !period.start || !period.end || !period.currency) {
    throw new Error("De auditfile mist het boekjaar, de periode of valuta.");
  }
  return companies.map((company) => {
    const opening = child(company, "openingBalance");
    const journals = children(child(company, "transactions"), "journal").map((journal) => ({
      code: value(journal, "jrnID"),
      name: value(journal, "desc"),
      transactions: children(journal, "transaction").map((transaction) => {
        const lines = children(transaction, "trLine");
        const lineNodes = lines.length ? lines : children(child(transaction, "trLines"), "trLine");
        return {
          number: value(transaction, "nr"),
          date: value(transaction, "trDt"),
          period: value(transaction, "periodNumber"),
          description: value(transaction, "desc"),
          lines: lineNodes.map(readLine),
        };
      }),
    }));
    const auditfile = {
      ...period,
      companyId: value(company, "companyIdent"),
      company: value(company, "companyName"),
      accounts: children(child(company, "generalLedger"), "ledgerAccount").map((account) => ({
        code: value(account, "accID"),
        name: value(account, "accDesc"),
        type: value(account, "accTp"),
      })),
      openingDate: value(opening, "opBalDate"),
      opening: children(opening, "obLine").map(readLine),
      journals,
    };
    const id = createHash("sha256").update(JSON.stringify(auditfile)).digest("hex");
    return { id, filename, ...auditfile };
  });
}
