import {appendFileSync} from 'node:fs';
import path from 'node:path';
// Loaded only by the integration test child. Reject any unexpected outbound request.
globalThis.fetch=async (input,init)=>{
  if(new URL(input).hostname!=='fcm.googleapis.com')throw Error('Unexpected provider');
  if(init.headers['Content-Encoding']!=='aes128gcm'||!init.headers.Authorization.startsWith('vapid ')||!init.body?.length)throw Error('Invalid provider request');
  appendFileSync(path.join(process.env.SORA_DATA_DIR,'push-attempts.log'),String(input)+'\n');
  return new Response(null,{status:input.endsWith('/expired')?410:201});
};
