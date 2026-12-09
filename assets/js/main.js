/* ============================================================
   首页：实时时钟 / 日期 / 天气
   （背景山景与视差见 scene.js）
   ============================================================ */

(function () {
  "use strict";

  /* ---------- 时钟 ---------- */

  const timeEl = document.getElementById("time");
  const dateEl = document.getElementById("date");
  const yearEl = document.getElementById("year");

  const dateFmt = new Intl.DateTimeFormat("zh-CN", {
    timeZone: "Asia/Shanghai",
    year: "numeric",
    month: "numeric",
    day: "numeric",
    weekday: "long",
  });

  const timeFmt = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Shanghai",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false,
  });

  const pad = (n) => String(n).padStart(2, "0");

  function tick() {
    const now = new Date();

    if (timeEl) {
      const parts = timeFmt.formatToParts(now).reduce((acc, p) => {
        acc[p.type] = p.value;
        return acc;
      }, {});
      timeEl.textContent = `${pad(parts.hour === "24" ? "00" : parts.hour)}:${pad(
        parts.minute
      )}:${pad(parts.second)}`;
    }

    if (dateEl) {
      const parts = dateFmt.formatToParts(now).reduce((acc, p) => {
        acc[p.type] = p.value;
        return acc;
      }, {});
      dateEl.textContent = `${parts.year} 年 ${parts.month} 月 ${parts.day} 日 ${parts.weekday}`;
      if (yearEl) yearEl.textContent = parts.year;
    }
  }

  tick();
  setInterval(tick, 1000);

  /* ---------- 天气 ---------- */

  const weatherEl = document.getElementById("weather");

  const WEATHER_TEXT = {
    0: "晴",
    1: "晴间多云",
    2: "多云",
    3: "阴",
    45: "有雾",
    48: "雾凇",
    51: "小毛毛雨",
    53: "毛毛雨",
    55: "大毛毛雨",
    56: "冻毛毛雨",
    57: "强冻毛毛雨",
    61: "小雨",
    63: "中雨",
    65: "大雨",
    66: "冻雨",
    67: "强冻雨",
    71: "小雪",
    73: "中雪",
    75: "大雪",
    77: "雪粒",
    80: "阵雨",
    81: "强阵雨",
    82: "暴雨",
    85: "阵雪",
    86: "强阵雪",
    95: "雷阵雨",
    96: "雷阵雨伴冰雹",
    99: "强雷雨伴冰雹",
  };

  const WIND_DIRS = ["北", "东北", "东", "东南", "南", "西南", "西", "西北"];
  const BEAUFORT = [0.3, 1.6, 3.4, 5.5, 8, 10.8, 13.9, 17.2, 20.8, 24.5, 28.5, 32.7];

  const windDir = (deg) => WIND_DIRS[Math.round((((deg % 360) + 360) % 360) / 45) % 8];
  const windLevel = (kmh) => {
    const ms = kmh / 3.6;
    for (let i = 0; i < BEAUFORT.length; i++) {
      if (ms < BEAUFORT[i]) return i;
    }
    return 12;
  };

  async function loadWeather() {
    if (!weatherEl) return;

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 6000);

    try {
      const url =
        "https://api.open-meteo.com/v1/forecast?latitude=30.5928&longitude=114.3055" +
        "&current=temperature_2m,weather_code,wind_speed_10m,wind_direction_10m" +
        "&timezone=Asia%2FShanghai";

      const res = await fetch(url, { signal: controller.signal, cache: "no-store" });
      if (!res.ok) throw new Error("weather http " + res.status);

      const data = await res.json();
      const cur = data && data.current;
      if (!cur || typeof cur.temperature_2m !== "number") throw new Error("weather payload");

      const desc = WEATHER_TEXT[cur.weather_code] || "多云";
      const temp = Math.round(cur.temperature_2m);
      const dir = windDir(cur.wind_direction_10m || 0);
      const level = windLevel(cur.wind_speed_10m || 0);

      weatherEl.textContent = `武汉 · ${desc} ${temp}℃ ${dir}风 ${level} 级`;
      weatherEl.dataset.live = "true";
    } catch (err) {
      // 静默回退到 HTML 中的静态文案
    } finally {
      clearTimeout(timer);
    }
  }

  loadWeather();
  setInterval(loadWeather, 30 * 60 * 1000);
})();
