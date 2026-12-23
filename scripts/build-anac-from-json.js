#!/usr/bin/env node
/**
 * Popula anac_registry a partir do dados_aeronaves.json da ANAC (RAB aberto).
 * Extrai owner (maior percentual em PROPRIETARIOSJSON) e operator (OPERADORESJSON).
 *
 * Uso:
 *   node scripts/build-anac-from-json.js <dados_aeronaves.json>
 *
 * Fonte: https://sistemas.anac.gov.br/dadosabertos/Aeronaves/RAB/dados_aeronaves.json
 */

const { readFileSync, existsSync } = require('fs');
const { PrismaClient }             = require('@prisma/client');

const jsonPath = process.argv[2];
if (!jsonPath || !existsSync(jsonPath)) {
  console.error('Uso: node scripts/build-anac-from-json.js <dados_aeronaves.json>');
  console.error('Baixe o arquivo em: https://sistemas.anac.gov.br/dadosabertos/Aeronaves/RAB/dados_aeronaves.json');
  process.exit(1);
}

async function main() {
  // Remove BOM se presente
  const raw  = readFileSync(jsonPath, 'utf-8').replace(/^﻿/, '');
  const data = JSON.parse(raw);
  const arr  = Array.isArray(data) ? data : Object.values(data)[0];

  if (!arr?.length) {
    console.error('JSON vazio ou formato não reconhecido.');
    process.exit(1);
  }

  console.log(`Total de registros no arquivo: ${arr.length}`);

  const rows = arr
    .filter(r => r.TPPOUSO === 'HELICOPTERO')
    .map(r => ({ registration: r.MARCA?.trim().toUpperCase() }))
    .filter(r => r.registration);

  console.log(`Helicópteros encontrados: ${rows.length}`);

  const prisma = new PrismaClient();
  let upserted = 0;
  try {
    for (const row of rows) {
      await prisma.anacRegistry.upsert({
        where:  { registration: row.registration },
        update: {},
        create: row,
      });
      upserted++;
      if (upserted % 500 === 0) process.stdout.write(`\r  ${upserted}/${rows.length}...`);
    }
    console.log(`\n✅ ${upserted} registros salvos em anac_registry`);
  } finally {
    await prisma.$disconnect();
  }
}

main().catch(err => { console.error(err); process.exit(1); });
