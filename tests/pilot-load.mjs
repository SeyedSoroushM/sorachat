import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {randomBytes} from 'node:crypto';
import {once} from 'node:events';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import WebSocket from '../server/vendor/ws/wrapper.mjs';

const root=path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const temp=await fs.mkdtemp(path.join(os.tmpdir(),'sora-pilot-'));
const password=randomBytes(20).toString('base64url');
const env={...process.env,PORT:'0',HOST:'127.0.0.1',SORA_DATA_DIR:temp,NETLIFY:'',DATABASE_URL:'',NETLIFY_DATABASE_URL:'',
  SORA_REQUIRE_POSTGRES:'',TLS_CERT:'',TLS_KEY:'',SORA_ORIGIN:'',SORA_PUSH_SUBJECT:'',SORA_ADMIN_USER:'pilotadmin',SORA_ADMIN_NAME:'Load test',SORA_ADMIN_PASSWORD:password};
const child=spawn(process.execPath,['server/main.mjs'],{cwd:root,env,stdio:['ignore','pipe','pipe']});
const clients=[], sockets=[], ids=new Set();
let url='',room='';
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
async function batches(items,size,work){
  for(let i=0;i<items.length;i+=size)await Promise.all(items.slice(i,i+size).map(work));
}
async function request(route,cookie,body){
  const res=await fetch(url+'/api'+route,{method:body===undefined?'GET':'POST',
    headers:{...(cookie?{Cookie:cookie}:{}),...(body===undefined?{}:{'Content-Type':'application/json'})},
    body:body===undefined?undefined:JSON.stringify(body)});
  const data=await res.json();assert.ok(res.ok,route+' '+JSON.stringify(data.error));return {data,cookie:res.headers.get('set-cookie')?.split(';')[0]};
}
try{
  url=await new Promise((resolve,reject)=>{
    const timer=setTimeout(()=>reject(Error('server did not start')),10000);
    child.once('error',reject);child.once('exit',()=>{clearTimeout(timer);reject(Error('server exited'));});
    child.stdout.on('data',x=>{const m=x.toString().match(/listening on (127\.0\.0\.1:\d+)/);if(m){clearTimeout(timer);resolve('http://'+m[1]);}});
  });
  const admin=(await request('/login',null,{username:'pilotadmin',password})).cookie;
  await batches(Array.from({length:100},(_,i)=>'load.'+String(i+1).padStart(3,'0')),4,async username=>{
    const {data}=await request('/admin/accounts',admin,{username,name:username});
    const {cookie}=await request('/login',null,{username,password:data.password});
    clients.push({id:data.account.id,cookie,received:new Set()});
  });
  room=(await request('/rooms',clients[0].cookie,{kind:'group',title:'Temporary load test',members:clients.slice(1).map(c=>c.id)})).data.id;
  await batches(clients,12,async c=>{
    const ws=new WebSocket(url.replace('http:','ws:')+'/hubs/chat',{origin:url,headers:{Cookie:c.cookie}});sockets.push(ws);
    await new Promise((resolve,reject)=>{
      const timer=setTimeout(()=>reject(Error('socket did not become ready')),12000);
      ws.on('error',reject);
      ws.on('message',buffer=>{const e=JSON.parse(buffer);if(e.type==='ready'){clearTimeout(timer);resolve();}
        if(e.type==='message'&&e.room===room)c.received.add(e.id);});
    });
  });
  const started=Date.now();
  await Promise.all(clients.map(async(c,i)=>{
    const {data}=await request('/messages',c.cookie,{room,body:'Functional load message '+i,client:'pilot-'+i});ids.add(data.id);
  }));
  assert.equal(ids.size,100);
  const deadline=Date.now()+25000;
  while(clients.some(c=>c.received.size<100)&&Date.now()<deadline)await sleep(50);
  for(const client of clients){assert.equal(client.received.size,100);for(const id of ids)assert.ok(client.received.has(id));}
  const elapsed=Date.now()-started;
  const h=(await request('/messages?room='+room,clients[0].cookie)).data;
  const tail=(await request('/messages?room='+room+'&before='+h.items[0].seq,clients[0].cookie)).data;
  assert.equal(h.items.length+tail.items.length,100);
  console.log('PASS | 100 authenticated clients | 100 concurrent sends | 10,000 live event deliveries | '+elapsed+' ms from sending to all events on this run');
}finally{
  for(const ws of sockets)ws.terminate();
  if(child.exitCode===null){const done=once(child,'exit');child.kill();await done;}
  await fs.rm(temp,{recursive:true,force:true});
}
