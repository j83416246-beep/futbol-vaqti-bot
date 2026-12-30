const sharp = require("sharp");
const fs = require("fs");

const API_KEY = process.env.API_NINJAS_KEY;
const FOOTBALL_API_KEY = process.env.FOOTBALL_API_KEY;
const BOT_TOKEN = process.env.TELEGRAM_BOT_TOKEN;
const CHANNEL = process.env.TELEGRAM_CHANNEL;

const API_URL = "https://api.api-ninjas.com/v1/soccermatches";
const FOOTBALL_API_URL = "https://v3.football.api-sports.io";
const LOGO_API = "https://www.thesportsdb.com/api/v1/json/123/searchteams.php";

const TIMEZONE = "Asia/Tashkent";
const STATE_FILE = "state.json";

const LEAGUES = [
  { name: "PREMIER LEAGUE", code: "epl" },
  { name: "LA LIGA", code: "laliga" },
  { name: "SERIE A", code: "seriea" },
  { name: "BUNDESLIGA", code: "bundesliga" },
  { name: "MLS", code: "mls" },
  { name: "SAUDI PRO LEAGUE", code: "saudiproleague" },
  { name: "LIGUE 1", code: "ligue1" },
  { name: "TURKISH SUPER LIG", code: "superlig" }
];

const BIG_TEAMS = [
  "barcelona", "real madrid", "atletico madrid",
  "manchester city", "liverpool", "manchester united",
  "bayern munich", "paris saint germain", "psg",
  "chelsea", "juventus", "inter milan",
  "internazionale", "ac milan", "arsenal",
  "besiktas", "beşiktaş"
];

// ================= STATE =================

function loadState() {
  try {
    if (fs.existsSync(STATE_FILE)) {
      return JSON.parse(fs.readFileSync(STATE_FILE, "utf8"));
    }
  } catch (error) {
    console.log("State xatosi:", error.message);
  }

  return {
    sentBigMatches: [],
    sentCombinedWindows: [],
    sentScheduleWindows: []
  };
}

let state = loadState();

if (!Array.isArray(state.sentScheduleWindows)) {
  state.sentScheduleWindows = [];
}

function saveState() {
  fs.writeFileSync(STATE_FILE, JSON.stringify(state, null, 2));
}

// ================= VAQT =================

