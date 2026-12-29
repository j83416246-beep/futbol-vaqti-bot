
const API_KEY = process.env.FOOTBALL_API_KEY;

async function main() {
  if (!API_KEY) {
    throw new Error("FOOTBALL_API_KEY topilmadi!");
  }

  const date = new Date().toLocaleDateString("sv-SE", {
    timeZone: "Asia/Tashkent"
  });

  console.log("Tekshirilayotgan sana:", date);

  const response = await fetch(
    `https://v3.football.api-sports.io/fixtures?date=${date}&timezone=Asia/Tashkent`,
    {
      headers: {
        "x-apisports-key": API_KEY
      }
    }
  );

  const data = await response.json();

  console.log("HTTP holati:", response.status);
  console.log("API xatolari:", JSON.stringify(data.errors));
  console.log("Topilgan o'yinlar:", data.results);

  if (!response.ok || (data.errors && Object.keys(data.errors).length)) {
    throw new Error("API-Football so'rovida xato bor!");
  }

  if (!data.response || data.response.length === 0) {
    console.log("Bugun API orqali o'yin topilmadi.");
    return;
  }

  const match = data.response[0];

  console.log(
    "Sinov o'yini:",
    match.teams.home.name,
    "-",
    match.teams.away.name
  );

  const eventResponse = await fetch(
    `https://v3.football.api-sports.io/fixtures/events?fixture=${match.fixture.id}`,
    {
      headers: {
        "x-apisports-key": API_KEY
      }
    }
  );

  const eventsData = await eventResponse.json();

  console.log("Voqealar HTTP holati:", eventResponse.status);
  console.log("Voqealar xatolari:", JSON.stringify(eventsData.errors));
  console.log("Voqealar soni:", eventsData.results);
  console.log("Voqealar:", JSON.stringify(eventsData.response, null, 2));
}

main().catch(error => {
  console.error("SINOV XATOSI:", error.message);
  process.exit(1);
});

