// Netlify Function: tutte le rotte /api/*
import pg from 'pg';
import { createHandler } from '../lib/core.mjs';
import { PROMISE_IDS, PROMISE_KW } from '../lib/promise-ids.mjs';

const connectionString = process.env.DATABASE_URL || process.env.NETLIFY_DATABASE_URL;
const pool = connectionString
  ? new pg.Pool({ connectionString, max: 3, ssl: /localhost|127\.0\.0\.1/.test(connectionString) ? false : { rejectUnauthorized: false } })
  : null;

const handler = pool ? createHandler({ pool, env: process.env, promiseIds: PROMISE_IDS, promiseKw: PROMISE_KW }) : null;

export default async (req) => {
  if (!handler) return new Response(JSON.stringify({ error: 'Database non configurato (DATABASE_URL)' }), { status: 503, headers: { 'content-type': 'application/json' } });
  return handler(req);
};

export const config = { path: '/api/*' };
