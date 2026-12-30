// KOR is a document regime, not the statutory zero-percent VAT rate.
export const KOR_TEXT = "Vrijgesteld van btw wegens toepassing van de kleineondernemersregeling (KOR).";
export const isKor = doc => doc?.btwRegime === "kor";
export const korActive = data => data?.taxSettings?.kor === true;
export function korLine(r) {
  const bedrag = Number(r.bedrag || 0);
  const stukprijs = r.stukprijs != null ? Number(r.stukprijs) : bedrag / (Number(r.aantal) || 1);
  return {...r, btw:0, btwVerlegd:false, btwRegime:"kor", bedrag, bedragInclBtw:bedrag, stukprijs, stukprijsInclBtw:stukprijs};
}
export function newDocument(data, doc) {
  if (!korActive(data)) return {...doc, btwRegime:"normaal"};
  const regels = doc.regels?.length ? doc.regels : [{tekst:doc.titel,bedrag:doc.bedrag}];
  return {...doc, btwRegime:"kor", btw:0, btwVerlegd:false, regels:regels.map(korLine)};
}
export function documentLines(doc) {
  const rows = doc.regels?.length ? doc.regels : [{tekst:doc.titel,bedrag:doc.bedrag,btw:doc.btw??21,btwVerlegd:doc.btwVerlegd===true}];
  return isKor(doc) ? rows.map(korLine) : rows;
}

// An offer with only statutory 0% lines need not repeat VAT in its presentation.
export function zeroVatOffer(doc) {
  const rows=doc?.regels||[];
  return rows.length>0 && rows.every(r=>!r.btwVerlegd && r.btw!=="verlegd" && r.btw!=null && r.btw!=="" && Number(r.btw)===0);
}
