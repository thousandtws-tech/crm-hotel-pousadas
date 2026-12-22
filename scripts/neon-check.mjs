import { Client } from 'pg';
import { S3Client, PutObjectCommand, GetObjectCommand, DeleteObjectCommand } from '@aws-sdk/client-s3';
import {connectRealtime} from './neon-realtime.mjs';
import { rawSql } from '@neon/realtime/server';
import assert from 'node:assert/strict';

const env = process.env;
const url = new URL(env.DATABASE_URL_UNPOOLED);
url.searchParams.set('sslmode', 'verify-full');
const db = new Client({connectionString: url.href, connectionTimeoutMillis: 15000});
const id = crypto.randomUUID().replaceAll('-', '');
const table = 'crm_probe_' + id;
const s3 = new S3Client({endpoint: env.AWS_ENDPOINT_URL_S3, region: env.AWS_REGION, forcePathStyle: true,
  requestChecksumCalculation: 'WHEN_REQUIRED'});
const object = {Bucket: 'uploads', Key: 'health/' + id};
const rt = connectRealtime();
await db.connect();
try {
  await db.query('CREATE TABLE public.' + table + ' (id text primary key)');
  try {
    await db.query('INSERT INTO public.' + table + ' VALUES ($1)', [id]);
    assert.equal((await db.query('SELECT id FROM public.' + table)).rows[0].id, id);
    console.log('Postgres OK - insert/read');
    const sub = await rt.subscribe(rawSql('SELECT id FROM public.' + table));
    let changed = false;
    const result = Promise.withResolvers();
    const timer = setTimeout(() => result.reject(new Error('Realtime timeout')), 30000);
    try {
      sub.onChange(({data, error, status}) => {
        if (error) return result.reject(error);
        if (status !== 'live') return;
        if (!changed && data[0]?.id === id) {
          changed = true;
          db.query('UPDATE public.' + table + ' SET id=$1', [id + 'ok']).catch(result.reject);
        } else if (data[0]?.id === id + 'ok') result.resolve();
      });
      await result.promise;
      console.log('Realtime OK - initial snapshot + committed update');
    } finally {
      clearTimeout(timer);
      sub.unsubscribe();
    }
  } finally {
    rt.close();
    await db.query('DROP TABLE public.' + table);
  }
} finally {
  await db.end();
  await s3.send(new PutObjectCommand({...object, Body: id}));
  try {
    const {Body} = await s3.send(new GetObjectCommand(object));
    assert.equal(await Body.transformToString(), id);
  } finally {
    await s3.send(new DeleteObjectCommand(object));
    s3.destroy();
  }
  console.log('Storage OK - put/get/delete');
}
