import prisma from "../config/database";

export async function loadHelicopterRegistry(): Promise<Set<string>> {
  const rows = await prisma.anacRegistry.findMany({ select: { registration: true } });
  const registry = new Set(rows.map((r) => r.registration));
  console.log(`[anac-registry] ${registry.size} helicópteros carregados`);
  return registry;
}
