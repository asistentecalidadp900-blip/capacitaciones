const fs = require('fs');
const path = require('path');
const { Pool, types } = require('pg');
const bcrypt = require('bcryptjs');

types.setTypeParser(1082, (v) => v);               // DATE como texto AAAA-MM-DD
types.setTypeParser(1700, (v) => Number(v));       // NUMERIC como número

const pool = new Pool({ connectionString: process.env.DATABASE_URL });
pool.on('error', (e) => console.error('Error de base de datos:', e.message));

const q = async (sql, params) => (await pool.query(sql, params)).rows;

async function tx(fn) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const result = await fn(async (sql, params) => (await client.query(sql, params)).rows);
    await client.query('COMMIT');
    return result;
  } catch (e) {
    await client.query('ROLLBACK');
    throw e;
  } finally {
    client.release();
  }
}

const EMPRESAS = [
  ...['Papiros', 'La Perla', 'Carnaval', 'Las Torres', 'Cevillar', 'Inteligencia Vial', 'P900',
    'La 27', 'Nuestro Atlántico', 'Barbosa', 'Ferrocarril', 'Malecón'].map((n) => ['CDA', n]),
  ['CRC', 'Papiros'],
];

async function iniciar() {
  await pool.query(fs.readFileSync(path.join(__dirname, 'schema.sql'), 'utf8'));
  const [{ total }] = await q('SELECT count(*)::int AS total FROM empresas');
  if (total === 0) {
    for (const [tipo, nombre] of EMPRESAS) {
      const logo = nombre === 'Inteligencia Vial'
        ? fs.readFileSync(path.join(__dirname, '..', 'logos', 'inteligencia-vial.png')) : null;
      await q('INSERT INTO empresas (tipo, nombre, logo) VALUES ($1,$2,$3) ON CONFLICT DO NOTHING', [tipo, nombre, logo]);
    }
  }
  const [{ admins }] = await q('SELECT count(*)::int AS admins FROM admins');
  if (admins === 0) {
    const { ADMIN_USER, ADMIN_PASSWORD, ADMIN_NAME } = process.env;
    if (!ADMIN_USER || !ADMIN_PASSWORD || ADMIN_PASSWORD.length < 8) {
      throw new Error('Define ADMIN_USER y ADMIN_PASSWORD (mínimo 8 caracteres) para crear el primer administrador.');
    }
    await q('INSERT INTO admins (usuario, nombre, clave_hash) VALUES ($1,$2,$3)', [ADMIN_USER.trim().toLowerCase(),
      (ADMIN_NAME || ADMIN_USER).trim(), await bcrypt.hash(ADMIN_PASSWORD, 10)]);
  }
}

module.exports = { pool, q, tx, iniciar };
