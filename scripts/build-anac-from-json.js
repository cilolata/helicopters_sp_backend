#!/usr/bin/env node
/**
 * Popula anac_registry a partir do dados_aeronaves.json da ANAC (RAB aberto).
 * Extrai owner (maior percentual em PROPRIETARIOS) e operator (primeiro em OPERADORES).
 *
 * Uso:
 *   node scripts/build-anac-from-json.js <dados_aeronaves.json>
 *
 * Fonte: https://sistemas.anac.gov.br/dadosabertos/Aeronaves/RAB/dados_aeronaves.json
 */

const { readFileSync, existsSync } = require('fs');
const { join }                     = require('path');
const { PrismaClient }             = require('@prisma/client');

const jsonPath = process.argv[2];
if (!jsonPath || !existsSync(jsonPath)) {
  console.error('Uso: node scripts/build-anac-from-json.js <dados_aeronaves.json>');
  console.error('Baixe o arquivo em: https://sistemas.anac.gov.br/dadosabertos/Aeronaves/RAB/dados_aeronaves.json');
  process.exit(1);
}

function parsePeople(str) {
  if (!str) return [];
  try {
    const v = typeof str === 'string' ? JSON.parse(str) : str;
    return Array.isArray(v) ? v : [];
  } catch { return []; }
}

function extractOwner(str) {
  const list = parsePeople(str);
  if (!list.length) return null;
  return list
    .filter(p => p.NOME)
    .sort((a, b) => parseFloat(b.PERCENTUAL || 0) - parseFloat(a.PERCENTUAL || 0))[0]?.NOME ?? null;
}

function extractOperator(str) {
  const list = parsePeople(str);
  return list.find(p => p.NOME)?.NOME ?? null;
}

async function main() {
  const raw  = JSON.parse(readFileSync(jsonPath, 'utf-8'));
  const data = Array.isArray(raw) ? raw : (raw.data ?? raw.records ?? Object.values(raw));

  if (!data.length) {
    console.error('JSON vazio ou formato não reconhecido.');
    process.exit(1);
  }

  const sample = data[0];
  const keys   = Object.keys(sample).map(k => k.toUpperCase());
  console.log(`Campos encontrados: ${keys.join(', ')}`);

  function field(row, ...names) {
    for (const n of names) {
      const k = Object.keys(row).find(k => k.toUpperCase() === n);
      if (k !== undefined) return row[k];
    }
    return undefined;
  }

  const rows = data
    .filter(row => {
      const tp = field(row, 'TP_POUSO', 'TIPO_POUSO');
      return typeof tp === 'string' && tp.toUpperCase().includes('HELICOPTERO');
    })
    .map(row => {
      const marca = field(row, 'MARCAS', 'MARCA')?.trim().toUpperCase();
      if (!marca) return null;
      return {
        registration: marca,
        owner:        extractOwner(field(row, 'PROPRIETARIOS', 'PROPRIETARIO')),
        model:        field(row, 'DS_MODELO', 'MODELO')?.trim() || null,
        operator:     extractOperator(field(row, 'OPERADORES', 'OPERADOR')),
      };
    })
    .filter(Boolean);

  console.log(`${rows.length} helicópteros encontrados — iniciando upsert...`);

  const prisma    = new PrismaClient();
  let   upserted  = 0;
  let   comOp     = 0;

  try {
    for (const row of rows) {
      await prisma.anacRegistry.upsert({
        where:  { registration: row.registration },
        update: { owner: row.owner, model: row.model, operator: row.operator },
        create: row,
      });
      upserted++;
      if (row.operator) comOp++;
    }
    console.log(`✅ ${upserted} registros salvos (${comOp} com operador preenchido)`);
  } finally {
    await prisma.$disconnect();
  }
}

main().catch(err => { console.error(err); process.exit(1); });
