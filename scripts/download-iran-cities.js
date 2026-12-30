const fs = require('node:fs/promises');
const path = require('node:path');

const SOURCE_URL = 'https://raw.githubusercontent.com/sajaddp/list-of-cities-in-Iran/main/dist/llm/cities-filtered.txt';
const EXPECTED_ROWS = 1481;
const PROVINCE_IDS = new Set(Array.from({ length: 31 }, (_, index) => 100 + index));

async function main() {
  console.log('Downloading the Iranian real-city catalogue...');
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 30000);
  let response;
  try {
    response = await fetch(SOURCE_URL, { signal: controller.signal, headers: { 'User-Agent': 'Nobatino-location-import/2.30.0' } });
  } finally {
    clearTimeout(timeout);
  }
  if (!response.ok) throw new Error(`City catalogue download failed: HTTP ${response.status}`);
  const text = await response.text();
  const marker = '\ndata:\n';
  const start = text.indexOf(marker);
  if (start < 0) throw new Error('The source file format was not recognized.');
  const rows = text.slice(start + marker.length).split(/\r?\n/).map(line => line.trim()).filter(Boolean);
  const cities = [];
  for (const row of rows) {
    const columns = row.split('\t');
    if (columns.length < 6) continue;
    const [id, name, slug, provinceId] = columns;
    const pId = Number(provinceId);
    if (!id || !name || !slug || !PROVINCE_IDS.has(pId)) continue;
    cities.push({ id: String(id), name: name.trim(), slug: slug.trim(), provinceId: pId });
  }
  const unique = new Set(cities.map(city => city.id));
  if (cities.length !== EXPECTED_ROWS || unique.size !== EXPECTED_ROWS) {
    throw new Error(`City catalogue validation failed: expected ${EXPECTED_ROWS} unique cities, received ${cities.length}. No file was replaced.`);
  }
  const output = {
    source: 'sajaddp/list-of-cities-in-Iran',
    sourceUrl: SOURCE_URL,
    sourceYear: 1404,
    downloadedAt: new Date().toISOString(),
    count: cities.length,
    downloaded: true,
    cities
  };
  const outputPath = path.join(__dirname, '..', 'client', 'data', 'iran-cities.json');
  await fs.mkdir(path.dirname(outputPath), { recursive: true });
  const tempPath = `${outputPath}.tmp`;
  await fs.writeFile(tempPath, `${JSON.stringify(output)}\n`, 'utf8');
  await fs.rename(tempPath, outputPath);
  console.log(`Imported ${cities.length} real cities across 31 provinces into client/data/iran-cities.json`);
}

main().catch(error => {
  console.error('Iranian city catalogue was not updated:', error.message);
  console.error('You can still enter a city name manually in salon registration forms.');
  process.exitCode = 1;
});
