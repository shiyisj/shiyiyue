/* ============================================================
   氛围特效：漂浮光点 + 背景视差
   ============================================================ */

(function () {
  "use strict";

  const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const coarse = window.matchMedia("(pointer: coarse)").matches; // 触屏设备（手机）
  const canvas = document.getElementById("fx");
  const bgEl = document.getElementById("bg");

  /* ---------------- 漂浮光点 ---------------- */

  if (canvas && !reduce && !coarse) {
    const ctx = canvas.getContext("2d");
    let w = 0;
    let h = 0;
    let dpr = 1;
    let particles = [];
    let t = 0;

    // 预渲染光点贴图，避免每帧创建渐变
    const sprite = document.createElement("canvas");
    const S = 64;
    sprite.width = sprite.height = S;
    const sctx = sprite.getContext("2d");
    const grad = sctx.createRadialGradient(S / 2, S / 2, 0, S / 2, S / 2, S / 2);
    grad.addColorStop(0, "rgba(232,250,242,1)");
    grad.addColorStop(0.32, "rgba(196,238,218,0.5)");
    grad.addColorStop(1, "rgba(196,238,218,0)");
    sctx.fillStyle = grad;
    sctx.fillRect(0, 0, S, S);

    const spawn = (initial) => ({
      x: Math.random() * w,
      y: initial ? Math.random() * h : h + 12,
      r: 0.7 + Math.random() * 1.9,
      vy: -(0.1 + Math.random() * 0.32),
      vx: (Math.random() - 0.5) * 0.14,
      a: 0.12 + Math.random() * 0.42,
      phase: Math.random() * Math.PI * 2,
      speed: 0.4 + Math.random() * 0.9,
    });

    function build() {
      const count = Math.max(14, Math.min(44, Math.round((w * h) / 28000)));
      particles = Array.from({ length: count }, () => spawn(true));
    }

    function resize() {
      dpr = Math.min(window.devicePixelRatio || 1, 2);
      w = canvas.clientWidth;
      h = canvas.clientHeight;
      canvas.width = Math.floor(w * dpr);
      canvas.height = Math.floor(h * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      build();
    }

    function frame() {
      t += 0.016;
      ctx.clearRect(0, 0, w, h);

      for (const p of particles) {
        p.x += p.vx + Math.sin(t * p.speed + p.phase) * 0.1;
        p.y += p.vy;

        if (p.y < -24 || p.x < -40 || p.x > w + 40) {
          Object.assign(p, spawn(false));
          continue;
        }

        const twinkle = 0.5 + 0.5 * Math.sin(t * 1.3 + p.phase);
        ctx.globalAlpha = p.a * (0.35 + twinkle * 0.65);
        const size = p.r * 9;
        ctx.drawImage(sprite, p.x - size / 2, p.y - size / 2, size, size);
      }

      ctx.globalAlpha = 1;
      requestAnimationFrame(frame);
    }

    resize();
    window.addEventListener("resize", resize, { passive: true });
    requestAnimationFrame(frame);
  }

  /* ---------------- 背景视差 ---------------- */

  const fine = window.matchMedia("(pointer: fine)").matches;

  if (bgEl && fine && !reduce && !coarse) {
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