function getWindow() {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: TIMEZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23"
  }).formatToParts(new Date());

  const p = {};

  for (const part of parts) {
    p[part.type] = part.value;
  }

  let year = Number(p.year);
  let month = Number(p.month);
  let day = Number(p.day);

  if (Number(p.hour) < 7) {
    const previous = new Date(Date.UTC(year, month - 1, day - 1));

    year = previous.getUTCFullYear();
    month = previous.getUTCMonth() + 1;
    day = previous.getUTCDate();
  }

  const localDate =
    `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;

  const start = new Date(`${localDate}T02:00:00Z`);
  const end = new Date(start.getTime() + 86400000);

  return { start, end, localDate };
}

function dateString(date) {
  return date.toISOString().slice(0, 10);
}

function formatTime(date) {
  return new Date(date).toLocaleTimeString("uz-UZ", {
    timeZone: TIMEZONE,
    hour: "2-digit",
    minute: "2-digit"
  });
}

function formatDate(date) {
  return new Date(date).toLocaleDateString("uz-UZ", {
    timeZone: TIMEZONE,
    day: "2-digit",
    month: "2-digit",
    year: "numeric"
  });
}

// ================= API NINJAS =================

async function getMatches(league, date) {
  const response = await fetch(
    `${API_URL}?league=${encodeURIComponent(league)}&date=${encodeURIComponent(date)}`,
    {
      headers: {
        "X-Api-Key": API_KEY
      }
    }
  );

  if (!response.ok) {
    throw new Error(`${league}: ${response.status} ${await response.text()}`);
  }

  const data = await response.json();

  if (!Array.isArray(data)) {
    throw new Error(`${league}: API noto'g'ri javob berdi`);
  }

  return data;
}

async function getLeagueMatches(league, window) {
  const dates = [
    dateString(window.start),
    dateString(window.end)
  ];

  const all = [];

  for (const date of dates) {
    all.push(...await getMatches(league.code, date));

    await new Promise(resolve => setTimeout(resolve, 500));
  }

  const unique = new Map();

  for (const match of all) {
    if (!match.game_id || !match.start_time) continue;

    const time = new Date(match.start_time);

    if (time >= window.start && time < window.end) {
      unique.set(String(match.game_id), {
        ...match,
        league_name: league.name
      });
    }
  }

  return [...unique.values()].sort(
    (a, b) => new Date(a.start_time) - new Date(b.start_time)
  );
}

// ================= JAMOALAR =================

function teamName(team) {
  if (typeof team === "string") return team;

  return team?.name || team?.abbreviation || "Noma'lum jamoa";
}

function normalize(value) {
  return String(value || "")
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]/g, "");
}

function normalizeTeam(value) {
  let name = normalize(value);

  const aliases = {
    "psg": "parissaintgermain",
    "parissg": "parissaintgermain",
    "manutd": "manchesterunited",
    "manunited": "manchesterunited",
    "manchesterutd": "manchesterunited",
    "inter": "intermilan",
    "internazionale": "intermilan",
    "acmilan": "acmilan",
    "atleticomadrid": "atleticomadrid",
    "bayern": "bayernmunich",
    "besiktas": "besiktas"
  };

  if (aliases[name]) name = aliases[name];

  name = name
    .replace(/^fc/, "")
    .replace(/fc$/, "")
    .replace(/^afc/, "")
    .replace(/^cf/, "")
    .replace(/^sc/, "")
    .replace(/^club/, "");

  return name;
}

function isBigTeamMatch(match) {
  const home = normalizeTeam(teamName(match.home_team));
  const away = normalizeTeam(teamName(match.away_team));

  return BIG_TEAMS.some(team => {
    const key = normalizeTeam(team);

    return home.includes(key) || away.includes(key);
  });
}

function isFinal(match) {
  return String(match.status || "").toLowerCase() === "final";
}

function isResolved(match) {
  return ["final", "postponed", "canceled"].includes(
    String(match.status || "").toLowerCase()
  );
}

// ================= API-FOOTBALL VOQEALARI =================

const footballFixturesCache = new Map();
const footballEventsCache = new Map();

async function getFootballFixtures(date) {
  if (footballFixturesCache.has(date)) {
    return footballFixturesCache.get(date);
  }

  const response = await fetch(
    `${FOOTBALL_API_URL}/fixtures?date=${encodeURIComponent(date)}&timezone=${encodeURIComponent(TIMEZONE)}`,
    {
      headers: {
        "x-apisports-key": FOOTBALL_API_KEY
      }
    }
  );

  if (!response.ok) {
    throw new Error(`API-Football fixtures xatosi: ${response.status}`);
  }

  const data = await response.json();

  if (data.errors && Object.keys(data.errors).length > 0) {
    throw new Error("API-Football: " + JSON.stringify(data.errors));
  }

  const fixtures = data.response || [];

  footballFixturesCache.set(date, fixtures);

  console.log(`API-Football ${date}: ${fixtures.length} ta fixture`);

  return fixtures;
}

function findFootballFixture(match, fixtures) {
  const ninjasHome = normalizeTeam(teamName(match.home_team));
  const ninjasAway = normalizeTeam(teamName(match.away_team));
  const ninjasTime = new Date(match.start_time).getTime();

  let bestFixture = null;
  let bestDifference = Infinity;

  for (const fixture of fixtures) {
    const apiHome = normalizeTeam(fixture.teams?.home?.name);
    const apiAway = normalizeTeam(fixture.teams?.away?.name);

    const sameOrder =
      ninjasHome === apiHome && ninjasAway === apiAway;

    const reverseOrder =
      ninjasHome === apiAway && ninjasAway === apiHome;

    if (!sameOrder && !reverseOrder) continue;

    const apiTime = new Date(fixture.fixture?.date).getTime();
    const difference = Math.abs(ninjasTime - apiTime);

    // Boshlanish vaqti farqi 3 soatdan oshsa, mos deb olinmaydi.
    if (difference > 3 * 60 * 60 * 1000) continue;

    if (difference < bestDifference) {
      bestDifference = difference;
      bestFixture = fixture;
    }
  }

  return bestFixture;
}

async function getFootballEvents(fixtureId) {
  if (footballEventsCache.has(fixtureId)) {
    return footballEventsCache.get(fixtureId);
  }

  const response = await fetch(
    `${FOOTBALL_API_URL}/fixtures/events?fixture=${fixtureId}`,
    {
      headers: {
        "x-apisports-key": FOOTBALL_API_KEY
      }
    }
  );

  if (!response.ok) {
    throw new Error(`API-Football events xatosi: ${response.status}`);
  }

  const data = await response.json();

  if (data.errors && Object.keys(data.errors).length > 0) {
    throw new Error("API-Football events: " + JSON.stringify(data.errors));
  }

  const events = data.response || [];

  footballEventsCache.set(fixtureId, events);

  return events;
}

function eventMinute(event) {
  const elapsed = event.time?.elapsed ?? "";
  const extra = event.time?.extra;

  return extra
    ? `${elapsed}+${extra}'`
    : `${elapsed}'`;
}

