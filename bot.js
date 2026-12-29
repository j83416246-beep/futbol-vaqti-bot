
const sharp = require("sharp");

const BOT_TOKEN = process.env.TELEGRAM_BOT_TOKEN;
const CHANNEL = process.env.TELEGRAM_CHANNEL;
const API_KEY = process.env.FOOTBALL_API_KEY;

const TIMEZONE = "Asia/Tashkent";
const SEASON = 2026;

// 9 ta liga
const LEAGUES = [
  { id: 39, name: "ANGLIYA PREMIER LEAGUE" },
  { id: 140, name: "ISPANIYA LA LIGA" },
  { id: 135, name: "ITALIYA SERIE A" },
  { id: 78, name: "GERMANIYA BUNDESLIGA" },
  { id: 253, name: "MLS — AQSH" },
  { id: 307, name: "SAUDIYA PRO LEAGUE" },
  { id: 61, name: "FRANSIYA LIGUE 1" },
  { id: 203, name: "TURKIYA SUPER LIG" },
  { id: 335, name: "O'ZBEKISTON SUPERLIGASI" }
];

// Toshkentdagi bugungi sanani aniqlash
function getTashkentDate() {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: TIMEZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit"
  }).formatToParts(new Date());

  const values = {};

  for (const part of parts) {
    values[part.type] = part.value;
  }

  return `${values.year}-${values.month}-${values.day}`;
}

// Sana ustiga kun qo'shish
function addDays(dateString, days) {
  const [year, month, day] = dateString.split("-").map(Number);

  const date = new Date(
    Date.UTC(year, month - 1, day + days)
  );

  return date.toISOString().slice(0, 10);
}

// 07:00 dan ertasi kuni 07:00 gacha vaqt oralig'i
function getTimeWindow() {
  const now = new Date();

  const hour = Number(
    new Intl.DateTimeFormat("en-GB", {
      timeZone: TIMEZONE,
      hour: "2-digit",
      hourCycle: "h23"
    }).format(now)
  );

  let startDate = getTashkentDate();

  if (hour < 7) {
    startDate = addDays(startDate, -1);
  }

  const endDate = addDays(startDate, 1);

  // Toshkent UTC+5: 07:00 = UTC 02:00
  const startTime = new Date(`${startDate}T02:00:00Z`);
  const endTime = new Date(`${endDate}T02:00:00Z`);

  return {
    startDate,
    endDate,
    startTime,
    endTime
  };
}

// O'yin vaqtini Toshkent vaqtida ko'rsatish
function formatTime(date) {
  return new Intl.DateTimeFormat("en-GB", {
    timeZone: TIMEZONE,
    hour: "2-digit",
    minute: "2-digit"
  }).format(date);
}

