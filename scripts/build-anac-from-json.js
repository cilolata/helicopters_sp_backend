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

// A ANAC usa /\"\" como escape de aspas dentro de strings JSON
function parseAnacJson(str) {
  if (!str) return [];
  try {
    return JSON.parse(str.replace(/\/\"\"/g, '"'));
  } catch { return []; }
}

function extractOwner(str) {
  const list = parseAnacJson(str);
  return list
    .filter(p => p.NOME && p.NOME !== 'Indisponível')
    .sort((a, b) => parseFloat(b.PERCENTUAL || 0) - parseFloat(a.PERCENTUAL || 0))[0]?.NOME ?? null;
}

function extractOperator(str) {
  const list = parseAnacJson(str);
  return list.find(p => p.NOME && p.NOME !== 'Indisponível')?.NOME ?? null;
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
    .map(r => ({
      registration: r.MARCA?.trim().toUpperCase(),
      owner:        extractOwner(r.PROPRIETARIOSJSON),
      model:        r.DSMODELO?.trim() || null,
      operator:     extractOperator(r.OPERADORESJSON),
    }))
    .filter(r => r.registration);

  const comOwner = rows.filter(r => r.owner).length;
  const comOp    = rows.filter(r => r.operator).length;
  console.log(`Helicópteros encontrados: ${rows.length}`);
  console.log(`  Com proprietário: ${comOwner}`);
  console.log(`  Com operador:     ${comOp}`);

  const prisma = new PrismaClient();
  let upserted = 0;
  try {
    for (const row of rows) {
      await prisma.anacRegistry.upsert({
        where:  { registration: row.registration },
        update: { owner: row.owner, model: row.model, operator: row.operator },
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
