/* ============================================================
   氛围特效：背景视差
   ============================================================ */

(function () {
  "use strict";

  const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const bgEl = document.getElementById("bg");

  /* ---------------- 背景视差 ---------------- */

  const fine = window.matchMedia("(pointer: fine)").matches;

  if (bgEl && fine && !reduce) {
    let targetX = 0;
    let targetY = 0;
    let curX = 0;
    let curY = 0;
    let raf = null;

    const tick = () => {
      curX += (targetX - curX) * 0.05;
      curY += (targetY - curY) * 0.05;

      // 雪山场景由 scene.js 自己做分层视差，这里跳过
      if (document.body.dataset.bg !== "mountain") {
        bgEl.style.transform = `translate3d(${(curX * 9).toFixed(2)}px, ${(
          curY * 7
        ).toFixed(2)}px, 0) scale(1.045)`;
      }

      if (Math.abs(targetX - curX) > 0.001 || Math.abs(targetY - curY) > 0.001) {
        raf = requestAnimationFrame(tick);
      } else {
        raf = null;
      }
    };

    window.addEventListener(
      "pointermove",
      (e) => {
        targetX = (e.clientX / window.innerWidth - 0.5) * 2;
        targetY = (e.clientY / window.innerHeight - 0.5) * 2;
        if (!raf) raf = requestAnimationFrame(tick);
      },
      { passive: true }
    );
  }
})();
