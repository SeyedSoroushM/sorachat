// The hosted runtime uses one shared PostgreSQL database for every instance.
process.env.SORA_REQUIRE_POSTGRES='1';
process.env.NETLIFY='true';
if(!process.env.DATABASE_URL && !process.env.NETLIFY_DATABASE_URL){
  const {getConnectionString}=await import('@netlify/database');
  const url=await getConnectionString();
  if(!url)throw Error('Connect a Netlify Database or supply DATABASE_URL.');
  process.env.DATABASE_URL=url;
}
process.env.SORA_ORIGIN ||= process.env.CONTEXT==='deploy-preview' ? process.env.DEPLOY_PRIME_URL : 'https://chat.soravira.ir';
const {start}=await import('../../server/main.mjs');
await start();