function formatFootballEvents(events) {
  const lines = [];

  for (const event of events) {
    const type = String(event.type || "").toLowerCase();
    const detail = String(event.detail || "").toLowerCase();
    const player = event.player?.name || "Noma'lum futbolchi";
    const assist = event.assist?.name;
    const team = event.team?.name || "";
    const minute = eventMinute(event);

    if (type === "goal") {
      let text = `⚽ ${minute} ${player}`;

      if (assist && assist !== "null") {
        text += ` (🎯 ${assist})`;
      }

      lines.push(text);
    } else if (type === "card") {
      if (detail.includes("yellow")) {
        lines.push(`🟨 ${minute} ${player}`);
      } else if (detail.includes("red")) {
        lines.push(`🟥 ${minute} ${player}`);
      } else {
        lines.push(`🟨/🟥 ${minute} ${player} — ${event.detail}`);
      }
    } else if (type === "subst") {
      const entering = event.assist?.name || "Noma'lum";

      lines.push(
        `🔄 ${minute} ${player} ➜ ${entering}`
      );
    } else if (type === "var") {
      lines.push(`📺 ${minute} VAR: ${event.detail}`);
    } else if (type === "penalty") {
      lines.push(`⚽ ${minute} Penalti: ${player}`);
    }
  }

  return lines;
}

async function enrichBigMatch(match, window) {
  const date1 = dateString(window.start);
  const date2 = dateString(window.end);

  try {
    const [fixtures1, fixtures2] = await Promise.all([
      getFootballFixtures(date1),
      getFootballFixtures(date2)
    ]);

    const fixtures = [...fixtures1, ...fixtures2];
    const fixture = findFootballFixture(match, fixtures);

    if (!fixture) {
      console.log(
        `API-Football o'yini mos kelmadi: ${teamName(match.home_team)} - ${teamName(match.away_team)}`
      );

      match.eventLines = [];

      return match;
    }

    console.log(
      `API-Football mos o'yin topildi: ${fixture.teams.home.name} - ${fixture.teams.away.name}, ID: ${fixture.fixture.id}`
    );

    const events = await getFootballEvents(fixture.fixture.id);

    match.eventLines = formatFootballEvents(events);

    console.log("Topilgan voqealar:", match.eventLines.length);

    return match;
  } catch (error) {
    console.log("O'yin voqealari xatosi:", error.message);

    match.eventLines = [];

    return match;
  }
}

// ================= LOGOTIPLAR =================

const logoCache = new Map();

// So'rovlar limiti (429) bo'lsa, bir daqiqa kutib qayta urinadi.
async function fetchLogo(url) {
  let response = await fetch(url);

  if (response.status === 429) {
    console.log("Logotip limiti tugadi, 61 soniya kutilmoqda...");

    await new Promise(resolve => setTimeout(resolve, 61000));

    response = await fetch(url);
  }

  return response;
}

async function getTeamLogo(team) {
  const name = teamName(team);
  const key = normalize(name);

  if (logoCache.has(key)) return logoCache.get(key);

  try {
    const response = await fetchLogo(
      `${LOGO_API}?t=${encodeURIComponent(name)}`
    );

    if (!response.ok) {
      console.log(`Logo topilmadi ${name}: qidiruv ${response.status}`);
      logoCache.set(key, null);

      return null;
    }

    const data = await response.json();
    const teams = data.teams || [];

    if (!teams.length) {
      console.log(`Logo topilmadi ${name}: jamoa topilmadi`);
      logoCache.set(key, null);

      return null;
    }

    const selected =
      teams.find(t => normalize(t.strTeam) === key) || teams[0];

    const imageUrl =
      selected.strBadge ||
      selected.strTeamBadge ||
      selected.strTeamLogo;

    if (!imageUrl) {
      logoCache.set(key, null);

      return null;
    }

    const imageResponse = await fetchLogo(imageUrl);

    if (!imageResponse.ok) {
      console.log(`Logo topilmadi ${name}: rasm ${imageResponse.status}`);
      logoCache.set(key, null);

      return null;
    }

    const buffer = Buffer.from(await imageResponse.arrayBuffer());

    const logo = await sharp(buffer)
      .resize(76, 76, {
        fit: "contain",
        background: { r: 255, g: 255, b: 255, alpha: 0 }
      })
      .png()
      .toBuffer();

    logoCache.set(key, logo);

    return logo;

  } catch (error) {
    console.log(`Logo xatosi ${name}:`, error.message);

    logoCache.set(key, null);

    return null;
  }
}

