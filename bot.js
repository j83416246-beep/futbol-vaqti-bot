
const sharp = require("sharp");

// ================= CONFIG =================

const API_KEY = process.env.API_NINJAS_KEY;
const BOT_TOKEN = process.env.TELEGRAM_BOT_TOKEN;
const CHANNEL = process.env.TELEGRAM_CHANNEL;

const API_URL = "https://api.api-ninjas.com/v1/soccermatches";
const TIMEZONE = "Asia/Tashkent";

const LOGO_API = "https://www.thesportsdb.com/api/v1/json/123/searchteams.php";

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

function getTashkentParts() {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: TIMEZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23"
  }).formatToParts(new Date());

  const values = {};

  for (const part of parts) {
    values[part.type] = part.value;
  }

  return values;
}

function getDateString(date) {
  return date.toISOString().slice(0, 10);
}

function getMatchWindow() {
  const parts = getTashkentParts();

  let year = Number(parts.year);
  let month = Number(parts.month);
  let day = Number(parts.day);
  const hour = Number(parts.hour);

  if (hour < 7) {
    const previousDay = new Date(
      Date.UTC(year, month - 1, day - 1)
    );

    year = previousDay.getUTCFullYear();
    month = previousDay.getUTCMonth() + 1;
    day = previousDay.getUTCDate();
  }

  const localDate =
    `${year}-${String(month).padStart(2, "0")}-` +
    `${String(day).padStart(2, "0")}`;

  // Toshkent 07:00 = UTC 02:00
  const start = new Date(`${localDate}T02:00:00Z`);

  const end = new Date(
    start.getTime() + 24 * 60 * 60 * 1000
  );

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

// ================= API MATCHES =================

async function getMatches(league, date) {
  const url =
    `${API_URL}?league=${encodeURIComponent(league)}` +
    `&date=${encodeURIComponent(date)}`;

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

  const data = await response.json();

  if (!Array.isArray(data)) {
    throw new Error(`${league}: API noto'g'ri ma'lumot qaytardi`);
  }

  return data;
}

async function getLeagueMatches(league) {
  const { start, end, localDate } = getMatchWindow();

  const dates = [];

  for (let offset = -1; offset <= 1; offset++) {
    const date = new Date(`${localDate}T12:00:00Z`);

    date.setUTCDate(date.getUTCDate() + offset);

    dates.push(getDateString(date));
  }

  const allMatches = [];

  for (const date of dates) {
    const matches = await getMatches(league.code, date);

    allMatches.push(...matches);

    await new Promise(resolve => setTimeout(resolve, 500));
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
        String(match.status || "").toLowerCase()
      );
    })
    .sort((a, b) => {
      return new Date(a.start_time) - new Date(b.start_time);
    });
}

// ================= TEAM LOGOS =================

const logoCache = new Map();

function getTeamName(team) {
  if (typeof team === "string") {
    return team;
  }

  return team?.name || team?.abbreviation || "Football Club";
}

function normalizeTeamName(name) {
  return String(name || "")
    .toLowerCase()
    .replace(/[^a-z0-9]/g, "");
}

async function getTeamLogo(team) {
  const teamName = getTeamName(team);
  const cacheKey = normalizeTeamName(teamName);

  if (logoCache.has(cacheKey)) {
    return logoCache.get(cacheKey);
  }

  try {
    const query = encodeURIComponent(teamName);

    const url = `${LOGO_API}?t=${query}`;

    console.log(`🔍 Logotip qidirilmoqda: ${teamName}`);

    const response = await fetch(url);

    if (!response.ok) {
      console.log(
        `Logo API xatosi (${teamName}): ${response.status}`
      );

      logoCache.set(cacheKey, null);

      return null;
    }

    const data = await response.json();

    const teams = data.teams || [];

    if (teams.length === 0) {
      console.log(`❌ Logotip topilmadi: ${teamName}`);

      logoCache.set(cacheKey, null);

      return null;
    }

    const normalizedName = normalizeTeamName(teamName);

    const selectedTeam =
      teams.find(item => {
        return normalizeTeamName(item.strTeam) === normalizedName;
      }) || teams[0];

    const imageUrl =
      selectedTeam.strBadge ||
      selectedTeam.strTeamBadge ||
      selectedTeam.strTeamLogo;

    if (!imageUrl) {
      console.log(`❌ Badge mavjud emas: ${teamName}`);

      logoCache.set(cacheKey, null);

      return null;
    }

    const imageResponse = await fetch(imageUrl);

    if (!imageResponse.ok) {
      console.log(`Logo rasm yuklanmadi: ${teamName}`);

      logoCache.set(cacheKey, null);

      return null;
    }

    const imageBuffer = Buffer.from(
      await imageResponse.arrayBuffer()
    );

    const logo = await sharp(imageBuffer)
      .resize(68, 68, {
        fit: "contain",
        background: {
          r: 255,
          g: 255,
          b: 255,
          alpha: 0
        }
      })
      .png()
      .toBuffer();

    logoCache.set(cacheKey, logo);

    console.log(`✅ Logotip olindi: ${teamName}`);

    return logo;

  } catch (error) {
    console.log(
      `Logo xatosi (${teamName}): ${error.message}`
    );

    logoCache.set(cacheKey, null);

    return null;
  }
}

