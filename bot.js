
const fs = require("fs");

const TOKEN = process.env.TELEGRAM_BOT_TOKEN;
const CHANNEL = process.env.TELEGRAM_CHANNEL;
const OPENAI_KEY = process.env.OPENAI_API_KEY;

const RSS_URL = "https://feeds.bbci.co.uk/sport/football/rss.xml";
const STATE_FILE = "posted.json";

function getTag(xml, tag) {
  const match = xml.match(
    new RegExp(`<${tag}(?:\\s[^>]*)?>([\\s\\S]*?)<\\/${tag}>`, "i")
  );
  return match ? match[1].replace(/<!\[CDATA\[|\]\]>/g, "").trim() : "";
}

function decode(text) {
  return text
    .replace(/&amp;/g, "&")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">");
}

async function createPost(title, description) {
  const response = await fetch(
    "https://api.openai.com/v1/chat/completions",
    {
      method: "POST",
      headers: {
        "Authorization": `Bearer ${OPENAI_KEY}`,
        "Content-Type": "application/json"
      },
      body: JSON.stringify({
        model: "gpt-4.1-mini",
        messages: [
          {
            role: "system",
            content: `Sen FUTBOL VAQTI Telegram kanalining professional o'zbekcha futbol jurnalistisan.
Yangilikni tabiiy, qiziqarli va professional o'zbek tilida yoz.
Sarlavha, qisqa mazmunli paragraflar va 3-5 ta hashtag ishlat.
Faqat manbada mavjud faktlardan foydalan. Hech qanday transfer, hisob yoki ma'lumotni to'qima.
Mish-mishni tasdiqlangan yangilik sifatida ko'rsatma.
BBC yoki boshqa saytning reklama matnlarini ko'chirma.
Post oxirida: 📲 FUTBOL VAQTI — futbol olamidagi eng muhim yangiliklar!
Faqat tayyor postni qaytar.`
          },
          {
            role: "user",
            content: `Yangilik sarlavhasi: ${title}\nYangilik tafsiloti: ${description}`
          }
        ],
        temperature: 0.5
      })
    }
  );

  if (!response.ok) {
    throw new Error("OpenAI xatosi: " + await response.text());
  }

  const data = await response.json();
  return data.choices[0].message.content.trim();
}

async function sendTelegram(text) {
  const response = await fetch(
    `https://api.telegram.org/bot${TOKEN}/sendMessage`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        chat_id: CHANNEL,
        text: text
      })
    }
  );

  const result = await response.json();

  if (!result.ok) {
    throw new Error("Telegram xatosi: " + JSON.stringify(result));
  }
}

async function main() {
  if (!TOKEN || !CHANNEL || !OPENAI_KEY) {
    throw new Error("GitHub Secrets sozlamalari yetishmayapti!");
  }

  const rssResponse = await fetch(RSS_URL);
  if (!rssResponse.ok) throw new Error("RSS yangiliklarini olib bo'lmadi.");

  const xml = await rssResponse.text();
  const items = [...xml.matchAll(/<item>([\s\S]*?)<\/item>/gi)]
    .map(match => {
      const item = match[1];
      return {
        title: decode(getTag(item, "title")),
        description: decode(getTag(item, "description")),
        link: getTag(item, "link"),
        id: getTag(item, "guid") || getTag(item, "link")
      };
    })
    .filter(item => item.title && item.link);

  if (!fs.existsSync(STATE_FILE)) {
    fs.writeFileSync(STATE_FILE, JSON.stringify([]));
  }

  const posted = JSON.parse(fs.readFileSync(STATE_FILE, "utf8"));
  const fresh = items.filter(item => !posted.includes(item.id)).slice(0, 2);

  if (fresh.length === 0) {
    console.log("Yangi yangilik topilmadi.");
    return;
  }

  for (const item of fresh.reverse()) {
    const post = await createPost(item.title, item.description);
    await sendTelegram(`${post}\n\n🔗 Manba: ${item.link}`);

    posted.push(item.id);
    console.log("Post yuborildi: " + item.title);
  }

  fs.writeFileSync(
    STATE_FILE,
    JSON.stringify(posted.slice(-500), null, 2)
  );
}

main().catch(error => {
  console.error(error);
  process.exit(1);
});