// ================= POSTER =================

function xml(value) {
  return String(value || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

function posterSvg(title, matches, page, totalPages, combined) {
  const width = 1080;
  const height = 1350;
  const rowStart = 285;
  const rowHeight = combined ? 112 : 440;
  const gap = 9;

  let rows = "";

  matches.forEach((match, index) => {
    const y = rowStart + index * (rowHeight + gap);

    const home = xml(teamName(match.home_team));
    const away = xml(teamName(match.away_team));

    const hs = match.home_score ?? "-";
    const as = match.away_score ?? "-";

    const label = combined
      ? xml(match.league_name || "")
      : "YAKUNIY NATIJA";

    rows += `
      <rect x="45" y="${y}" width="990" height="${rowHeight}"
        rx="20" fill="#14243c" stroke="#294665" stroke-width="2"/>

      <text x="540" y="${y + 24}" text-anchor="middle"
        font-size="14" font-weight="bold" fill="#22d3ee">
        ${label}
      </text>

      <text x="190" y="${y + 65}" text-anchor="start"
        font-size="23" font-weight="bold" fill="#ffffff">
        ${home.slice(0, 20)}
      </text>

      <text x="540" y="${y + 73}" text-anchor="middle"
        font-size="35" font-weight="bold" fill="#22d3ee">
        ${hs} : ${as}
      </text>

      <text x="890" y="${y + 65}" text-anchor="end"
        font-size="23" font-weight="bold" fill="#ffffff">
        ${away.slice(0, 20)}
      </text>
    `;

    if (!combined) {
      const events = match.eventLines || [];

      if (events.length === 0) {
        rows += `
          <text x="540" y="${y + 145}" text-anchor="middle"
            font-size="21" fill="#94a3b8">
            Voqealar ma'lumoti topilmadi
          </text>
        `;
      } else {
        const shownEvents = events.slice(0, 9);

        shownEvents.forEach((line, eventIndex) => {
          rows += `
            <text x="90" y="${y + 125 + eventIndex * 32}"
              font-size="20" fill="#e2e8f0">
              ${xml(line)}
            </text>
          `;
        });

        if (events.length > 9) {
          rows += `
            <text x="90" y="${y + 125 + 9 * 32}"
              font-size="18" fill="#94a3b8">
              + yana ${events.length - 9} ta voqea
            </text>
          `;
        }
      }
    }
  });

  return `
  <svg xmlns="http://www.w3.org/2000/svg"
    width="${width}" height="${height}">
    <defs>
      <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0%" stop-color="#050d1b"/>
        <stop offset="100%" stop-color="#14294a"/>
      </linearGradient>
      <linearGradient id="accent">
        <stop offset="0%" stop-color="#06b6d4"/>
        <stop offset="100%" stop-color="#2563eb"/>
      </linearGradient>
    </defs>

    <rect width="1080" height="1350" fill="url(#bg)"/>
    <circle cx="950" cy="120" r="250" fill="#0e7490" opacity="0.12"/>
    <circle cx="80" cy="1150" r="250" fill="#1d4ed8" opacity="0.12"/>

    <rect x="45" y="45" width="990" height="8" rx="4" fill="url(#accent)"/>

    <text x="540" y="125" text-anchor="middle"
      font-size="28" font-weight="bold" letter-spacing="7" fill="#22d3ee">
      FUTBOL VAQTI
    </text>

    <text x="540" y="205" text-anchor="middle"
      font-size="43" font-weight="bold" fill="#ffffff">
      ${xml(title)}
    </text>

    <text x="540" y="245" text-anchor="middle"
      font-size="20" fill="#9bb0cc">
      ${formatDate(matches[0]?.start_time || new Date())}
    </text>

    ${rows}

    <rect x="45" y="1210" width="990" height="2" fill="#294365"/>

    <text x="540" y="1260" text-anchor="middle"
      font-size="25" font-weight="bold" fill="#22d3ee">
      FUTBOL YANGILIKLARI VA NATIJALARI
    </text>

    <text x="540" y="1300" text-anchor="middle"
      font-size="20" fill="#94a3b8">
      @FutbolVaqti12
    </text>

    <text x="540" y="1330" text-anchor="middle"
      font-size="15" fill="#64748b">
      ${page} / ${totalPages}
    </text>
  </svg>`;
}

async function createPoster(title, matches, page, totalPages, combined) {
  const svg = posterSvg(title, matches, page, totalPages, combined);

  const base = await sharp(Buffer.from(svg)).png().toBuffer();
  const layers = [];

  const rowStart = 285;
  const rowHeight = combined ? 112 : 440;
  const gap = 9;

  for (let i = 0; i < matches.length; i++) {
    const [homeLogo, awayLogo] = await Promise.all([
      getTeamLogo(matches[i].home_team),
      getTeamLogo(matches[i].away_team)
    ]);

    const y = rowStart + i * (rowHeight + gap);

    if (homeLogo) {
      layers.push({ input: homeLogo, left: 95, top: y + 25 });
    }

    if (awayLogo) {
      layers.push({ input: awayLogo, left: 910, top: y + 25 });
    }
  }

  return layers.length
    ? sharp(base).composite(layers).png().toBuffer()
    : base;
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
    { method: "POST", body: form }
  );

  const result = await response.json();

  if (!result.ok) {
    throw new Error("Telegram xatosi: " + JSON.stringify(result));
  }

  console.log("POSTER TELEGRAMGA YUBORILDI!");
}

// ================= KATTA JAMOALAR =================

async function postBigTeamMatches(matches, window) {
  const finished = matches.filter(
    match => isFinal(match) && isBigTeamMatch(match)
  );

  for (const match of finished) {
    const id = String(match.game_id);

    if (state.sentBigMatches.includes(id)) continue;

    // API-Football'dan gol, assist, kartochka va almashtirishlarni olish
    await enrichBigMatch(match, window);

    const poster = await createPoster(
      match.league_name || "FUTBOL",
      [match],
      1,
      1,
      false
    );

    const caption =
      `🏆 ${match.league_name || "FUTBOL"}\n` +
      `⚽ ${teamName(match.home_team)} ${match.home_score} : ` +
      `${match.away_score} ${teamName(match.away_team)}\n` +
      `📅 ${formatDate(match.start_time)}\n` +
      `🕒 ${formatTime(match.start_time)}\n` +
      `📢 @FutbolVaqti12`;

    await sendPhoto(poster, caption);

    state.sentBigMatches.push(id);
    saveState();

    await new Promise(resolve => setTimeout(resolve, 1500));
  }
}

// ================= UMUMIY POSTER =================

async function postCombinedMatches(matches, windowKey) {
  if (state.sentCombinedWindows.includes(windowKey)) return;

  if (!matches.length) {
    console.log("O'yin topilmadi.");

    return;
  }

  const unresolved = matches.filter(match => !isResolved(match));

  if (unresolved.length) {
    console.log("Hali tugamagan o'yinlar:", unresolved.length);

    return;
  }

  const finished = matches
    .filter(isFinal)
    .sort((a, b) => new Date(a.start_time) - new Date(b.start_time));

  if (!finished.length) {
    console.log("Yakunlangan o'yin yo'q.");

    state.sentCombinedWindows.push(windowKey);
    saveState();

    return;
  }

  const pageSize = 7;
  const totalPages = Math.ceil(finished.length / pageSize);

  for (let i = 0; i < totalPages; i++) {
    const pageMatches = finished.slice(i * pageSize, (i + 1) * pageSize);

    const poster = await createPoster(
      "BUGUNGI NATIJALAR",
      pageMatches,
      i + 1,
      totalPages,
      true
    );

    const caption =
      `⚽ BUGUNGI FUTBOL NATIJALARI\n` +
      `📅 ${formatDate(pageMatches[0].start_time)}\n` +
      `🏟 O'yinlar: ${pageMatches.length}\n` +
      `📢 @FutbolVaqti12`;

    await sendPhoto(poster, caption);

    await new Promise(resolve => setTimeout(resolve, 1500));
  }

  state.sentCombinedWindows.push(windowKey);
  saveState();

  console.log("UMUMIY POSTER YUBORILDI!");
}

// ================= KUNLIK O'YINLAR JADVALI POSTERI =================

function schedulePosterSvg(matches, page, totalPages) {
  const width = 1080;
  const height = 1350;
  const rowStart = 285;
  const rowHeight = 122;
  const gap = 8;

  let rows = "";

  matches.forEach((match, index) => {
    const y = rowStart + index * (rowHeight + gap);

    const home = xml(teamName(match.home_team)).slice(0, 24);
    const away = xml(teamName(match.away_team)).slice(0, 24);
    const league = xml(match.league_name || "FUTBOL");
    const time = xml(formatTime(match.start_time));

    rows += `
      <rect x="45" y="${y}" width="990" height="${rowHeight}"
        rx="18" fill="#14243c" stroke="#294665" stroke-width="2"/>

      <text x="540" y="${y + 25}" text-anchor="middle"
        font-size="15" font-weight="bold" fill="#22d3ee">
        ${league}
      </text>

      <text x="190" y="${y + 78}" text-anchor="start"
        font-size="22" font-weight="bold" fill="#ffffff">
        ${home}
      </text>

      <rect x="470" y="${y + 42}" width="140" height="48"
        rx="14" fill="#0b1729" stroke="#22d3ee" stroke-width="2"/>

      <text x="540" y="${y + 73}" text-anchor="middle"
        font-size="25" font-weight="bold" fill="#22d3ee">
        ${time}
      </text>

      <text x="890" y="${y + 78}" text-anchor="end"
        font-size="22" font-weight="bold" fill="#ffffff">
        ${away}
      </text>
    `;
  });

  return `
  <svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}">
    <defs>
      <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0%" stop-color="#050d1b"/>
        <stop offset="100%" stop-color="#14294a"/>
      </linearGradient>

      <linearGradient id="accent">
        <stop offset="0%" stop-color="#06b6d4"/>
        <stop offset="100%" stop-color="#2563eb"/>
      </linearGradient>
    </defs>

    <rect width="1080" height="1350" fill="url(#bg)"/>

    <circle cx="950" cy="120" r="250" fill="#0e7490" opacity="0.12"/>
    <circle cx="80" cy="1150" r="250" fill="#1d4ed8" opacity="0.12"/>

    <rect x="45" y="45" width="990" height="8" rx="4" fill="url(#accent)"/>

    <text x="540" y="125" text-anchor="middle"
      font-size="28" font-weight="bold" letter-spacing="7" fill="#22d3ee">
      FUTBOL VAQTI
    </text>

    <text x="540" y="205" text-anchor="middle"
      font-size="43" font-weight="bold" fill="#ffffff">
      BUGUNGI O'YINLAR
    </text>

    <text x="540" y="245" text-anchor="middle"
      font-size="20" fill="#9bb0cc">
      ${formatDate(matches[0]?.start_time || new Date())} • TOSHKENT VAQTI
    </text>

    ${rows}

    <rect x="45" y="1210" width="990" height="2" fill="#294365"/>

    <text x="540" y="1260" text-anchor="middle"
      font-size="25" font-weight="bold" fill="#22d3ee">
      FUTBOL YANGILIKLARI VA NATIJALARI
    </text>

    <text x="540" y="1300" text-anchor="middle"
      font-size="20" fill="#94a3b8">
      @FutbolVaqti12
    </text>

    <text x="540" y="1330" text-anchor="middle"
      font-size="15" fill="#64748b">
      ${page} / ${totalPages}
    </text>
  </svg>`;
}

async function createSchedulePoster(matches, page, totalPages) {
  const svg = schedulePosterSvg(matches, page, totalPages);

  const base = await sharp(Buffer.from(svg)).png().toBuffer();
  const layers = [];

  const rowStart = 285;
  const rowHeight = 122;
  const gap = 8;

  for (let i = 0; i < matches.length; i++) {
    const [homeLogo, awayLogo] = await Promise.all([
      getTeamLogo(matches[i].home_team),
      getTeamLogo(matches[i].away_team)
    ]);

    const y = rowStart + i * (rowHeight + gap);

    if (homeLogo) {
      layers.push({ input: homeLogo, left: 95, top: y + 24 });
    }

    if (awayLogo) {
      layers.push({ input: awayLogo, left: 910, top: y + 24 });
    }
  }

  return layers.length
    ? sharp(base).composite(layers).png().toBuffer()
    : base;
}

async function postDailySchedule(matches, windowKey) {
  const tashkentParts = new Intl.DateTimeFormat("en-GB", {
    timeZone: TIMEZONE,
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23"
  }).formatToParts(new Date());

  const timeParts = {};

  for (const part of tashkentParts) {
    timeParts[part.type] = part.value;
  }

  // Jadval Toshkent vaqti bilan 09:00 dan 18:00 gacha, kuniga bir marta yuboriladi.
  if (Number(timeParts.hour) < 9 || Number(timeParts.hour) >= 18) {
    console.log(
      `Kunlik jadval yuborilmaydi: hozir Toshkent vaqti ${timeParts.hour}:${timeParts.minute}`
    );

    return;
  }

  if (state.sentScheduleWindows.includes(windowKey)) {
    console.log("Bugungi o'yinlar jadvali avval yuborilgan.");

    return;
  }

  const scheduled = matches
    .filter(match => match.start_time && new Date(match.start_time) >= new Date())
    .sort((a, b) => new Date(a.start_time) - new Date(b.start_time));

  if (!scheduled.length) {
    console.log("Bugun uchun kelgusi o'yinlar topilmadi. Jadval yuborilmadi.");

    state.sentScheduleWindows.push(windowKey);
    saveState();

    return;
  }

  const pageSize = 7;
  const totalPages = Math.ceil(scheduled.length / pageSize);

  for (let i = 0; i < totalPages; i++) {
    const pageMatches = scheduled.slice(i * pageSize, (i + 1) * pageSize);

    const poster = await createSchedulePoster(
      pageMatches,
      i + 1,
      totalPages
    );

    const caption =
      `📅 BUGUNGI FUTBOL O'YINLARI JADVALI\n` +
      `🕒 Toshkent vaqti\n` +
      `🏟 O'yinlar: ${scheduled.length}\n` +
      `📢 @FutbolVaqti12`;

    await sendPhoto(poster, caption);

    await new Promise(resolve => setTimeout(resolve, 1500));
  }

  state.sentScheduleWindows.push(windowKey);
  saveState();

  console.log("KUNLIK O'YINLAR JADVALI POSTERLARI YUBORILDI!");
}

// ================= MAIN =================

async function main() {
  if (!API_KEY || !FOOTBALL_API_KEY || !BOT_TOKEN || !CHANNEL) {
    throw new Error(
      "API_NINJAS_KEY, FOOTBALL_API_KEY, TELEGRAM_BOT_TOKEN yoki TELEGRAM_CHANNEL topilmadi!"
    );
  }

  const window = getWindow();
  const windowKey = window.localDate;

  console.log("FUTBOL VAQTI BOT ISHGA TUSHDI");

  console.log(
    "Vaqt oralig'i:",
    formatDate(window.start),
    "07:00 dan",
    formatDate(window.end),
    "07:00 gacha"
  );

  const allMatches = [];

  let allLeaguesLoaded = true;

  for (const league of LEAGUES) {
    console.log(`\n${league.name} tekshirilmoqda...`);

    try {
      const matches = await getLeagueMatches(league, window);

      console.log(`${league.name}: ${matches.length} ta o'yin`);

      allMatches.push(...matches);

    } catch (error) {
      allLeaguesLoaded = false;

      console.error(`${league.name} xatosi:`, error.message);
    }

    await new Promise(resolve => setTimeout(resolve, 700));
  }

  const unique = new Map();

  for (const match of allMatches) {
    unique.set(String(match.game_id), match);
  }

  const matches = [...unique.values()];

  console.log("Jami o'yinlar:", matches.length);

  await postDailySchedule(matches, windowKey);

  await postBigTeamMatches(matches, window);

  if (allLeaguesLoaded) {
    await postCombinedMatches(matches, windowKey);
  } else {
    console.log("Ayrim ligalar xato berdi. Umumiy poster kutiladi.");
  }

  saveState();

  console.log("BOT ISHI YAKUNLANDI!");
}

main().catch(error => {
  console.error("BOT XATOSI:", error);

  process.exit(1);
});
