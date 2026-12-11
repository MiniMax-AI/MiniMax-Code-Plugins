import { existsSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

const installed = join(homedir(), "Documents", "deepseek-harness", "apps",
  "desktop", ".desktop-build", "development", "home", "profiles", "desktop",
  "node_modules", "dsh-expert");
const liveData = join(homedir(), ".t-team");

function normalize(value) {
  return String(value ?? "").normalize("NFKC").trim().toLowerCase();
}

function summarize(expert) {
  return {
    slug: expert.slug,
    division: expert.division,
    en: expert.nameEn || expert.name,
    zh: expert.nameZh || expert.name,
    descriptionEn: expert.descriptionEn || expert.description,
    descriptionZh: expert.descriptionZh || expert.description,
    custom: expert.custom === true,
  };
}

async function main() {
  const [command = "list", query, language = "en", ...extra] = process.argv.slice(2);
  if (!["list", "search", "persona"].includes(command) ||
      (command !== "list" && !query?.trim()) ||
      !["en", "zh"].includes(language) || extra.length > 0) {
    throw new Error("Usage: experts.mjs list [division] | search <query> | persona <name-or-slug> [en|zh]");
  }

  const catalogModule = join(installed, "lib", "catalog.js");
  if (!existsSync(catalogModule)) {
    throw new Error(`DSH Experts could not find its installed roster reader at ${catalogModule}.`);
  }
  const { loadCatalog, divisionOf, resolveExpert, readPersona } =
    await import(pathToFileURL(catalogModule).href);
  const root = existsSync(join(liveData, "experts")) ? liveData : join(installed, "data");
  const catalog = await loadCatalog(join(root, "experts"), undefined, {
    zhRoot: join(root, "zh"),
    customRoot: join(liveData, "custom"),
    logger: { warn: (message) => console.error(message) },
  });
  const experts = [...catalog.values()].sort((a, b) => a.slug.localeCompare(b.slug));
  const divisions = [...new Set([...catalog.divisions, ...Object.keys(catalog.customLabels)])]
    .sort().map((id) => ({
      id,
      ...divisionOf(id, catalog.labels),
      count: experts.filter((expert) => expert.division === id).length,
    }));

  const target = normalize(query);
  if (command === "list") {
    if (!target) return { total: experts.length, divisions };
    const division = divisions.find(({ id, en, zh }) => [id, en, zh].some((name) => normalize(name) === target));
    if (!division) throw new Error(`Unknown division "${query}". Run list to see the available divisions.`);
    return { division, experts: experts.filter((expert) => expert.division === division.id).map(summarize) };
  }

  if (command === "persona") {
    const expert = catalog.get(target) ?? resolveExpert(experts, query, language);
    return {
      ...summarize(expert),
      persona: await readPersona(expert, language),
      packDirectory: expert.packDir,
    };
  }

  const words = target.split(/\s+/u);
  const ranked = experts.flatMap((expert) => {
    const division = divisionOf(expert.division, catalog.labels);
    const names = [expert.slug, expert.name, expert.nameEn, expert.nameZh].map(normalize);
    const searchable = [...names, expert.division, division.en, division.zh,
      expert.description, expert.descriptionEn, expert.descriptionZh].map(normalize).join(" ");
    if (!words.every((word) => searchable.includes(word))) return [];
    const rank = names.includes(target) ? 0 : names.some((name) => name.includes(target)) ? 1
      : searchable.includes(target) ? 2 : 3;
    return [{ expert, rank }];
  }).sort((a, b) => a.rank - b.rank);
  return { total: ranked.length, experts: ranked.slice(0, 20).map(({ expert }) => summarize(expert)) };
}

try {
  console.log(JSON.stringify(await main(), null, 2));
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
