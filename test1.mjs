import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { app, createAccount } from './app.mjs';
import { connect, disconnect } from './db.mjs';

test('registration, login, organization review and protected workspaces',async t => {
  delete process.env.MONGODB_URI;
  process.env.DATA_DIR = await mkdtemp(join(tmpdir(),'rescuebite-test-'));
  let server;
  t.after(async () => {
    if (server) await new Promise(resolve => server.close(resolve));
    await disconnect();
    await rm(process.env.DATA_DIR,{recursive:true,force:true});
  });
  await connect();
  server = await new Promise(resolve => {
    const listener = app.listen(0,'127.0.0.1',()=>resolve(listener));
  });
  async function request(path,expected,body,cookie) {
    const res = await fetch('http://127.0.0.1:'+server.address().port+'/api/'+path,{
      method:body?'POST':'GET',headers:{'Content-Type':'application/json',cookie:cookie || ''},
      body:body && JSON.stringify(body)
    });
    assert.equal(res.status,expected,path);
    return res;
  }
  const account = role => ({name:role,email:role+'@example.test',password:'phase-three-test',role,organization:role});
  const session = res => res.headers.get('set-cookie').split(';')[0];
  await request('business/listings',401);
  await request('register',400,account('admin'));
  await createAccount(account('admin'),true);
  const admin = session(await request('login',204,account('admin')));
  const consumer = session(await request('register',201,account('consumer')));
  await request('register',409,account('consumer'));
  await request('business/listings',403,null,consumer);
  await request('admin/organizations',403,null,consumer);
  for (const [role,path] of [['business','business/listings'],['ngo','ngo/claims']]) {
    const cookie = session(await request('register',201,account(role)));
    await request(path,403,null,cookie);
    const [org] = await (await request('admin/organizations',200,null,admin)).json();
    assert.equal(org.role,role);
    const review = 'admin/organizations/'+role+'/'+org._id;
    await request(review,403,{status:'verified'},cookie);
    await request(review,204,{status:'verified'},admin);
    await request(review,409,{status:'verified'},admin);
    await request(path,200,null,cookie);
    await request('logout',204,{},cookie);
    await request('me',401,null,cookie);
  }
  await request('login',401,{...account('consumer'),password:'wrong'});
  const again = session(await request('login',204,account('consumer')));
  assert.equal((await (await request('me',200,null,again)).json()).user.role,'consumer');
});
