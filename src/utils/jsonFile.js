const fs = require('fs-extra');
const path = require('path');

// Sehr einfache Pro-Datei-Warteschlange, damit parallele Schreibzugriffe
// (z.B. mehrere Uploads gleichzeitig) sich nicht gegenseitig ueberschreiben.
const queues = new Map();

function enqueue(filePath, task) {
  const previous = queues.get(filePath) || Promise.resolve();
  const next = previous.then(task, task);
  queues.set(
    filePath,
    next.finally(() => {
      if (queues.get(filePath) === next) queues.delete(filePath);
    })
  );
  return next;
}

// Lese-Cache: Alle Schreibzugriffe laufen in diesem Prozess ueber
// writeJsonAtomic und aktualisieren den Cache; so muss z.B. jede Thumbnail-
// Auslieferung nicht die komplette metadata.json neu einlesen und parsen.
// Gelesen wird immer eine Kopie, damit Aufrufer den Cache nicht veraendern.
const cache = new Map();

async function readJson(filePath, defaultValue) {
  if (cache.has(filePath)) return structuredClone(cache.get(filePath));
  try {
    const data = await fs.readJson(filePath);
    cache.set(filePath, data);
    return structuredClone(data);
  } catch (err) {
    if (err.code === 'ENOENT') return defaultValue;
    throw err;
  }
}

async function writeJsonAtomic(filePath, data) {
  await fs.ensureDir(path.dirname(filePath));
  const tmpPath = `${filePath}.${process.pid}.${Date.now()}.tmp`;
  await fs.writeJson(tmpPath, data, { spaces: 2 });
  await fs.move(tmpPath, filePath, { overwrite: true });
  cache.set(filePath, structuredClone(data));
}

// Verwirft Cache-Eintraege (z.B. nach dem Loeschen eines Event-Ordners).
function invalidate(prefix) {
  for (const key of cache.keys()) {
    if (key.startsWith(prefix)) cache.delete(key);
  }
}

// Fuehrt lesen+modifizieren+schreiben serialisiert pro Datei aus.
function updateJson(filePath, defaultValue, mutator) {
  return enqueue(filePath, async () => {
    const current = await readJson(filePath, defaultValue);
    const result = await mutator(current);
    const toWrite = result === undefined ? current : result;
    await writeJsonAtomic(filePath, toWrite);
    return toWrite;
  });
}

module.exports = { readJson, writeJsonAtomic, updateJson, invalidate };
