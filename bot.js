
const sharp = require("sharp");

// ================= CONFIG =================

const API_KEY = process.env.API_NINJAS_KEY;
const BOT_TOKEN = process.env.TELEGRAM_BOT_TOKEN;
const CHANNEL = process.env.TELEGRAM_CHANNEL;

const TIMEZONE = "Asia/Tashkent";
const API_URL = "https://api.api-ninjas.com/v1/soccermatches";

const LEAGUES = [
  { name: "PREMIER LEAGUE", code: "epl", flag: "🏴" },
  { name: "LA LIGA", code: "laliga", flag: "🇪🇸" },
  { name: "SERIE A", code: "seriea", flag: "🇮🇹" },
  { name: "BUNDESLIGA", code: "bundesliga", flag: "🇩🇪" },
  { name: "MLS", code: "mls", flag: "🇺🇸" },
  { name: "SAUDI PRO LEAGUE", code: "saudiproleague", flag: "🇸🇦" },
  { name: "LIGUE 1", code: "ligue1", flag: "🇫🇷" },
  { name: "TURKISH SUPER LIG", code: "superlig", flag: "🇹🇷" }
];

// ================= DATE =================

function getTashkentDate() {
  return new Date(
    new Date().toLocaleString("en-US", {
      timeZone: TIMEZONE
    })
  );
}

function getDateString(date) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");

  return `${year}-${month}-${day}`;
}

function getMatchWindow() {
  const now = new Date();

  const tashkentNow = new Date(
    now.getTime() + 5 * 60 * 60 * 1000
  );

  const localDate = tashkentNow.toISOString().slice(0, 10);

  const start = new Date(`${localDate}T02:00:00Z`);
  const end = new Date(start.getTime() + 24 * 60 * 60 * 1000);

  return { start, end, localDate };
}

function formatTime(utcDate) {
  return new Date(utcDate).toLocaleTimeString("uz-UZ", {
    timeZone: TIMEZONE,
    hour: "2-digit",
    minute: "2-digit"
  });
}

function formatDate(utcDate) {
  return new Date(utcDate).toLocaleDateString("uz-UZ", {
    timeZone: TIMEZONE,
    day: "2-digit",
    month: "2-digit",
    year: "numeric"
  });
}

// ================= API =================

async function getMatches(league, date) {
  const url = `${API_URL}?league=${league}&date=${date}`;

  const response = await fetch(url, {
    headers: {
      "X-Api-Key": API_KEY
    }
  });

  if (!response.ok) {
    const errorText = await response.text();
    throw new Error(
      `${league} API xatosi: ${response.status} ${errorText}`
    );
  }

  return await response.json();
}

async function getLeagueMatches(league) {
  const { start, end, localDate } = getMatchWindow();

  const dates = [];

  // Ligalar mahalliy vaqtida berilgani uchun
  // oldingi, bugungi va keyingi sanani tekshiramiz.
  for (let offset = -1; offset <= 1; offset++) {
    const date = new Date(`${localDate}T12:00:00Z`);
    date.setUTCDate(date.getUTCDate() + offset);

    dates.push(date.toISOString().slice(0, 10));
  }

  const allMatches = [];

  for (const date of dates) {
    const matches = await getMatches(league.code, date);

    if (Array.isArray(matches)) {
      allMatches.push(...matches);
    }
  }

  const uniqueMatches = new Map();

  for (const match of allMatches) {
    if (match.game_id) {
      uniqueMatches.set(match.game_id, match);
    }
  }

  return [...uniqueMatches.values()]
    .filter(match => {
      if (!match.start_time) return false;

      const matchTime = new Date(match.start_time);

      return matchTime >= start && matchTime < end;
    })
    .filter(match => {
      return !["postponed", "canceled", "suspended"].includes(
        match.status
      );
    })
    .sort((a, b) => {
      return new Date(a.start_time) - new Date(b.start_time);
    });
}

// ================= POSTER =================

