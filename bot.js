
const fs = require("fs");

const TOKEN = process.env.TELEGRAM_BOT_TOKEN;
const CHANNEL = process.env.TELEGRAM_CHANNEL;
const GEMINI_KEY = process.env.GEMINI_API_KEY;

const RSS_URL = "https://feeds.bbci.co.uk/sport/football/rss.xml";
const STATE_FILE = "posted.json";

function getTag(xml, tag) {
  const match = xml.match(
    new RegExp(`<${tag}(?:\\s[^>]*)?>([\\s\\S]*?)<\\/${tag}>`, "i")
  );

  return match
    ? match[1].replace(/<!\[CDATA\[|\]\]>/g, "").trim()
    : "";
}

function cleanText(value) {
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

async function createPost(title, description) {
  const response = await fetch(
    "https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:generateContent",
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-goog-api-key": GEMINI_KEY
      },
      body: JSON.stringify({
        systemInstruction: {
          parts: [{
            text: `Sen FUTBOL VAQTI Telegram kanalining professional futbol jurnalistisan.

Vazifang:
- Yangiliklarni tabiiy va ravon o'zbek tilida yoz.
- Qiziqarli, qisqa va kuchli sarlavha qo'y.
- 70-120 so'z atrofida yoz.
- Muhim faktlarni saqla.
- Hech qanday futbolchi, klub, transfer, hisob yoki sanani to'qima.
- Mish-mishni tasdiqlangan xabar deb ko'rsatma.
- Manbaning reklama matnlarini ko'chirma.
- 2-4 ta mos emoji ishlat.
- Oxirida o'quvchiga savol berish mumkin.
- 3-5 ta hashtag qo'sh.

Post formati:

⚽️ QIZIQARLI SARLAVHA

Yangilikning mazmunli va professional bayoni.

🔥 FUTBOL VAQTI — futbol olamidagi eng muhim yangiliklar!

#Futbol #FutbolVaqti

Faqat tayyor Telegram postini qaytar.`
          }]
        },
        contents: [{
          role: "user",
          parts: [{
            text: `Yangilik sarlavhasi: ${title}\nTafsilot: ${description}`
          }]
        }],
        generationConfig: {
          temperature: 0.5,
          maxOutputTokens: 600
        }
      })
    }
  );

  if (!response.ok) {
    throw new Error("Gemini xatosi: " + await response.text());
  }

  const data = await response.json();

  const post = data.candidates?.[0]?.content?.parts
    ?.map(part => part.text || "")
    .join("")
    .trim();

  if (!post) {
    throw new Error("Gemini bo'sh javob qaytardi.");
  }

  return post;
}

async function sendTelegram(text) {
  const response = await fetch(
    `https://api.telegram.org/bot${TOKEN}/sendMessage`,
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json"
      },
      body: JSON.stringify({
        chat_id: CHANNEL,
        text: text,
        disable_web_page_preview: false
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
    .filter(item => item.title && item.link && item.id);

  if (!fs.existsSync(STATE_FILE)) {
    fs.writeFileSync(STATE_FILE, "[]");
  }

  const posted = JSON.parse(fs.readFileSync(STATE_FILE, "utf8"));

  const fresh = items
    .filter(item => !posted.includes(item.id))
    .slice(0, 2);

  if (fresh.length === 0) {
    console.log("Yangi futbol yangiligi topilmadi.");
    return;
  }

  for (const item of fresh.reverse()) {
    const post = await createPost(item.title, item.description);

    await sendTelegram(
      `${post}\n\n🔗 Manba: ${item.link}`
    );

    posted.push(item.id);

    console.log("Telegramga yuborildi: " + item.title);
  }

  fs.writeFileSync(
    STATE_FILE,
    JSON.stringify(posted.slice(-500), null, 2)
  );

  console.log("Bot muvaffaqiyatli ishladi!");
}

main().catch(error => {
  console.error(error);
  process.exit(1);
});
