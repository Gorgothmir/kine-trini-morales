/* Conecta todos los botones [data-reservo] con la agenda de Reservo.
   Si el enlace aún no fue configurado, cae a WhatsApp para que el botón nunca quede muerto. */
(() => {
  const url = window.TRINI_RESERVO_URL || "";
  const listo = /^https:\/\//.test(url) && !url.includes("REEMPLAZAR");
  const wa = "https://wa.me/" + (window.TRINI_WHATSAPP || "") +
    "?text=" + encodeURIComponent("Hola Trinidad, quiero agendar una evaluación");
  document.querySelectorAll("[data-reservo]").forEach((a) => {
    a.href = listo ? url : wa;
    a.target = "_blank";
    a.rel = "noopener noreferrer";
  });
})();
