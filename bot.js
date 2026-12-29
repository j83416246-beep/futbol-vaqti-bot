
const sharp = require("sharp");

const BOT_TOKEN = process.env.TELEGRAM_BOT_TOKEN;
const CHANNEL = process.env.TELEGRAM_CHANNEL;
const API_KEY = process.env.FOOTBALL_API_KEY;

const API_URL = "https://v3.football.api-sports.io/fixtures";
const TIMEZONE = "Asia/Tashkent";

// Faqat shu 8 ta liga
const LEAGUES = {
  39: "ANGLIYA PREMIER LEAGUE",
  140: "ISPANIYA LA LIGA",
  135: "ITALIYA SERIE A",
  78: "GERMANIYA BUNDESLIGA",
  253: "AQSH MLS",
  307: "SAUDIYA PRO LIGA",
  61: "FRANSIYA LIGUE 1",
  203: "TURKIYA SUPER LIG",
};

const WIDTH = 1000;
const MATCHES_PER_IMAGE = 12;

function escapeXml(text) {
  return String(text || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

function getToday() {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: TIMEZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(new Date());

  const values = {};
  for (const part of parts) {
    values[part.type] = part.value;
  }

  return `${values.year}-${values.month}-${values.day}`;
}

function formatDate(date) {
  return new Date(date + "T12:00:00").toLocaleDateString("uz-UZ", {
    timeZone: TIMEZONE,
    day: "numeric",
    month: "long",
    year: "numeric",
  });
}

function formatTime(date) {
  return new Intl.DateTimeFormat("uz-UZ", {
    timeZone: TIMEZONE,
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(new Date(date));
}

async function getFixtures() {
  const date = getToday();

  const response = await fetch(
    `${API_URL}?date=${date}&timezone=${TIMEZONE}`,
    {
      headers: {
        "x-apisports-key": API_KEY,
      },
    }
  );

  if (!response.ok) {
    throw new Error(`API xatosi: ${response.status}`);
  }

  const data = await response.json();

  if (data.errors && Object.keys(data.errors).length > 0) {
    throw new Error(JSON.stringify(data.errors));
  }

  const fixtures = data.response || [];

  return fixtures
    .filter((match) => LEAGUES[match.league.id])
    .sort((a, b) => new Date(a.fixture.date) - new Date(b.fixture.date));
}

async function getLogoBase64(url) {
  if (!url) return "";

  try {
    const response = await fetch(url);

    if (!response.ok) return "";

    const buffer = Buffer.from(await response.arrayBuffer());
    const contentType = response.headers.get("content-type") || "image/png";

    return `data:${contentType};base64,${buffer.toString("base64")}`;
  } catch (error) {
    return "";
  }
}

function createPoster(matches, page, totalPages, date, logos) {
  const rowHeight = 145;
  const headerHeight = 250;
  const footerHeight = 100;
  const height = headerHeight + matches.length * rowHeight + footerHeight;

  let rows = "";

  matches.forEach((match, index) => {
    const y = headerHeight + index * rowHeight;
    const home = escapeXml(match.teams.home.name);
    const away = escapeXml(match.teams.away.name);
    const league = escapeXml(LEAGUES[match.league.id]);
    const time = formatTime(match.fixture.date);

    const homeLogo = logos[match.teams.home.id] || "";
    const awayLogo = logos[match.teams.away.id] || "";

    rows += `
      <rect x="40" y="${y}" width="920" height="125" rx="22"
        fill="#14233D" stroke="#263B5C" stroke-width="2"/>

      <text x="70" y="${y + 30}" font-size="17"
        fill="#58D68D" font-weight="bold">${league}</text>

      <image x="75" y="${y + 45}" width="65" height="65"
        href="${homeLogo}" preserveAspectRatio="xMidYMid meet"/>

      <text x="160" y="${y + 82}" font-size="25"
        fill="#FFFFFF" font-weight="bold">${home}</text>

      <text x="500" y="${y + 80}" text-anchor="middle"
        font-size="27" fill="#FFD166" font-weight="bold">${time}</text>

      <image x="590" y="${y + 45}" width="65" height="65"
        href="${awayLogo}" preserveAspectRatio="xMidYMid meet"/>

      <text x="675" y="${y + 82}" font-size="25"
        fill="#FFFFFF" font-weight="bold">${away}</text>
    `;
  });

  return `
  <svg width="${WIDTH}" height="${height}" xmlns="http://www.w3.org/2000/svg">
    <defs>
      <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0%" stop-color="#071426"/>
        <stop offset="100%" stop-color="#102D4D"/>
      </linearGradient>
    </defs>

    <rect width="100%" height="100%" fill="url(#bg)"/>

    <text x="500" y="75" text-anchor="middle"
      font-size="48" font-weight="bold" fill="#FFFFFF">
      FUTBOL VAQTI
    </text>

    <text x="500" y="135" text-anchor="middle"
      font-size="38" font-weight="bold" fill="#58D68D">
      BUGUNGI O'YINLAR
    </text>

    <text x="500" y="185" text-anchor="middle"
      font-size="27" fill="#FFD166">
      ${escapeXml(formatDate(date))}
    </text>

    <text x="500" y="220" text-anchor="middle"
      font-size="20" fill="#D6E4F0">
      Toshkent vaqti • ${page}/${totalPages}
    </text>

    ${rows}

    <text x="500" y="${height - 35}" text-anchor="middle"
      font-size="22" fill="#58D68D" font-weight="bold">
      @FutbolVaqti12
    </text>
  </svg>`;
}

async function sendPhoto(buffer, caption) {
  const form = new FormData();

  form.append("chat_id", CHANNEL);
  form.append("photo", new Blob([buffer], { type: "image/png" }));
  form.append("caption", caption);

  const response = await fetch(
    `https://api.telegram.org/bot${BOT_TOKEN}/sendPhoto`,
    {
      method: "POST",
      body: form,
    }
  );

  const result = await response.json();

  if (!result.ok) {
    throw new Error(`Telegram xatosi: ${result.description}`);
  }
}

async function sendMessage(text) {
  const response = await fetch(
    `https://api.telegram.org/bot${BOT_TOKEN}/sendMessage`,
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        chat_id: CHANNEL,
        text,
      }),
    }
  );

  const result = await response.json();

  if (!result.ok) {
    throw new Error(`Telegram xatosi: ${result.description}`);
  }
}

async function main() {
  if (!BOT_TOKEN || !CHANNEL || !API_KEY) {
    throw new Error("GitHub Secrets ichida kerakli kalitlar topilmadi.");
  }

  console.log("Bugungi futbol o'yinlari olinmoqda...");

  const date = getToday();
  const matches = await getFixtures();

  console.log(`Topilgan o'yinlar: ${matches.length}`);

  if (matches.length === 0) {
    await sendMessage(
      `⚽ ${formatDate(date)}\n\n` +
      "Bugun tanlangan 8 ta ligada o'yin topilmadi.\n\n" +
      "@FutbolVaqti12"
    );

    console.log("Bugun o'yin yo'q. Xabar yuborildi.");
    return;
  }

  const logos = {};

  for (const match of matches) {
    if (!logos[match.teams.home.id]) {
      logos[match.teams.home.id] = await getLogoBase64(
        match.teams.home.logo
      );
    }

    if (!logos[match.teams.away.id]) {
      logos[match.teams.away.id] = await getLogoBase64(
        match.teams.away.logo
      );
    }
  }

  const totalPages = Math.ceil(matches.length / MATCHES_PER_IMAGE);

  for (let page = 0; page < totalPages; page++) {
    const start = page * MATCHES_PER_IMAGE;
    const pageMatches = matches.slice(
      start,
      start + MATCHES_PER_IMAGE
    );

    const svg = createPoster(
      pageMatches,
      page + 1,
      totalPages,
      date,
      logos
    );

    const imageBuffer = await sharp(Buffer.from(svg))
      .png()
      .toBuffer();

    const caption =
      page === 0
        ? `⚽ BUGUNGI FUTBOL UCHRASHUVLARI\n\n` +
          `📅 ${formatDate(date)}\n` +
          `🏆 Tanlangan 8 ta liga\n` +
          `🕘 Toshkent vaqti\n\n` +
          `📲 @FutbolVaqti12`
        : `⚽ Bugungi o'yinlar — ${page + 1}/${totalPages}\n@FutbolVaqti12`;

    await sendPhoto(imageBuffer, caption);

    console.log(`${page + 1}/${totalPages} poster yuborildi.`);
  }

  console.log("Barcha posterlar Telegram kanalga yuborildi!");
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
