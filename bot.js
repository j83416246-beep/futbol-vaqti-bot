
const fs = require("fs");
const sharp = require("sharp");

const TOKEN = process.env.TELEGRAM_BOT_TOKEN;
const CHANNEL = process.env.TELEGRAM_CHANNEL;
const FOOTBALL_API_KEY = process.env.FOOTBALL_API_KEY;

const STATE_FILE = "posted.json";
const TIMEZONE = "Asia/Tashkent";

function getToday() {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: TIMEZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit"
  }).format(new Date());
}

function escapeXml(text = "") {
  return String(text)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

async function getFixtures() {
  const date = getToday();

  const response = await fetch(
    `https://v3.football.api-sports.io/fixtures?date=${date}&timezone=${TIMEZONE}`,
    {
      headers: {
        "x-apisports-key": FOOTBALL_API_KEY
      }
    }
  );

  if (!response.ok) {
    throw new Error("API-Football xatosi: " + await response.text());
  }

  const data = await response.json();

  if (data.errors && Object.keys(data.errors).length > 0) {
    throw new Error(JSON.stringify(data.errors));
  }

  return data.response || [];
}

function formatTime(date) {
  return new Intl.DateTimeFormat("uz-UZ", {
    timeZone: TIMEZONE,
    hour: "2-digit",
    minute: "2-digit"
  }).format(new Date(date));
}

function createSvg(fixtures) {
  const matches = fixtures.slice(0, 10);

  const rows = matches.map((match, index) => {
    const y = 270 + index * 105;

    const home = escapeXml(match.teams.home.name);
    const away = escapeXml(match.teams.away.name);
    const league = escapeXml(match.league.name);
    const time = formatTime(match.fixture.date);

    return `
      <rect x="45" y="${y}" width="910" height="90"
        rx="18" fill="#172638"/>

      <text x="75" y="${y + 30}" font-size="17"
        fill="#8FA8C0">${league}</text>

      <text x="75" y="${y + 65}" font-size="23"
        font-weight="bold" fill="#FFFFFF">${home}</text>

      <text x="700" y="${y + 65}" font-size="23"
        font-weight="bold" fill="#FFFFFF">${away}</text>

      <text x="500" y="${y + 60}" font-size="24"
        font-weight="bold" fill="#FFD700"
        text-anchor="middle">${time}</text>
    `;
  }).join("");

  const height = Math.max(700, 300 + matches.length * 105);

  return `
  <svg xmlns="http://www.w3.org/2000/svg"
       width="1000" height="${height}">
    <defs>
      <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0%" stop-color="#061626"/>
        <stop offset="100%" stop-color="#123D32"/>
      </linearGradient>
    </defs>

    <rect width="100%" height="100%" fill="url(#bg)"/>

    <text x="500" y="85" text-anchor="middle"
      font-size="45" font-weight="bold"
      fill="#FFFFFF">⚽ FUTBOL VAQTI</text>

    <text x="500" y="145" text-anchor="middle"
      font-size="30" font-weight="bold"
      fill="#FFD700">BUGUNGI FUTBOL O'YINLARI</text>

    <text x="500" y="200" text-anchor="middle"
      font-size="22" fill="#D5E5F2">${getToday()}</text>

    ${rows}

    <text x="500" y="${height - 35}" text-anchor="middle"
      font-size="20" font-weight="bold"
      fill="#FFFFFF">ENG MUHIM FUTBOL UCHRASHUVLARI</text>
  </svg>
  `;
}

async function sendPhoto(buffer, caption) {
  const form = new FormData();

  form.append("chat_id", CHANNEL);
  form.append("caption", caption);
  form.append(
    "photo",
    new Blob([buffer], { type: "image/png" }),
    "fixtures.png"
  );

  const response = await fetch(
    `https://api.telegram.org/bot${TOKEN}/sendPhoto`,
    {
      method: "POST",
      body: form
    }
  );

  const result = await response.json();

  if (!result.ok) {
    throw new Error("Telegram xatosi: " + JSON.stringify(result));
  }
}

async function main() {
  if (!TOKEN || !CHANNEL || !FOOTBALL_API_KEY) {
    throw new Error("GitHub Secrets sozlamalarini tekshiring!");
  }

  const fixtures = await getFixtures();

  if (fixtures.length === 0) {
    console.log("Bugun futbol o'yinlari topilmadi.");
    return;
  }

  const svg = createSvg(fixtures);

  const imageBuffer = await sharp(Buffer.from(svg))
    .png()
    .toBuffer();

  const caption =
    `⚽️ BUGUNGI FUTBOL O'YINLARI\n\n` +
    `📅 ${getToday()}\n` +
    `🏟 Bugungi uchrashuvlar ro'yxati.\n\n` +
    `⚽ FUTBOL VAQTI`;

  await sendPhoto(imageBuffer, caption);

  console.log("Bugungi futbol o'yinlari rasmli post qilindi!");
}

main().catch(error => {
  console.error(error);
  process.exit(1);
});