// SVG matnlarini xavfsiz qilish
function escapeXml(text) {
  return String(text ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

// API-Football'dan o'yinlarni olish
async function getFixtures(league, startDate, endDate) {
  const url = new URL(
    "https://v3.football.api-sports.io/fixtures"
  );

  url.searchParams.set("league", league.id);

  // MUHIM: season parametri qo'shildi
  url.searchParams.set("season", String(SEASON));

  url.searchParams.set("from", startDate);
  url.searchParams.set("to", endDate);
  url.searchParams.set("timezone", TIMEZONE);

  const response = await fetch(url, {
    headers: {
      "x-apisports-key": API_KEY
    }
  });

  if (!response.ok) {
    throw new Error(
      `API xatosi: ${league.name} — ${response.status}`
    );
  }

  const data = await response.json();

  if (data.errors && Object.keys(data.errors).length > 0) {
    throw new Error(
      `API javobi: ${JSON.stringify(data.errors)}`
    );
  }

  return (data.response || []).map((match) => ({
    ...match,
    leagueName: league.name
  }));
}

// Jamoa logotipini Base64 shaklida olish
async function getLogoBase64(url) {
  if (!url) return "";

  try {
    const response = await fetch(url);

    if (!response.ok) {
      return "";
    }

    const buffer = Buffer.from(
      await response.arrayBuffer()
    );

    return buffer.toString("base64");
  } catch (error) {
    console.log("Logotip yuklanmadi:", url);
    return "";
  }
}

// Poster yaratish
async function createPoster(
  matches,
  pageNumber,
  totalPages,
  startDate
) {
  const width = 1000;
  const rowHeight = 125;
  const headerHeight = 250;
  const footerHeight = 100;

  const height =
    headerHeight +
    matches.length * rowHeight +
    footerHeight;

  const logos = await Promise.all(
    matches.map(async (match) => {
      const home = await getLogoBase64(
        match.teams.home.logo
      );

      const away = await getLogoBase64(
        match.teams.away.logo
      );

      return { home, away };
    })
  );

  let svg = `
  <svg xmlns="http://www.w3.org/2000/svg"
       width="${width}"
       height="${height}">

    <defs>
      <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0%" stop-color="#07152E"/>
        <stop offset="100%" stop-color="#102B50"/>
      </linearGradient>
    </defs>

    <rect width="100%" height="100%" fill="url(#bg)"/>

    <text x="500" y="75"
      text-anchor="middle"
      font-family="Arial"
      font-size="48"
      font-weight="bold"
      fill="#FFFFFF">FUTBOL VAQTI</text>

    <text x="500" y="130"
      text-anchor="middle"
      font-family="Arial"
      font-size="32"
      font-weight="bold"
      fill="#36D879">BUGUNGI O'YINLAR</text>

    <text x="500" y="180"
      text-anchor="middle"
      font-family="Arial"
      font-size="25"
      fill="#DDE8F5">${escapeXml(startDate)} | 07:00 — ERTAGA 07:00</text>

    <text x="500" y="220"
      text-anchor="middle"
      font-family="Arial"
      font-size="22"
      fill="#AFC6E8">O'YINLAR TOSHKENT VAQTI BILAN</text>
  `;

  matches.forEach((match, index) => {
    const y = headerHeight + index * rowHeight;

    const homeName = escapeXml(match.teams.home.name);
    const awayName = escapeXml(match.teams.away.name);
    const leagueName = escapeXml(match.leagueName);

    const time = formatTime(
      new Date(match.fixture.date)
    );

    svg += `
      <rect x="25" y="${y}"
        width="950" height="110"
        rx="18"
        fill="#16365D"
        stroke="#284B75"
        stroke-width="2"/>

      <text x="500" y="${y + 28}"
        text-anchor="middle"
        font-family="Arial"
        font-size="17"
        font-weight="bold"
        fill="#36D879">${leagueName}</text>

      <text x="500" y="${y + 72}"
        text-anchor="middle"
        font-family="Arial"
        font-size="24"
        font-weight="bold"
        fill="#FFFFFF">VS</text>

      <text x="180" y="${y + 75}"
        text-anchor="middle"
        font-family="Arial"
        font-size="22"
        font-weight="bold"
        fill="#FFFFFF">${homeName}</text>

      <text x="820" y="${y + 75}"
        text-anchor="middle"
        font-family="Arial"
        font-size="22"
        font-weight="bold"
        fill="#FFFFFF">${awayName}</text>

      <text x="500" y="${y + 100}"
        text-anchor="middle"
        font-family="Arial"
        font-size="20"
        fill="#FFD54A">${time}</text>
    `;

    if (logos[index].home) {
      svg += `
        <image x="45" y="${y + 38}"
          width="65" height="65"
          href="data:image/png;base64,${logos[index].home}"
          preserveAspectRatio="xMidYMid meet"/>
      `;
    }

    if (logos[index].away) {
      svg += `
        <image x="890" y="${y + 38}"
          width="65" height="65"
          href="data:image/png;base64,${logos[index].away}"
          preserveAspectRatio="xMidYMid meet"/>
      `;
    }
  });

  svg += `
    <text x="500" y="${height - 45}"
      text-anchor="middle"
      font-family="Arial"
      font-size="22"
      font-weight="bold"
      fill="#36D879">TELEGRAM: @FutbolVaqti12</text>

    <text x="500" y="${height - 15}"
      text-anchor="middle"
      font-family="Arial"
      font-size="16"
      fill="#AFC6E8">Sahifa ${pageNumber}/${totalPages}</text>

  </svg>`;

  return sharp(Buffer.from(svg))
    .png()
    .toBuffer();
}

// Telegram kanalga rasm yuborish
async function sendPhoto(buffer, caption) {
  const form = new FormData();

  form.append("chat_id", CHANNEL);
  form.append("caption", caption);

  form.append(
    "photo",
    new Blob([buffer], {
      type: "image/png"
    }),
    "futbol-vaqti.png"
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
      `Telegram xatosi: ${JSON.stringify(result)}`
    );
  }
}

// Telegram kanalga matn yuborish
async function sendMessage(text) {
  const response = await fetch(
    `https://api.telegram.org/bot${BOT_TOKEN}/sendMessage`,
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json"
      },
      body: JSON.stringify({
        chat_id: CHANNEL,
        text
      })
    }
  );

  const result = await response.json();

  if (!result.ok) {
    throw new Error(
      `Telegram xatosi: ${JSON.stringify(result)}`
    );
  }
}

