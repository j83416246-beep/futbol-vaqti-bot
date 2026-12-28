
const fs = require("fs");

const TOKEN = process.env.TELEGRAM_BOT_TOKEN;
const CHANNEL = process.env.TELEGRAM_CHANNEL;
const GEMINI_KEY = process.env.GEMINI_API_KEY;

const RSS_URL = "https://feeds.bbci.co.uk/sport/football/rss.xml";
const STATE_FILE = "posted.json";
const MODEL = "gemini-3.5-flash";
const DAILY_LIMIT = 5;

function todayInUzbekistan() {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Tashkent",
    year: "numeric",
    month: "2-digit",
    day: "2-digit"
  }).format(new Date());
}

function getTag(xml, tag) {
  const match = xml.match(
    new RegExp(`<${tag}(?:\\s[^>]*)?>([\\s\\S]*?)<\\/${tag}>`, "i")
  );

  return match
    ? match[1].replace(/<!\[CDATA\[|\]\]>/g, "").trim()
    : "";
}

function cleanText(value = "") {
  return value
    .replace(/<[^>]*>/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&quot;/g, '"')
    .replace(/&apos;|&#39;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_, n) =>
      String.fromCodePoint(parseInt(n, 16))
    )
    .replace(/\s+/g, " ")
    .trim();
}

function loadState() {
  if (!fs.existsSync(STATE_FILE)) {
    return {
      date: todayInUzbekistan(),
      count: 0,
      seen: []
    };
  }

  const oldData = JSON.parse(fs.readFileSync(STATE_FILE, "utf8"));

  // Old format compatibility
  if (Array.isArray(oldData)) {
    return {
      date: todayInUzbekistan(),
      count: 0,
      seen: oldData
    };
  }

  return {
    date: oldData.date || todayInUzbekistan(),
    count: Number(oldData.count) || 0,
    seen: Array.isArray(oldData.seen) ? oldData.seen : []
  };
}

function saveState(state) {
  fs.writeFileSync(
    STATE_FILE,
    JSON.stringify(state, null, 2)
  );
}

async function createImportantPosts(items) {
  const response = await fetch(
    `https://generativelanguage.googleapis.com/v1beta/models/${MODEL}:generateContent`,
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-goog-api-key": GEMINI_KEY
      },
      body: JSON.stringify({
        systemInstruction: {
          parts: [{
            text: `Sen FUTBOL VAQTI kanalining bosh muharririsan.

Vazifang: futbol yangiliklari ichidan faqat ENG MUHIM voqealarni tanlash.

MUHIM YANGILIKLAR:
- Katta va rasmiy transferlar.
- Mashhur futbolchilarning jarohati yoki qaytishi.
- Muhim xalqaro va klub o'yinlari natijalari.
- Yirik turnirlar va musobaqalar.
- Murabbiylar iste'fosi yoki tayinlanishi.
- Rekordlar va tarixiy voqealar.
- O'zbekiston futbolidagi katta yangiliklar.

MUHIM EMAS:
- Oddiy mish-mishlar.
- Mayda va ahamiyatsiz xabarlar.
- Oddiy intervyular.
- Takrorlangan yangiliklar.
- Tasdiqlanmagan transferlar.

Har bir yangilikni alohida bahola.
Faqat haqiqatdan muhimlarini tanla.
Muhim yangilik yetarli bo'lmasa, kamroq post qaytar.

POST TALABLARI:
- Tabiiy, ravon o'zbek tilida yoz.
- Kuchli va qiziqarli sarlavha.
- 50-90 so'z atrofida.
- Muhim faktlarni saqla.
- Hech qanday faktni to'qima.
- 2-3 ta mos emoji ishlat.
- Oxirida qisqa savol bo'lsin.
- 2-4 ta hashtag qo'sh.
- Manba nomi yoki havolasini yozma.
- Reklama yoki ortiqcha gaplar bo'lmasin.

Javobni faqat JSON formatida qaytar:
{
  "posts": [
    {
      "index": 0,
      "important": true,
      "title": "Yangilik sarlavhasi",
      "body": "Yangilik matni",
      "question": "Sizning fikringiz?",
      "hashtags": "#Futbol #FutbolVaqti"
    }
  ]
}

Index — berilgan ro'yxatdagi yangilik raqami.
Muhim bo'lmagan yangiliklarni posts ro'yxatiga kiritma.`
          }]
        },
        contents: [{
          role: "user",
          parts: [{
            text: JSON.stringify(items.map((item, index) => ({
              index,
              title: item.title,
              description: item.description
            })))
          }]
        }],
        generationConfig: {
          temperature: 0.4,
          maxOutputTokens: 5000,
          responseMimeType: "application/json"
        }
      })
    }
  );

  if (!response.ok) {
    throw new Error("Gemini xatosi: " + await response.text());
  }

  const data = await response.json();

  const answer = data.candidates?.[0]?.content?.parts
    ?.map(part => part.text || "")
    .join("")
    .trim();

  if (!answer) {
    throw new Error("Gemini bo'sh javob qaytardi.");
  }

  return JSON.parse(answer);
}

