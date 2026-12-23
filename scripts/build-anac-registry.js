#!/usr/bin/env node
/**
 * Processa o CSV de aeronaves da ANAC e popula a tabela anac_registry no banco de dados.
 *
 * Uso:
 *   node scripts/build-anac-registry.js <dados_aeronaves.csv>
 *
 * Filtra apenas helicópteros (TP_POUSO = HELICOPTERO) e faz upsert por matrícula.
 */

const { createReadStream, existsSync } = require('fs');
const { createInterface }              = require('readline');
const { PrismaClient }                 = require('@prisma/client');

const csvPath = process.argv[2];
if (!csvPath || !existsSync(csvPath)) {
  console.error('Uso: node scripts/build-anac-registry.js <dados_aeronaves.csv>');
  process.exit(1);
}

function splitCsv(line) {
  const cols    = [];
  let   current = '';
  let   inQ     = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQ && line[i + 1] === '"') { current += '"'; i++; }
      else                             { inQ = !inQ; }
      continue;
    }
    if (ch === ';' && !inQ) { cols.push(current); current = ''; continue; }
    current += ch;
  }
  cols.push(current);
  return cols;
}


async function main() {
  const prisma = new PrismaClient();

  try {
    const rl = createInterface({ input: createReadStream(csvPath), crlfDelay: Infinity });

    const rows = [];
    let lineNo = 0;
    let marcasIdx = -1, clsIdx = -1;

    for await (const raw of rl) {
      const line = raw.trimEnd();
      lineNo++;

      if (lineNo === 1) continue;

      if (lineNo === 2) {
        const cols = line.split(';').map(c => c.replace(/"/g, '').trim().toUpperCase());
        marcasIdx  = cols.indexOf('MARCAS');
        clsIdx     = cols.indexOf('TP_POUSO');
        if (marcasIdx === -1 || clsIdx === -1) {
          console.error('Colunas não encontradas:', cols.join(', '));
          process.exit(1);
        }
        continue;
      }

      if (!line) continue;

      const cols  = splitCsv(line);
      const marca = cols[marcasIdx]?.trim().toUpperCase();
      const cls   = cols[clsIdx]?.trim().toUpperCase();

      if (marca && cls === 'HELICOPTERO') {
        rows.push({ registration: marca });
      }
    }

    console.log(`${rows.length} helicópteros encontrados no CSV — iniciando upsert...`);

    let upserted = 0;
    for (const row of rows) {
      await prisma.anacRegistry.upsert({
        where:  { registration: row.registration },
        update: {},
        create: row,
      });
      upserted++;
    }

    console.log(`✅ ${upserted} registros salvos em anac_registry`);
  } finally {
    await prisma.$disconnect();
  }
}

main().catch(err => { console.error(err); process.exit(1); });
