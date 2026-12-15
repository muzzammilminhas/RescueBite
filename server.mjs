import express from 'express';
import { convertDue, closeMissedPickups } from './stock.mjs';
import { resolve } from 'node:path';
import { randomBytes } from 'node:crypto';
import { app, createAccount } from './app.mjs';
import { connect, disconnect } from './db.mjs';

try {
  const demo=process.argv.includes('--demo');
  app.locals.demo=demo;
  await connect({temporary:demo});
  if(demo){
    const {seedDemo}=await import('./demo.mjs');
    const {password}=await seedDemo();
    console.log('Course demo logins: buyer, bakery, ngo or admin @demo.test');
    console.log('Password for this demo session:',password);
  }
  await convertDue();
  await closeMissedPickups();
  const adminIndex = process.argv.indexOf('--create-admin');
  if (adminIndex >= 0) {
    const password = randomBytes(18).toString('base64url');
    await createAccount({name:'Administrator',email:process.argv[adminIndex+1],password},true);
    console.log('Administrator created. Save this password privately:',password);
  }
  if (process.argv.includes('--dev')) {
    const { createServer } = await import('vite');
    const vite = await createServer({server:{middlewareMode:true,hmr:false},appType:'spa'});
    app.use(vite.middlewares);
  } else {
    app.use(express.static(resolve('dist')));
    app.get('/',(req,res) => res.sendFile(resolve('dist/index.html')));
  }
  const host=process.env.NODE_ENV === 'production' ? '0.0.0.0' : '127.0.0.1';
  const server = app.listen(Number(process.env.PORT || (demo?3100:3000)),host,() =>
    console.log('RescueBite is running at http://127.0.0.1:'+server.address().port));
  const conversionTimer = setInterval(() => {
    Promise.all([convertDue(),closeMissedPickups()]).catch(err => console.error('Stock maintenance failed:',err.message));
  }, 5000);
  async function stop() {
    clearInterval(conversionTimer);
    server.close();
    await disconnect();
    process.exit(0);
  }
  process.once('SIGINT',stop);
  process.once('SIGTERM',stop);
} catch (err) {
  console.error(err.message);
  await disconnect();
  process.exitCode = 1;
}