// Asosiy bot
async function main() {
  if (!BOT_TOKEN || !CHANNEL || !API_KEY) {
    throw new Error(
      "Telegram yoki Football API secret topilmadi!"
    );
  }

  const window = getTimeWindow();

  console.log(
    `O'yinlar oralig'i: ${window.startDate} 07:00 dan ${window.endDate} 07:00 gacha`
  );

  console.log(`API mavsumi: ${SEASON}`);

  let allMatches = [];

  for (const league of LEAGUES) {
    console.log(
      `Tekshirilmoqda: ${league.name}`
    );

    const fixtures = await getFixtures(
      league,
      window.startDate,
      window.endDate
    );

    allMatches.push(...fixtures);
  }

  // Faqat belgilangan 24 soatlik vaqt oralig'i
  allMatches = allMatches.filter((match) => {
    const kickoff = new Date(match.fixture.date);

    return (
      kickoff >= window.startTime &&
      kickoff < window.endTime
    );
  });

  // O'yinlarni vaqt bo'yicha saralash
  allMatches.sort(
    (a, b) =>
      new Date(a.fixture.date) -
      new Date(b.fixture.date)
  );

  console.log(
    `Jami o'yinlar: ${allMatches.length}`
  );

  if (allMatches.length === 0) {
    await sendMessage(
      `⚽ FUTBOL VAQTI\n\n` +
      `${window.startDate} 07:00 dan ` +
      `${window.endDate} 07:00 gacha ` +
      `tanlangan ligalarda o'yin topilmadi.`
    );

    return;
  }

  // Bir posterda 10 ta o'yin
  const pageSize = 10;

  const totalPages = Math.ceil(
    allMatches.length / pageSize
  );

  for (let i = 0; i < totalPages; i++) {
    const pageMatches = allMatches.slice(
      i * pageSize,
      (i + 1) * pageSize
    );

    const poster = await createPoster(
      pageMatches,
      i + 1,
      totalPages,
      window.startDate
    );

    const caption =
      `⚽ FUTBOL VAQTI — BUGUNGI O'YINLAR\n` +
      `📅 ${window.startDate} 07:00 — ${window.endDate} 07:00\n` +
      `🌍 Toshkent vaqti\n` +
      `📋 ${i + 1}-sahifa / ${totalPages}`;

    await sendPhoto(poster, caption);
  }

  console.log(
    "Posterlar Telegram kanalga yuborildi!"
  );
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
