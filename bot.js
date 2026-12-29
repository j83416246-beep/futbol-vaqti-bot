
const sharp = require("sharp");

// ================= CONFIG =================

const API_KEY = process.env.API_NINJAS_KEY;
const BOT_TOKEN = process.env.TELEGRAM_BOT_TOKEN;
const CHANNEL = process.env.TELEGRAM_CHANNEL;

const API_URL = "https://api.api-ninjas.com/v1/soccermatches";
const TIMEZONE = "Asia/Tashkent";

const LOGO_API =
  "https://www.thesportsdb.com/api/v1/json/123/searchteams.php";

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

// ================= FOOTBALL API =================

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

    const response = await fetch(
      `${LOGO_API}?t=${query}`
    );

    if (!response.ok) {
      console.log(`Logo API xatosi: ${teamName}`);
      logoCache.set(cacheKey, null);
      return null;
    }

    const data = await response.json();
    const teams = data.teams || [];

    if (!teams.length) {
      console.log(`Logo topilmadi: ${teamName}`);
      logoCache.set(cacheKey, null);
      return null;
    }

    const normalizedName = normalizeTeamName(teamName);

    const selectedTeam =
      teams.find(item =>
        normalizeTeamName(item.strTeam) === normalizedName
      ) || teams[0];

    const imageUrl =
      selectedTeam.strBadge ||
      selectedTeam.strTeamBadge ||
      selectedTeam.strTeamLogo;

    if (!imageUrl) {
      logoCache.set(cacheKey, null);
      return null;
    }

    const imageResponse = await fetch(imageUrl);

    if (!imageResponse.ok) {
      logoCache.set(cacheKey, null);
      return null;
    }

    const imageBuffer = Buffer.from(
      await imageResponse.arrayBuffer()
    );

    const logo = await sharp(imageBuffer)
      .resize(76, 76, {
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

    console.log(`LOGO OLINDI: ${teamName}`);

    return logo;

  } catch (error) {
    console.log(`Logo xatosi (${teamName}): ${error.message}`);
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
  const height = 1350;

  const { start } = getMatchWindow();

  const rowStart = 300;
  const rowHeight = 112;
  const rowGap = 10;

  let content = "";

  matches.forEach((match, index) => {
    const y = rowStart + index * (rowHeight + rowGap);

    const home = escapeXml(getTeamName(match.home_team));
    const away = escapeXml(getTeamName(match.away_team));

    const time = formatTime(match.start_time);

    content += `
      <rect x="48" y="${y}" width="984" height="${rowHeight}"
        rx="22" fill="#14243c"
        stroke="#284363" stroke-width="2"/>

      <rect x="48" y="${y}" width="7" height="${rowHeight}"
        rx="3" fill="#06b6d4"/>

      <text x="540" y="${y + 34}" text-anchor="middle"
        font-size="17" font-weight="bold"
        fill="#8ca5c7" letter-spacing="2">
        MATCH ${String(index + 1).padStart(2, "0")}
      </text>

      <text x="185" y="${y + 70}"
        font-size="25" font-weight="bold"
        fill="#ffffff">
        ${home}
      </text>

      <text x="185" y="${y + 96}"
        font-size="16" fill="#8ca5c7">
        HOME
      </text>

      <rect x="455" y="${y + 46}" width="170" height="48"
        rx="15" fill="#092039"
        stroke="#167aab" stroke-width="2"/>

      <text x="540" y="${y + 78}" text-anchor="middle"
        font-size="27" font-weight="bold"
        fill="#22d3ee">
        ${time}
      </text>

      <text x="895" y="${y + 70}"
        text-anchor="end"
        font-size="25" font-weight="bold"
        fill="#ffffff">
        ${away}
      </text>

      <text x="895" y="${y + 96}"
        text-anchor="end"
        font-size="16" fill="#8ca5c7">
        AWAY
      </text>
    `;
  });

  return `
  <svg width="${width}" height="${height}"
    xmlns="http://www.w3.org/2000/svg">

    <defs>
      <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0%" stop-color="#050d1b"/>
        <stop offset="50%" stop-color="#0b1930"/>
        <stop offset="100%" stop-color="#101f3c"/>
      </linearGradient>

      <linearGradient id="accent">
        <stop offset="0%" stop-color="#06b6d4"/>
        <stop offset="100%" stop-color="#2563eb"/>
      </linearGradient>

      <linearGradient id="header">
        <stop offset="0%" stop-color="#102c4a"/>
        <stop offset="100%" stop-color="#101d38"/>
      </linearGradient>
    </defs>

    <rect width="${width}" height="${height}" fill="url(#bg)"/>

    <circle cx="950" cy="130" r="250"
      fill="#0e7490" opacity="0.12"/>

    <circle cx="80" cy="1120" r="250"
      fill="#1d4ed8" opacity="0.10"/>

    <rect x="48" y="45" width="984" height="9"
      rx="5" fill="url(#accent)"/>

    <rect x="48" y="85" width="984" height="165"
      rx="28" fill="url(#header)"
      stroke="#263f60" stroke-width="2"/>

    <text x="540" y="135" text-anchor="middle"
      font-size="27" font-weight="bold"
      fill="#22d3ee" letter-spacing="8">
      FUTBOL VAQTI
    </text>

    <text x="540" y="195" text-anchor="middle"
      font-size="47" font-weight="bold"
      fill="#ffffff">
      ${escapeXml(league.name)}
    </text>

    <text x="540" y="230" text-anchor="middle"
      font-size="20" fill="#9bb0cc">
      ${formatDate(start)} • MATCHDAY
    </text>

    <rect x="48" y="270" width="984" height="3"
      rx="2" fill="#294365"/>

    ${content}

    <rect x="48" y="1210" width="984" height="2"
      fill="#294365"/>

    <text x="540" y="1260" text-anchor="middle"
      font-size="25" font-weight="bold"
      fill="#22d3ee">
      FUTBOL YANGILIKLARI VA O'YINLAR
    </text>

    <text x="540" y="1300" text-anchor="middle"
      font-size="20" fill="#94a3b8">
      @FutbolVaqti12
    </text>

    <text x="540" y="1330" text-anchor="middle"
      font-size="15" fill="#64748b">
      ${page} / ${totalPages}
    </text>

  </svg>
  `;
}

// ================= CREATE POSTER =================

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

  const rowStart = 300;
  const rowHeight = 112;
  const rowGap = 10;

  for (let index = 0; index < matches.length; index++) {
    const match = matches[index];

    const [homeLogo, awayLogo] = await Promise.all([
      getTeamLogo(match.home_team),
      getTeamLogo(match.away_team)
    ]);

    const y = rowStart + index * (rowHeight + rowGap);

    if (homeLogo) {
      logoLayers.push({
        input: homeLogo,
        left: 85,
        top: y + 18
      });
    }

    if (awayLogo) {
      logoLayers.push({
        input: awayLogo,
        left: 920,
        top: y + 18
      });
    }
  }

  console.log(
    `Poster logotiplari: ${logoLayers.length} ta`
  );

  if (!logoLayers.length) {
    return basePoster;
  }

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
      "Telegram xatosi: " + JSON.stringify(result)
    );
  }

  console.log("POSTER TELEGRAMGA YUBORILDI!");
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

      const pageSize = 8;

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

  console.log("\nBARCHA LIGALAR TEKSHIRILDI.");
  console.log("Jami topilgan o'yinlar:", totalMatches);
}

main().catch(error => {
  console.error("BOT XATOSI:", error);
  process.exit(1);
});