// ================= SVG HELPERS =================

function escapeXml(text) {
  return String(text || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

// ================= POSTER DESIGN =================

function createPosterSvg(league, matches, page, totalPages) {
  const width = 1080;
  const height = 1450;

  const { start } = getMatchWindow();

  let content = "";

  matches.forEach((match, index) => {
    const y = 310 + index * 96;

    const home = escapeXml(getTeamName(match.home_team));
    const away = escapeXml(getTeamName(match.away_team));

    const homeAbbr = escapeXml(
      match.home_team?.abbreviation || "HOME"
    );

    const awayAbbr = escapeXml(
      match.away_team?.abbreviation || "AWAY"
    );

    const time = formatTime(match.start_time);

    content += `
      <rect x="55" y="${y}" width="970" height="82"
        rx="18" fill="#17243b"
        stroke="#293c5c" stroke-width="2"/>

      <rect x="75" y="${y + 12}" width="68" height="58"
        rx="12" fill="#263d60"/>

      <text x="109" y="${y + 49}" text-anchor="middle"
        font-size="20" font-weight="bold" fill="#ffffff">
        ${homeAbbr}
      </text>

      <text x="165" y="${y + 34}" font-size="25"
        font-weight="bold" fill="#ffffff">
        ${home}
      </text>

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

    <rect width="${width}" height="${height}" fill="url(#bg)"/>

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
      ${formatDate(start)}
    </text>

    <rect x="55" y="280" width="970" height="4"
      rx="2" fill="#263c5d"/>

    ${content}

    <text x="540" y="1315" text-anchor="middle"
      font-size="25" font-weight="bold" fill="#22d3ee">
      FUTBOL YANGILIKLARI VA O'YINLAR
    </text>

    <text x="540" y="1360" text-anchor="middle"
      font-size="20" fill="#94a3b8">
      @FutbolVaqti12
    </text>

    <text x="540" y="1405" text-anchor="middle"
      font-size="17" fill="#64748b">
      ${page} / ${totalPages}
    </text>

  </svg>
  `;
}

// ================= CREATE POSTER WITH LOGOS =================

async function createPoster(league, matches, page, totalPages) {
  const svg = createPosterSvg(
    league,
    matches,
    page,
    totalPages
  );

  const basePoster = await sharp(Buffer.from(svg))
    .png()
    .toBuffer();

  const logoLayers = [];

  for (let index = 0; index < matches.length; index++) {
    const match = matches[index];

    const homeLogo = await getTeamLogo(match.home_team);
    const awayLogo = await getTeamLogo(match.away_team);

    const y = 310 + index * 96 + 7;

    // Home logotip
    if (homeLogo) {
      logoLayers.push({
        input: homeLogo,
        left: 75,
        top: y
      });
    }

    // Away logotip
    if (awayLogo) {
      logoLayers.push({
        input: awayLogo,
        left: 905,
        top: y
      });
    }
  }

  if (logoLayers.length === 0) {
    console.log("⚠️ Bu posterda logotip topilmadi.");

    return basePoster;
  }

  console.log(
    `🖼 Posterga ${logoLayers.length} ta logotip joylanmoqda.`
  );

  return await sharp(basePoster)
    .composite(logoLayers)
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

  console.log("✅ Poster kanalga yuborildi!");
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

      const totalPages = Math.ceil(
        matches.length / pageSize
      );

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

        await new Promise(resolve =>
          setTimeout(resolve, 2000)
        );
      }

    } catch (error) {
      console.error(
        `${league.name} xatosi:`,
        error.message
      );
    }

    await new Promise(resolve =>
      setTimeout(resolve, 1500)
    );
  }

  console.log("\nBarcha ligalar tekshirildi.");

  console.log(
    "Jami topilgan o'yinlar:",
    totalMatches
  );
}

main().catch(error => {
  console.error("BOT XATOSI:", error);

  process.exit(1);
});
