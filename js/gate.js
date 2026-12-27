import { me, hasWorkspaceAccess, clearSessionIdentity, setSessionIdentity } from "./api.js?v=repair20261227";

try {
  const user = await me();
  if (user.sessionUnavailable) {
    clearSessionIdentity();
    throw new Error("De server is tijdelijk niet bereikbaar. Ververs de pagina. Je administratie is niet gewijzigd.");
  }
  if (!user.paid) {
    clearSessionIdentity();
    location.replace("/account.html");
  } else {
    if (!hasWorkspaceAccess(user)) {
      clearSessionIdentity();
      throw new Error("Vakento kan je gebruikers-ID niet controleren. Er zijn geen gegevens gewijzigd.");
    }
    setSessionIdentity(user);
    if (user.trial && user.paidUntil) {
      const tot = new Date(user.paidUntil).toLocaleDateString(window.VakentoI18n?.locale || "nl-NL", { day: "numeric", month: "long" });
      const note = document.createElement("p");
      note.className = "trial-bar";
      note.innerHTML =
        (window.VakentoI18n?.t("Gratis tot ") || "Gratis tot ") + tot + (window.VakentoI18n?.t(". Daarna stopt het vanzelf. Betaal je, dan blijft alles staan. ") || ". Daarna stopt het vanzelf. Betaal je, dan blijft alles staan. ") + "<a href=\"account.html\">" + (window.VakentoI18n?.t("Betalen") || "Betalen") + "</a>";
      document.querySelector(".app-bar")?.insertAdjacentElement("afterend", note);
    }
    await import("./app.js?v=repair20261227b");
  }
} catch (err) {
  window.VakentoHeal?.report?.(err, { kind: "gate-load" });
  const msg = String(err?.message || err || "");
  if (/dynamically imported module|loading chunk|failed to fetch|import/i.test(msg)) {
    window.VakentoHeal?.recover?.(msg);
  } else {
    const stage = document.getElementById("stage");
    if (stage) {
      stage.innerHTML =
        "<div class='card'><p class='warn'>Vakento kon dit onderdeel niet laden.</p><p class='muted' data-gate-error></p><p><a class='btn' href='/diagnose.html'>Open Systeemcontrole</a></p></div>";
      stage.querySelector("[data-gate-error]").textContent = msg;
    }
  }
}
