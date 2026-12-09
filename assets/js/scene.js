/* ============================================================
   背景场景：内联 SVG 山景 + 松林 + 鼠标视差
   任何页面放一个 <div class="scene"></div> 即可自动注入
   ============================================================ */

(function () {
  "use strict";

  const host = document.querySelector(".scene");
  if (!host || host.querySelector(".scene__art")) return;

  const SVG = `<svg class="scene__art" viewBox="0 0 1600 900" preserveAspectRatio="xMidYMid slice">
    <defs>
      <linearGradient id="sky" x1="0" y1="0" x2="0.22" y2="1">
        <stop offset="0" stop-color="#2f5f68" />
        <stop offset=".26" stop-color="#41797a" />
        <stop offset=".48" stop-color="#74a08d" />
        <stop offset=".6" stop-color="#a9c7b3" />
        <stop offset=".72" stop-color="#7da598" />
        <stop offset=".88" stop-color="#4e7771" />
        <stop offset="1" stop-color="#345759" />
      </linearGradient>
      <radialGradient id="glow" cx=".46" cy=".5" r=".46">
        <stop offset="0" stop-color="#f2f7e8" stop-opacity=".45" />
        <stop offset=".55" stop-color="#e2efe0" stop-opacity=".1" />
        <stop offset="1" stop-color="#e2efe0" stop-opacity="0" />
      </radialGradient>
      <linearGradient id="mist" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" stop-color="#eef5ec" stop-opacity="0" />
        <stop offset=".5" stop-color="#eef5ec" stop-opacity=".42" />
        <stop offset="1" stop-color="#eef5ec" stop-opacity="0" />
      </linearGradient>
      <linearGradient id="ground" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" stop-color="#1b3536" stop-opacity="0" />
        <stop offset=".45" stop-color="#122b2c" stop-opacity=".8" />
        <stop offset="1" stop-color="#0a1c1e" />
      </linearGradient>
      <linearGradient id="g-far2" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" stop-color="#c2d5c3" />
        <stop offset="1" stop-color="#93b0a4" />
      </linearGradient>
      <linearGradient id="g-far" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" stop-color="#9fbcaa" />
        <stop offset="1" stop-color="#6f9389" />
      </linearGradient>
      <linearGradient id="g-mid" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" stop-color="#6c9686" />
        <stop offset=".55" stop-color="#456e62" />
        <stop offset="1" stop-color="#345759" />
      </linearGradient>
      <linearGradient id="g-hill" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" stop-color="#7aa491" />
        <stop offset=".6" stop-color="#4a7463" />
        <stop offset="1" stop-color="#26484a" />
      </linearGradient>
      <linearGradient id="g-left" x1="0" y1="0" x2="0.35" y2="1">
        <stop offset="0" stop-color="#3d6a63" />
        <stop offset=".55" stop-color="#254a4b" />
        <stop offset="1" stop-color="#17333a" />
      </linearGradient>
      <linearGradient id="g-left-in" x1="0" y1="0" x2="0.3" y2="1">
        <stop offset="0" stop-color="#24484e" />
        <stop offset="1" stop-color="#122c34" />
      </linearGradient>
      <linearGradient id="g-right" x1="0" y1="0" x2="1" y2="0.35">
        <stop offset="0" stop-color="#44706a" />
        <stop offset=".55" stop-color="#264a4b" />
        <stop offset="1" stop-color="#132d34" />
      </linearGradient>
      <filter id="blur-lg" x="-20%" y="-20%" width="140%" height="140%">
        <feGaussianBlur stdDeviation="20" />
      </filter>
      <filter id="blur-sm" x="-20%" y="-20%" width="140%" height="140%">
        <feGaussianBlur stdDeviation="4" />
      </filter>
    </defs>

    <!-- 天空 -->
    <rect width="1600" height="900" fill="url(#sky)" />
    <rect width="1600" height="900" fill="url(#glow)" />

    <!-- 云带 -->
    <g class="layer" data-depth="5" opacity=".16">
      <g fill="#eaf3e6" filter="url(#blur-lg)">
        <ellipse cx="300" cy="120" rx="290" ry="16" />
        <ellipse cx="1150" cy="86" rx="320" ry="13" opacity=".9" />
        <ellipse cx="760" cy="176" rx="240" ry="9" opacity=".55" />
        <ellipse cx="180" cy="230" rx="180" ry="6" opacity=".4" />
      </g>
    </g>

    <!-- 极远山 -->
    <g class="layer" data-depth="7">
      <path fill="url(#g-far2)" opacity=".38" filter="url(#blur-sm)"
        d="M-40 589 C-12 586 65 566 131 571 C196 575 279 617 353 619 C428 622 522 593 578 586 C634 578 652 576 689 573 C726 571 751 568 799 571 C848 575 917 585 980 592 C1044 599 1124 618 1179 616 C1234 614 1267 587 1311 580 C1355 573 1392 572 1443 572 C1495 572 1586 577 1618 581 C1651 586 1636 597 1640 600 L1640 920 L-40 920 Z" />
    </g>

    <!-- 远山 -->
    <g class="layer" data-depth="10">
      <path fill="url(#g-far)" opacity=".55"
        d="M-40 608 C-21 610 34 614 72 620 C110 626 160 649 190 644 C220 638 220 593 254 587 C289 582 359 595 396 610 C433 625 446 669 477 678 C508 686 546 668 581 663 C616 657 657 648 687 645 C716 642 723 646 759 644 C796 643 858 634 904 634 C950 635 1003 644 1035 648 C1068 651 1069 661 1100 656 C1130 650 1187 612 1216 614 C1246 615 1250 659 1277 666 C1305 672 1340 654 1382 652 C1424 650 1484 655 1527 652 C1570 648 1621 635 1640 632 L1640 920 L-40 920 Z" />
    </g>

    <!-- 中景山脉 -->
    <g class="layer" data-depth="16">
      <path fill="url(#g-mid)" opacity=".94"
        d="M-40 703 C-22 711 39 749 68 753 C97 758 108 737 136 731 C164 725 210 733 236 719 C261 704 268 643 289 645 C311 647 341 719 364 729 C388 738 407 698 429 700 C451 702 467 742 499 740 C530 738 577 704 618 689 C658 673 702 640 740 649 C779 658 821 731 849 744 C876 756 881 722 906 724 C930 725 969 756 994 753 C1019 750 1027 711 1056 705 C1085 699 1139 725 1170 716 C1200 707 1208 655 1239 651 C1270 648 1317 696 1357 697 C1397 698 1441 652 1480 658 C1518 665 1562 729 1588 736 C1615 743 1631 706 1640 700 L1640 920 L-40 920 Z" />
    </g>

    <!-- 雾带 -->
    <rect y="436" width="1600" height="150" fill="url(#mist)" opacity=".45" filter="url(#blur-lg)" />
    <g class="layer" data-depth="18" opacity=".26">
      <g fill="#f6f9ef" filter="url(#blur-lg)">
        <ellipse cx="740" cy="512" rx="400" ry="18" />
        <ellipse cx="1210" cy="486" rx="250" ry="12" />
        <ellipse cx="340" cy="552" rx="290" ry="14" />
      </g>
    </g>

    <!-- 谷底柔光 -->
    <g class="layer" data-depth="20" opacity=".5">
      <ellipse cx="700" cy="806" rx="470" ry="120" fill="#d9e8cf" filter="url(#blur-lg)" opacity=".35" />
    </g>

    <!-- 缓丘 -->
    <g class="layer" data-depth="21">
      <path fill="url(#g-hill)" opacity=".9"
        d="M-40 779 C-21 781 37 794 74 794 C111 794 145 780 181 777 C218 773 244 775 295 772 C346 768 434 757 487 755 C540 754 573 754 614 762 C654 769 690 799 728 802 C766 805 801 784 840 782 C880 779 922 792 964 788 C1005 784 1048 762 1090 759 C1132 756 1166 768 1215 771 C1265 775 1341 777 1385 779 C1429 782 1447 785 1481 785 C1515 785 1562 778 1589 777 C1616 775 1631 776 1640 776 L1640 920 L-40 920 Z" />
    </g>

    <!-- 近景山体：左 -->
    <g class="layer" data-depth="25">
      <path fill="url(#g-left)" opacity=".96"
        d="M-40 202 C-32 207 -15 208 8 232 C30 255 69 312 96 342 C123 371 148 388 170 410 C192 432 206 453 227 475 C248 497 272 518 295 542 C319 565 346 600 368 614 C390 627 411 608 428 623 C445 638 457 683 471 702 C486 721 496 728 515 738 C534 748 561 747 586 763 C611 780 647 814 666 837 C685 859 694 889 700 900 L700 920 L-40 920 Z" />
      <path fill="none" stroke="#c3ddcd" stroke-width="2" opacity=".14" filter="url(#blur-sm)"
        d="M-40 202 C-32 207 -15 208 8 232 C30 255 69 312 96 342 C123 371 148 388 170 410 C192 432 206 453 227 475 C248 497 272 518 295 542 C319 565 346 600 368 614 C390 627 411 608 428 623 C445 638 457 683 471 702 C486 721 496 728 515 738 C534 748 561 747 586 763 C611 780 647 814 666 837 C685 859 694 889 700 900" />
      <path fill="url(#g-left-in)" opacity=".92"
        d="M-40 440 C-27 446 17 465 39 478 C61 490 72 500 92 516 C112 532 140 554 160 576 C179 598 195 638 208 648 C222 659 229 627 243 638 C257 648 274 694 292 712 C310 730 327 734 350 746 C373 758 409 773 432 786 C455 800 467 807 488 826 C509 845 548 888 560 900 L560 920 L-40 920 Z" />
    </g>

    <!-- 近景山体：右 -->
    <g class="layer" data-depth="25">
      <path fill="url(#g-right)" opacity=".97"
        d="M1560 30 C1548 130 1522 220 1502 296 C1480 378 1460 468 1444 558 C1428 648 1416 762 1408 900 L1640 900 L1640 30 Z" />
      <path fill="#0f262d" opacity=".5"
        d="M1620 180 C1602 280 1580 380 1562 480 C1546 570 1534 680 1528 780 C1524 840 1522 880 1521 900 L1640 900 L1640 180 Z" />
      <path fill="none" stroke="#bcd8c8" stroke-width="1.8" opacity=".14" filter="url(#blur-sm)"
        d="M1560 30 C1548 130 1522 220 1502 296 C1480 378 1460 468 1444 558 C1428 648 1416 762 1408 900" />
    </g>

    <!-- 地面 + 松林 -->
    <g class="layer" data-depth="34">
      <rect y="800" width="1600" height="100" fill="url(#ground)" />
      <g id="pines"></g>
    </g>
  </svg>`;

  host.insertAdjacentHTML("afterbegin", SVG);

  /* ---------- 松林剪影 ---------- */

  const pineGroup = host.querySelector("#pines");

  if (pineGroup) {
    let seed = 20240307;
    const rand = () => {
      seed = (seed * 16807) % 2147483647;
      return seed / 2147483647;
    };

    const pinePath = (x, base, h) => {
      const w = h * 0.3;
      const p = (n) => n.toFixed(1);
      return (
        `M${p(x)} ${p(base - h)}` +
        `L${p(x + w * 0.52)} ${p(base - h * 0.62)}L${p(x + w * 0.26)} ${p(base - h * 0.62)}` +
        `L${p(x + w * 0.78)} ${p(base - h * 0.3)}L${p(x + w * 0.44)} ${p(base - h * 0.3)}` +
        `L${p(x + w)} ${p(base)}L${p(x - w)} ${p(base)}` +
        `L${p(x - w * 0.44)} ${p(base - h * 0.3)}L${p(x - w * 0.78)} ${p(base - h * 0.3)}` +
        `L${p(x - w * 0.26)} ${p(base - h * 0.62)}L${p(x - w * 0.52)} ${p(base - h * 0.62)}Z`
      );
    };

    const rows = [
      { base: 848, h: 74, count: 68, color: "#17312f", opacity: 0.72 },
      { base: 878, h: 56, count: 80, color: "#10282a", opacity: 0.9 },
      { base: 906, h: 40, count: 72, color: "#091d1f", opacity: 1 },
    ];

    const NS = "http://www.w3.org/2000/svg";
    const frag = document.createDocumentFragment();

    rows.forEach((row, ri) => {
      const step = 1660 / row.count;
      for (let i = 0; i < row.count; i++) {
        const x = -30 + i * step + (rand() - 0.5) * step * 0.85;
        const h = row.h * (0.62 + rand() * 0.72);
        const path = document.createElementNS(NS, "path");
        path.setAttribute("d", pinePath(x, row.base, h));
        path.setAttribute("fill", row.color);
        path.setAttribute("opacity", String(row.opacity - ri * 0.02));
        frag.appendChild(path);
      }
    });

    pineGroup.appendChild(frag);
  }

  /* ---------- 鼠标视差 ---------- */

  const layers = Array.from(host.querySelectorAll(".scene__art .layer"));
  const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  if (layers.length && !reduceMotion && window.matchMedia("(pointer: fine)").matches) {
    let targetX = 0;
    let targetY = 0;
    let currentX = 0;
    let currentY = 0;
    let rafId = null;

    const render = () => {
      currentX += (targetX - currentX) * 0.06;
      currentY += (targetY - currentY) * 0.06;

      layers.forEach((layer) => {
        const depth = parseFloat(layer.dataset.depth || "0");
        const tx = (currentX * depth * 0.42).toFixed(2);
        const ty = (currentY * depth * 0.26).toFixed(2);
        layer.style.transform = `translate3d(${tx}px, ${ty}px, 0)`;
      });

      if (Math.abs(targetX - currentX) > 0.001 || Math.abs(targetY - currentY) > 0.001) {
        rafId = requestAnimationFrame(render);
      } else {
        rafId = null;
      }
    };

    window.addEventListener(
      "pointermove",
      (e) => {
        targetX = (e.clientX / window.innerWidth - 0.5) * 2;
        targetY = (e.clientY / window.innerHeight - 0.5) * 2;
        if (!rafId) rafId = requestAnimationFrame(render);
      },
      { passive: true }
    );
  }
})();
