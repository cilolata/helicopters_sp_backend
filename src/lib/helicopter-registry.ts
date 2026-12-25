import prisma from "../config/database";

export async function loadHelicopterRegistry(): Promise<Set<string>> {
  const rows = await prisma.anacRegistry.findMany({ select: { registration: true } });
  // Normalize to match normalizeCallsign(): uppercase + strip hyphens.
  // DB stores "PR-HID" but ADS-B callsigns arrive as "PRHID" — without this
  // normalization the registry lookup never matches and helicopters are only
  // detected via ADS-B category A7, missing aircraft with wrong/missing category.
  const registry = new Set(rows.map((r) => r.registration.replace(/-/g, "").toUpperCase()));
  console.log(`[anac-registry] ${registry.size} helicópteros carregados`);
  return registry;
}
