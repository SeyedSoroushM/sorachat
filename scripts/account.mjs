import { initialize, closeStore, read } from '../server/store.mjs';
import { addAccount, newPassword, resetAccount } from '../server/auth.mjs';
const [action,username,name,...options]=process.argv.slice(2);
try {
  await initialize();
  if(action==='create' && username && name) {
    const password=newPassword();
    const account=await addAccount(username,name,password,options.includes('--admin'));
    console.log('Username: '+account.username+'\nPassword: '+password);
  } else if(action==='reset' && username) {
    const user=await read(db=>db.one('SELECT id FROM people WHERE username=?',username.toLowerCase()));
    if(!user) throw Error('Unknown username');
    const password=newPassword(); await resetAccount(user.id,password);
    console.log('Username: '+username+'\nPassword: '+password);
  } else { throw Error('Usage: node scripts/account.mjs create USERNAME "Display Name" [--admin] | reset USERNAME'); }
} catch(e) {console.error(e.message);process.exitCode=1;} finally {await closeStore();}
