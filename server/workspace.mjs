import { randomUUID, createHmac } from 'node:crypto';
import { read,write,notify,everyone,audience } from './store.mjs';
import { problem,textField } from './auth.mjs';
import { membership,picture,attachmentLimit,binaryFile,createRoom,sendMessage } from './messaging.mjs';

export const maxCall = 8;
function ice(user){
  const servers=JSON.parse(process.env.ICE_SERVERS||'[]');
  if(process.env.TURN_URLS && process.env.TURN_SECRET){
    const username=Math.floor(Date.now()/1000+14400)+':'+user;
    servers.push({urls:process.env.TURN_URLS.split(',').map(s=>s.trim()),username,credential:createHmac('sha1',process.env.TURN_SECRET).update(username).digest('base64')});
  }
  return servers;
}
export function callView(x) {
  return {id:x.id,conversationId:x.room,creatorId:x.creator,video:!!x.video,invited:JSON.parse(x.invited),joined:JSON.parse(x.joined),declined:JSON.parse(x.declined),ended:!!x.ended,answered:!!x.had_peer,startedAt:new Date(x.started).toISOString()};
}
export async function snapshot(id, pushKey, token='') {
  return read(async db=>{
    const people=await db.all(`SELECT p.id,p.username,p.name,p.about,p.admin,p.avatar_version AS avatar,p.visible,p.enabled,
      CASE WHEN p.visible=1 AND EXISTS(SELECT 1 FROM presence pr WHERE pr.person=p.id AND pr.last_seen>?) THEN 1 ELSE 0 END AS online,
      CASE WHEN p.visible=1 OR p.id=? THEN NULLIF(p.last_seen,0) ELSE NULL END AS last_seen
      FROM people p ORDER BY p.name`,Date.now()-55_000,id);
    const me=people.find(u=>u.id===id);
    const rooms=await db.all(`SELECT r.id,r.kind,r.title,r.owner,r.created,u.favorite,u.archived,u.pinned,u.muted,u.last_read,u.locked,
        m.seq AS last_seq,m.body AS last_body,m.created AS last_at,m.sender AS last_sender,m.system AS last_system,m.deleted AS last_deleted,f.mime AS last_mime,
        (SELECT COUNT(*) FROM messages n WHERE n.room=r.id AND n.seq>u.last_read AND n.sender<>u.person AND n.deleted=0 AND NOT EXISTS(SELECT 1 FROM hidden_messages h WHERE h.msg=n.id AND h.person=u.person)) AS unread
      FROM members u JOIN rooms r ON r.id=u.room
      LEFT JOIN messages m ON m.seq=(SELECT MAX(n.seq) FROM messages n WHERE n.room=r.id AND NOT EXISTS(SELECT 1 FROM hidden_messages h WHERE h.msg=n.id AND h.person=u.person))
      LEFT JOIN files f ON f.id=m.file_id WHERE u.person=? AND u.hidden=0 ORDER BY u.pinned DESC,COALESCE(m.created,r.created) DESC,r.id`,id);
    const links=await db.all('SELECT g.room,g.person,g.last_read,COALESCE(d.through_seq,0) AS delivered FROM members g LEFT JOIN deliveries d ON d.room=g.room AND d.person=g.person WHERE EXISTS(SELECT 1 FROM members u WHERE u.room=g.room AND u.person=?)',id);
    const unlocked=new Set((await db.all('SELECT room FROM room_unlocks WHERE person=? AND session_token=? AND expires>?',id,token,Date.now())).map(x=>x.room));
    const blocked=new Set((await db.all('SELECT target FROM blocks WHERE person=?',id)).map(x=>x.target));
    for(const r of rooms){
      r.unlocked=!r.locked||unlocked.has(r.id);
      if(!r.unlocked){r.last_body='';r.last_mime='';r.last_system=0;r.last_deleted=0;}
      const members=links.filter(m=>m.room===r.id), peers=members.filter(m=>m.person!==id);
      r.members=members.map(m=>m.person);
      r.blocked=r.kind==='direct'&&r.members.some(person=>person!==id&&blocked.has(person));
      r.delivered=members.find(m=>m.person===id)?.delivered||0;
      r.receipt=r.last_sender!==id||!r.last_seq?'':!peers.length||peers.every(m=>m.last_read>=r.last_seq)?'read':peers.every(m=>Math.max(m.last_read,m.delivered)>=r.last_seq)?'delivered':'sent';
    }
    const statuses=await db.all(`SELECT s.id,s.author,s.body,s.color,s.created,CASE WHEN s.picture='' THEN 0 ELSE 1 END AS picture,
      CASE WHEN EXISTS(SELECT 1 FROM story_views v WHERE v.story=s.id AND v.person=?) THEN 1 ELSE 0 END AS seen,
      CASE WHEN s.author=? THEN (SELECT COUNT(*) FROM story_views v WHERE v.story=s.id) ELSE 0 END AS views,
      CASE WHEN s.video_id IS NULL THEN 0 ELSE 1 END AS video,
      (SELECT emoji FROM story_reactions sr WHERE sr.story=s.id AND sr.person=?) AS myReaction,
      (SELECT COUNT(*) FROM story_reactions sr WHERE sr.story=s.id) AS reactions
      FROM stories s JOIN people p ON p.id=s.author WHERE s.expires>? AND p.enabled=1 ORDER BY s.created DESC`,id,id,id,Date.now());
    const channels=await db.all("SELECT r.id,r.title,r.owner,COUNT(m.person) AS followers FROM rooms r LEFT JOIN members m ON m.room=r.id WHERE r.kind='channel' GROUP BY r.id,r.title,r.owner ORDER BY r.title");
    const communities=await db.all(`SELECT DISTINCT c.* FROM communities c LEFT JOIN community_rooms g ON g.community=c.id LEFT JOIN members m ON m.room=g.room WHERE c.owner=? OR m.person=?`,id,id);
    const communityRooms=await db.all('SELECT g.* FROM community_rooms g JOIN members u ON g.room=u.room WHERE u.person=?',id);
    for(const c of communities)c.rooms=communityRooms.filter(g=>g.community===c.id).map(g=>g.room);
    const lists=await db.all('SELECT id,title FROM lists WHERE person=? ORDER BY title',id);
    const listRooms=await db.all('SELECT lr.* FROM list_rooms lr JOIN lists l ON l.id=lr.list_id WHERE l.person=?',id);
    for(const l of lists)l.rooms=listRooms.filter(r=>r.list_id===l.id).map(r=>r.room);
    const calls=(await db.all('SELECT c.* FROM calls c JOIN members m ON m.room=c.room WHERE m.person=? ORDER BY c.started DESC LIMIT 120',id)).map(callView).filter(c=>c.invited.includes(id));
    const readCalls=await db.one('SELECT through_time FROM call_reads WHERE person=?',id);
    const callsUnread=calls.filter(c=>c.creatorId!==id&&c.ended&&!c.joined.includes(id)&&new Date(c.startedAt).getTime()>(readCalls?.through_time||0)).length;
    return {me,people:people.map(({visible,...p})=>p),rooms,statuses,channels,communities,lists,calls,callsUnread,config:{iceServers:ice(id),maxCall,uploadBytes:attachmentLimit,pushKey}};
  });
}
export async function updateProfile(user,b) {
  await write(async db=>{
    if(b.name!==undefined)await db.run('UPDATE people SET name=? WHERE id=?',textField(b.name,72),user);
    if(b.about!==undefined)await db.run('UPDATE people SET about=? WHERE id=?',textField(b.about,180,true),user);
    if(b.visible!==undefined)await db.run('UPDATE people SET visible=? WHERE id=?',Number(b.visible===true),user);
    if(b.photo!==undefined){
      const img=picture(b.photo);await db.run('UPDATE people SET avatar=?,avatar_version=? WHERE id=?',img,img?Date.now():0,user);
    }
    await notify(db,await everyone(db));
  });
}
export async function story(user,b) {
  const body=textField(b.body||'',650,true), pic=picture(b.photo), id=randomUUID(), t=Date.now();
  // Video stays in the existing authenticated file store, with the same upload cap as messages.
  const video=b.video?binaryFile(b.video,Math.min(attachmentLimit,4*1024*1024)):null;
  if(video && !['video/mp4','video/webm'].includes(video.mime))problem(400,'fileType');
  if(!body&&!pic&&!video) problem(400,'empty');
  const color=['teal','violet','rose','forest','blue'].includes(b.color)?b.color:'teal';
  await write(async db=>{
    // Reap expired video payloads and stories before creating new content.
    const oldVideos=await db.all('SELECT video_id FROM stories WHERE expires<=? AND video_id IS NOT NULL',t);
    await db.run('DELETE FROM stories WHERE expires<=?',t);
    for(const old of oldVideos)await db.run('DELETE FROM files WHERE id=?',old.video_id);
    let videoId=null;
    if(video){videoId=randomUUID();await db.run('INSERT INTO files(id,name,mime,size,encoded) VALUES(?,?,?,?,?)',videoId,video.name,video.mime,video.size,video.encoded);}
    await db.run('INSERT INTO stories(id,author,body,color,picture,created,expires,video_id) VALUES(?,?,?,?,?,?,?,?)',id,user,body,color,pic,t,t+86400000,videoId);
    await notify(db,await everyone(db));
  });return {id};
}
export async function storyAction(user,id,action,value) {
  return write(async db=>{
    const s=await db.one('SELECT author,video_id FROM stories WHERE id=? AND expires>?',id,Date.now());if(!s)problem(404,'missing');
    if(action==='delete'&&s.author===user){
      await db.run('DELETE FROM stories WHERE id=?',id);
      if(s.video_id)await db.run('DELETE FROM files WHERE id=?',s.video_id);
    } else if(action==='view'){
      if(s.author!==user)await db.run('INSERT INTO story_views(story,person) VALUES(?,?) ON CONFLICT(story,person) DO NOTHING',id,user);
    } else if(action==='react'&&s.author!==user){
      const emoji=String(value||'');if(emoji && !['👍','❤️','😂','😮','😢','🙏','🎉','🔥','👏','💚','😍','💯'].includes(emoji))problem(400,'invalid');
      if(emoji)await db.run('INSERT INTO story_reactions(story,person,emoji,created) VALUES(?,?,?,?) ON CONFLICT(story,person) DO UPDATE SET emoji=excluded.emoji,created=excluded.created',id,user,emoji,Date.now());
      else await db.run('DELETE FROM story_reactions WHERE story=? AND person=?',id,user);
    }else problem(403,'notAllowed');
    await notify(db,action==='delete'?await everyone(db):[user,s.author]);
    return {ok:true};
  });
}
export async function storyReply(user,storyId,body){
  const target=await read(db=>db.one('SELECT s.author FROM stories s JOIN people p ON p.id=s.author WHERE s.id=? AND s.expires>? AND p.enabled=1',storyId,Date.now()));
  if(!target||target.author===user)problem(404,'missing');
  const text=textField(body.text||'',1000,true);
  if(!text&&!body.file)problem(400,'empty');
  const room=await createRoom(user,{kind:'direct',members:[target.author]});
  await sendMessage(user,{room:room.id,body:'↪ '+(text||'Status sticker'),file:body.file,client:'story:'+randomUUID()});
  return {room:room.id};
}
export async function collection(user,b,community) {
  const title=textField(b.title,70), rooms=[...new Set(Array.isArray(b.rooms)?b.rooms:[])];
  if(!rooms.length||rooms.length>150)problem(400,'invalidMembers');
  return write(async db=>{
    const id=randomUUID();
    for(const room of rooms){
      const r=await membership(db,room,user);
      if(community&&(r.kind!=='group'||r.owner!==user||await db.one('SELECT room FROM community_rooms WHERE room=?',room)))problem(400,'communityGroups');
    }
    if(community){
      await db.run('INSERT INTO communities(id,title,about,owner,created) VALUES(?,?,?,?,?)',id,title,textField(b.about||'',320,true),user,Date.now());
      for(const room of rooms)await db.run('INSERT INTO community_rooms(community,room) VALUES(?,?)',id,room);
    }else{
      await db.run('INSERT INTO lists(id,person,title) VALUES(?,?,?)',id,user,title);
      for(const room of rooms)await db.run('INSERT INTO list_rooms(list_id,room) VALUES(?,?)',id,room);
    }
    await notify(db,community?await everyone(db):[user]);return {id};
  });
}
export async function startCall(user,id,video) {
  return write(async db=>{
    const room=await membership(db,id,user), invited=await audience(db,id);
    if(!['direct','group'].includes(room.kind)||invited.length<2||invited.length>maxCall)problem(400,'callLimit');
    const old=await db.one('SELECT * FROM calls WHERE room=? AND ended=0 AND touched>? ORDER BY started DESC LIMIT 1',id,Date.now()-90_000);
    if(old)return callView(old);
    const call=randomUUID(), t=Date.now();
    const row=await db.one("INSERT INTO calls(id,room,creator,video,invited,joined,declined,started,touched) VALUES(?,?,?,?,?,'[]','[]',?,?) RETURNING *",call,id,user,Number(!!video),JSON.stringify(invited),t,t);
    const result=callView(row);await notify(db,invited,{type:'call',call:result});return result;
  });
}
export async function callAction(user,id,action,b) {
  return write(async db=>{
    const row=await db.one('SELECT * FROM calls WHERE id=?',id);if(!row)problem(404,'missing');
    const c=callView(row);
    if(!c.invited.includes(user))problem(403,'notAllowed');
    await membership(db,row.room,user);
    if(action==='signal'){
      if(c.ended||!c.joined.includes(user)||!c.joined.includes(b.to)||!['ice','offer','answer'].includes(b.signal?.type))problem(403,'notAllowed');
      await notify(db,[b.to],{type:'signal',callId:id,from:user,signal:b.signal});return {ok:true};
    }
    if(action==='ping'){
      if(!c.ended&&c.joined.includes(user))await db.run('UPDATE calls SET touched=? WHERE id=?',Date.now(),id);
      return {ok:true};
    }
    if(c.ended){if(action==='join')problem(409,'callEnded');return {ok:true};}
    if(action==='join'){
      if(Date.now()-row.touched>90_000)problem(409,'callEnded');
      c.joined=[...new Set([...c.joined,user])];c.declined=c.declined.filter(v=>v!==user);
      c.answered=c.answered||c.joined.length>1;
    }else if(['decline','leave'].includes(action)){
      const wasJoined=c.joined.includes(user);
      c.joined=c.joined.filter(v=>v!==user);c.declined=[...new Set([...c.declined,user])];
      c.ended=c.invited.length===2||((wasJoined||user===c.creatorId)&&!c.joined.length)||c.invited.every(v=>v===c.creatorId||c.declined.includes(v));
    }else problem(400,'invalid');
    await db.run('UPDATE calls SET joined=?,declined=?,ended=?,had_peer=?,touched=? WHERE id=?',JSON.stringify(c.joined),JSON.stringify(c.declined),Number(c.ended),Number(c.answered),Date.now(),id);
    await notify(db,c.invited,{type:'call',call:c});return {call:c};
  });
}