function escapeXml(text) {
  return String(text || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

function createPosterSvg(league, matches, page, totalPages) {
  const width = 1080;
  const height = 1350;

  const { localDate } = getMatchWindow();

  let content = "";

  matches.forEach((match, index) => {
    const y = 310 + index * 96;

    const home = escapeXml(match.home_team?.name || "Home");
    const away = escapeXml(match.away_team?.name || "Away");

    const time = formatTime(match.start_time);

    const homeAbbr = escapeXml(
      match.home_team?.abbreviation || "HOME"
    );

    const awayAbbr = escapeXml(
      match.away_team?.abbreviation || "AWAY"
    );

    content += `
      <rect x="55" y="${y}" width="970" height="82"
        rx="18" fill="#17243b" stroke="#293c5c" stroke-width="2"/>

      <rect x="75" y="${y + 12}" width="68" height="58"
        rx="12" fill="#263d60"/>

      <text x="109" y="${y + 49}" text-anchor="middle"
        font-size="20" font-weight="bold" fill="#ffffff">
        ${homeAbbr}
      </text>

      <text x="165" y="${y + 34}" font-size="25"
        font-weight="bold" fill="#ffffff">${home}</text>

      <text x="165" y="${y + 61}" font-size="18"
        fill="#94a3b8">HOME</text>

      <text x="540" y="${y + 49}" text-anchor="middle"
        font-size="28" font-weight="bold" fill="#22d3ee">
        ${time}
      </text>

      <rect x="905" y="${y + 12}" width="68" height="58"
        rx="12" fill="#263d60"/>

      <text x="939" y="${y + 49}" text-anchor="middle"
        font-size="20" font-weight="bold" fill="#ffffff">
        ${awayAbbr}
      </text>

      <text x="885" y="${y + 34}" text-anchor="end"
        font-size="25" font-weight="bold" fill="#ffffff">
        ${away}
      </text>

      <text x="885" y="${y + 61}" text-anchor="end"
        font-size="18" fill="#94a3b8">AWAY</text>
    `;
  });

  return `
  <svg width="${width}" height="${height}"
    xmlns="http://www.w3.org/2000/svg">

    <defs>
      <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0%" stop-color="#07111f"/>
        <stop offset="100%" stop-color="#101f38"/>
      </linearGradient>

      <linearGradient id="accent">
        <stop offset="0%" stop-color="#06b6d4"/>
        <stop offset="100%" stop-color="#2563eb"/>
      </linearGradient>
    </defs>

    <rect width="1080" height="1350" fill="url(#bg)"/>

    <circle cx="950" cy="130" r="220"
      fill="#0e7490" opacity="0.13"/>

    <circle cx="80" cy="1200" r="250"
      fill="#1d4ed8" opacity="0.12"/>

    <rect x="55" y="55" width="970" height="10"
      rx="5" fill="url(#accent)"/>

    <text x="540" y="125" text-anchor="middle"
      font-size="32" font-weight="bold"
      fill="#22d3ee" letter-spacing="8">
      FUTBOL VAQTI
    </text>

    <text x="540" y="205" text-anchor="middle"
      font-size="48" font-weight="bold" fill="#ffffff">
      ${escapeXml(league.name)}
    </text>

    <text x="540" y="255" text-anchor="middle"
      font-size="25" fill="#94a3b8">
      ${formatDate(new Date(`${localDate}T02:00:00Z`))}
    </text>

    <rect x="55" y="280" width="970" height="4"
      rx="2" fill="#263c5d"/>

    ${content}

    <text x="540" y="1215" text-anchor="middle"
      font-size="25" font-weight="bold" fill="#22d3ee">
      FUTBOL YANGILIKLARI VA O'YINLAR
    </text>

    <text x="540" y="1260" text-anchor="middle"
      font-size="20" fill="#94a3b8">
      @FutbolVaqti12
    </text>

    <text x="540" y="1305" text-anchor="middle"
      font-size="17" fill="#64748b">
      ${page} / ${totalPages}
    </text>

  </svg>
  `;
}

async function createPoster(league, matches, page, totalPages) {
  const svg = createPosterSvg(
    league,
    matches,
    page,
    totalPages
  );

  return await sharp(Buffer.from(svg))
    .png()
    .toBuffer();
}

// ================= TELEGRAM =================

async function sendPhoto(photo, caption) {
  const form = new FormData();

  form.append("chat_id", CHANNEL);
  form.append("caption", caption);
  form.append(
    "photo",
    new Blob([photo], { type: "image/png" }),
    "poster.png"
  );

  const response = await fetch(
    `https://api.telegram.org/bot${BOT_TOKEN}/sendPhoto`,
    {
      method: "POST",
      body: form
    }
  );

  const result = await response.json();

  if (!result.ok) {
    throw new Error(
      "Telegram xatosi: " + JSON.stringify(result)
    );
  }

  console.log("Poster kanalga yuborildi!");
}

// ================= MAIN =================

async function main() {
  if (!API_KEY || !BOT_TOKEN || !CHANNEL) {
    throw new Error(
      "API_NINJAS_KEY, TELEGRAM_BOT_TOKEN yoki TELEGRAM_CHANNEL topilmadi!"
    );
  }

  const { start, end } = getMatchWindow();

  console.log(
    "O'yinlar oralig'i:",
    formatDate(start),
    "07:00 dan",
    formatDate(end),
    "07:00 gacha"
  );

  let totalMatches = 0;

  for (const league of LEAGUES) {
    console.log(`\n${league.name} tekshirilmoqda...`);

    try {
      const matches = await getLeagueMatches(league);

      console.log(
        `${league.name}: ${matches.length} ta o'yin topildi`
      );

      if (matches.length === 0) {
        continue;
      }

      totalMatches += matches.length;

      const pageSize = 10;
      const totalPages = Math.ceil(matches.length / pageSize);

      for (let i = 0; i < totalPages; i++) {
        const pageMatches = matches.slice(
          i * pageSize,
          (i + 1) * pageSize
        );

        const poster = await createPoster(
          league,
          pageMatches,
          i + 1,
          totalPages
        );

        const caption =
          `⚽ ${league.name}\n` +
          `📅 ${formatDate(pageMatches[0].start_time)}\n` +
          `🏟 O'yinlar soni: ${pageMatches.length}\n` +
          `📢 @FutbolVaqti12`;

        await sendPhoto(poster, caption);

        // Telegram'ga ketma-ket juda tez yubormaslik
        await new Promise(resolve => setTimeout(resolve, 2000));
      }
    } catch (error) {
      console.error(
        `${league.name} xatosi:`,
        error.message
      );
    }

    // API'ga ketma-ket juda tez so'rov yubormaslik
    await new Promise(resolve => setTimeout(resolve, 1500));
  }

  console.log("\nBarcha ligalar tekshirildi.");
  console.log("Jami topilgan o'yinlar:", totalMatches);
}

main().catch(error => {
  console.error("BOT XATOSI:", error);
  process.exit(1);
});
