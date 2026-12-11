(() => {
  "use strict";

  const section = document.querySelector(".footer-trini__visual");

  if (!section) return;

  const background = section.querySelector(
    ".footer-trini__visual-fondo"
  );

  if (!background) return;

  const reduceMotion = window.matchMedia(
    "(prefers-reduced-motion: reduce)"
  );

  if (reduceMotion.matches) return;

  let frame = null;

  function movePattern(event) {
    if (event.pointerType === "touch") return;

    const rect = section.getBoundingClientRect();

    const x = (event.clientX - rect.left) / rect.width - 0.5;
    const y = (event.clientY - rect.top) / rect.height - 0.5;

    if (frame) cancelAnimationFrame(frame);

    frame = requestAnimationFrame(() => {
      background.style.setProperty(
        "--move-x",
        `${x * -18}px`
      );

      background.style.setProperty(
        "--move-y",
        `${y * -12}px`
      );
    });
  }

  function resetPattern() {
    if (frame) cancelAnimationFrame(frame);

    background.style.setProperty("--move-x", "0px");
    background.style.setProperty("--move-y", "0px");
  }

  section.addEventListener("pointermove", movePattern);
  section.addEventListener("pointerleave", resetPattern);
})();