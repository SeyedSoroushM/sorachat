import { randomBytes, randomUUID, createHash, timingSafeEqual, scrypt as derive } from 'node:crypto';
import { promisify } from 'node:util';
import { write, read, notify, everyone } from './store.mjs';
const scrypt = promisify(derive);
const params = {N:32768,r:8,p:1,maxmem:64*1024*1024};
const fake = '0'.repeat(32)+':'+ '0'.repeat(128);
export function problem(status, code) { throw Object.assign(new Error(code),{status,code}); }
export function textField(v, max, empty=false) {
  if (typeof v !== 'string' || v.trim().length > max || (!empty && !v.trim())) problem(400,'invalid');
  return v.trim();
}
export const tokenHash = t => createHash('sha256').update(t).digest('hex');
export const newPassword = () => randomBytes(18).toString('base64url');
function validPass(p) { if(typeof p!=='string'||p.length<12||Buffer.byteLength(p)>256) problem(400,'passwordLength'); }
async function hash(p) {
  validPass(p);
  const salt=randomBytes(16).toString('hex');
  return salt+':'+(await scrypt(p,salt,64,params)).toString('hex');
}
async function matches(p, stored) {
  const [salt,value]=(stored || fake).split(':');
  const result=await scrypt(p,salt,64,params);
  return timingSafeEqual(result,Buffer.from(value,'hex'));
}
export async function addAccount(username,name,password,admin=false,firstOnly=false) {
  username=textField(username,48).toLowerCase();
  if(!/^[a-z0-9][a-z0-9._-]{2,47}$/.test(username)) problem(400,'usernameRules');
  name=textField(name,72);
  const encoded=await hash(password);
  return write(async db=>{
    if(firstOnly && await db.one('SELECT id FROM people LIMIT 1')) return null;
    if(await db.one('SELECT id FROM people WHERE username=?',username)) problem(409,'usernameTaken');
    const id=randomUUID(), room=randomUUID(), now=Date.now();
    await db.run('INSERT INTO people(id,username,name,hash,admin,created) VALUES(?,?,?,?,?,?)',id,username,name,encoded,admin?1:0,now);
    await db.run("INSERT INTO rooms(id,kind,title,owner,pair_key,created) VALUES(?,'saved','',?,?,?)",room,id,'self:'+id,now);
    await db.run('INSERT INTO members(room,person,pinned) VALUES(?,?,1)',room,id);
    await notify(db,await everyone(db));
    return {id,username,name,admin};
  });
}
export async function resetAccount(id,password) {
  const encoded=await hash(password);
  return write(async db=>{
    if(!await db.one('SELECT id FROM people WHERE id=?',id)) problem(404,'missing');
    await db.run('UPDATE people SET hash=? WHERE id=?',encoded,id);
    await db.run('DELETE FROM sessions WHERE person=?',id);
    await notify(db,[id],{type:'recheck'});
  });
}
export async function verifyOwnPassword(id,password){
  await throttle('room-password:'+id,8,300000);
  if(typeof password!=='string'||Buffer.byteLength(password)>256)problem(403,'credentials');
  const row=await read(db=>db.one('SELECT hash FROM people WHERE id=? AND enabled=1',id));
  if(!row||!await matches(password,row.hash))problem(403,'credentials');
  return true;
}
export async function changeOwn(id,oldPass,newPass) {
  const prior=await read(db=>db.one('SELECT hash FROM people WHERE id=?',id));
  if(!prior||typeof oldPass!=='string'||Buffer.byteLength(oldPass)>256||!await matches(oldPass,prior.hash)) problem(403,'credentials');
  const encoded=await hash(newPass);
  await write(async db=>{
    if(!(await db.one('UPDATE people SET hash=? WHERE id=? AND hash=? RETURNING id',encoded,id,prior.hash))) problem(409,'retry');
    await db.run('DELETE FROM sessions WHERE person=?',id);
    await notify(db,[id],{type:'recheck'});
  });
}
export async function throttle(bucket, limit, windowMs) {
  const now=Date.now();
  const hits=await write(async db=> (await db.one(`INSERT INTO throttles(bucket,hits,until_at) VALUES(?,1,?) ON CONFLICT(bucket) DO UPDATE SET hits=CASE WHEN throttles.until_at<=? THEN 1 ELSE throttles.hits+1 END, until_at=CASE WHEN throttles.until_at<=? THEN excluded.until_at ELSE throttles.until_at END RETURNING hits`,tokenHash(bucket),now+windowMs,now,now)).hits);
  if(hits>limit) problem(429,'slowDown');
}
export async function login(username,password,address,agent) {
  username=String(username||'').trim().toLowerCase().slice(0,48);
  await throttle('login:'+address,300,600000);
  await throttle('account:'+address+':'+username,12,600000);
  if(typeof password!=='string'||Buffer.byteLength(password)>256) problem(401,'credentials');
  const p=await read(db=>db.one('SELECT id,hash,enabled FROM people WHERE username=?',username));
  const ok=await matches(password,p?.hash);
  if(!p?.enabled||!ok) problem(401,'credentials');
  const raw=randomBytes(32).toString('hex'), now=Date.now();
  await write(async db=>{
    if(!(await db.one('SELECT id FROM people WHERE id=? AND enabled=1 AND hash=?',p.id,p.hash))) problem(401,'credentials');
    const prior=await db.all('SELECT token FROM sessions WHERE person=? AND expires>?',p.id,now);
    const token=tokenHash(raw);
    await db.run('UPDATE people SET last_seen=? WHERE id=?',now,p.id);
    await db.run('INSERT INTO sessions(token,person,expires,last_seen,agent) VALUES(?,?,?,?,?)',token,p.id,now+7*86400000,now,agent.slice(0,250));
    for (const s of prior)
      await db.run('INSERT INTO security_alerts(id,person,session_token,agent,created) VALUES(?,?,?,?,?)',randomUUID(),p.id,s.token,agent.slice(0,250),now);
    if(prior.length)await notify(db,[p.id],{type:'security'});
  });
  return {raw, person:p.id, token:tokenHash(raw)};
}
export function cookie(req) {
  const raw=/(?:^|;\s*)sora_session=([a-f0-9]{64})(?:;|$)/.exec(req.headers.cookie||'')?.[1];
  return raw?tokenHash(raw):'';
}
export async function identity(token) {
  if(!token) return null;
  return read(db=>db.one('SELECT p.id,p.admin,p.username FROM people p JOIN sessions s ON p.id=s.person WHERE s.token=? AND s.expires>? AND p.enabled=1',token,Date.now()));
}
export async function bootstrapAdmin() {
  if(!process.env.SORA_ADMIN_USER && !process.env.SORA_ADMIN_PASSWORD) return;
  if(await read(db=>db.one('SELECT id FROM people LIMIT 1'))) return;
  await addAccount(process.env.SORA_ADMIN_USER, process.env.SORA_ADMIN_NAME || 'Administrator',process.env.SORA_ADMIN_PASSWORD,true,true);
}