function makePost(item) {
  const title = cleanText(item.title);
  const body = cleanText(item.body);
  const question = cleanText(item.question);
  const hashtags = cleanText(item.hashtags);

  return `⚽️ FUTBOL VAQTI
━━━━━━━━━━━━━━━━━━

🔥 ${title.toUpperCase()}

${body}

💬 ${question}

━━━━━━━━━━━━━━━━━━
⚽️ ENG MUHIM FUTBOL YANGILIKLARI

${hashtags}`;
}

async function sendTelegram(message) {
  const response = await fetch(
    `https://api.telegram.org/bot${TOKEN}/sendMessage`,
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json"
      },
      body: JSON.stringify({
        chat_id: CHANNEL,
        text: message,
        disable_web_page_preview: true
      })
    }
  );

  const result = await response.json();

  if (!result.ok) {
    throw new Error("Telegram xatosi: " + JSON.stringify(result));
  }
}

async function main() {
  if (!TOKEN || !CHANNEL || !GEMINI_KEY) {
    throw new Error("GitHub Secrets sozlamalarini tekshiring!");
  }

  const state = loadState();
  const today = todayInUzbekistan();

  if (state.date !== today) {
    state.date = today;
    state.count = 0;
  }

  const rssResponse = await fetch(RSS_URL);

  if (!rssResponse.ok) {
    throw new Error("RSS yangiliklarini olib bo'lmadi.");
  }

  const xml = await rssResponse.text();

  const items = [...xml.matchAll(/<item>([\s\S]*?)<\/item>/gi)]
    .map(match => {
      const item = match[1];

      return {
        title: cleanText(getTag(item, "title")),
        description: cleanText(getTag(item, "description")),
        link: getTag(item, "link"),
        id: getTag(item, "guid") || getTag(item, "link")
      };
    })
    .filter(item => item.title && item.id);

  const fresh = items
    .filter(item => !state.seen.includes(item.id))
    .slice(0, 15);

  if (fresh.length === 0) {
    console.log("Yangi yangilik topilmadi.");
    return;
  }

  const remaining = DAILY_LIMIT - state.count;

  if (remaining <= 0) {
    state.seen.push(...fresh.map(item => item.id));
    state.seen = [...new Set(state.seen)].slice(-1000);
    saveState(state);

    console.log("Bugungi 5 ta post limiti tugadi.");
    return;
  }

  console.log("Yangi yangiliklar tekshirilmoqda...");

  const result = await createImportantPosts(fresh);
  const selected = (result.posts || [])
    .filter(post =>
      post.important === true &&
      Number.isInteger(post.index) &&
      post.index >= 0 &&
      post.index < fresh.length &&
      post.title &&
      post.body
    )
    .slice(0, remaining);

  // Process these news items so they are not repeated.
  state.seen.push(...fresh.map(item => item.id));

  for (const post of selected) {
    const original = fresh[post.index];

    await sendTelegram(makePost(post));

    state.count++;

    console.log("Yuborildi: " + original.title);

    if (state.count >= DAILY_LIMIT) {
      break;
    }
  }

  state.seen = [...new Set(state.seen)].slice(-1000);
  saveState(state);

  console.log(`Bugun yuborilgan postlar: ${state.count}/${DAILY_LIMIT}`);
  console.log("Bot muvaffaqiyatli ishladi!");
}

main().catch(error => {
  console.error(error);
  process.exit(1);
});
