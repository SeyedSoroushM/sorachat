// Offline, platform-independent source build. No native binary or npm install required.
import fs from 'node:fs';
import {createHash} from 'node:crypto';
import path from 'node:path';
import {createRequire} from 'node:module';
import {fileURLToPath} from 'node:url';
import ts from './node_modules/typescript/lib/typescript.js';
const root=path.dirname(fileURLToPath(import.meta.url));
const dest=path.join(root,'dist');
const modules=[];const ids=new Map();
function resolve(name,parent){if(name==='lucide-react')return path.join(root,'node_modules/lucide-react/dist/cjs/lucide-react.js');if(name.startsWith('.')){const p=path.resolve(path.dirname(parent),name);for(const f of [p,p+'.ts',p+'.tsx',p+'.js',p+'.json',path.join(p,'index.js')])if(fs.existsSync(f)&&fs.statSync(f).isFile())return f;}return createRequire(parent).resolve(name)}
function visit(file){if(ids.has(file))return ids.get(file);const id=modules.length;ids.set(file,id);modules.push(null);let source=fs.readFileSync(file,'utf8');if(file.endsWith('.json'))source='module.exports='+source;
 if(/\.tsx?$/.test(file))source=ts.transpileModule(source,{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS,jsx:ts.JsxEmit.ReactJSX,esModuleInterop:true}}).outputText;
 source=source.replace(/process\.env\.NODE_ENV/g,'"production"').replace(/require\(["'][^"']+\.css["']\);?/g,'');
 source=source.replace(/require\((["'])([^"']+)\1\)/g,(_,q,name)=>'__require('+visit(resolve(name,file))+')');
 modules[id]=source;return id;
}
const entry=visit(path.join(root,'src/main.tsx'));
fs.rmSync(dest,{recursive:true,force:true});fs.cpSync(path.join(root,'public'),dest,{recursive:true});fs.mkdirSync(path.join(dest,'assets'),{recursive:true});
const bundle='/* SoraChat Workspace. Third-party notices: THIRD-PARTY-NOTICES.txt */\n(()=>{const __modules={'+modules.map((s,i)=>JSON.stringify(i)+':function(module,exports,__require){\n'+s+'\n}').join(',\n')+'};const __cache={};function __require(id){if(__cache[id])return __cache[id].exports;const m=__cache[id]={exports:{}};__modules[id](m,m.exports,__require);return m.exports;}__require('+entry+');})();';
fs.writeFileSync(path.join(dest,'assets/app.js'),bundle);fs.copyFileSync(path.join(root,'src/styles.css'),path.join(dest,'assets/app.css'));
console.log(`Offline build complete: ${modules.length} modules, ${(bundle.length/1024/1024).toFixed(2)} MB. No network used.`);

const fingerprint=createHash('sha256');
for(const name of ['assets/app.js','assets/app.css','appearance.js','index.html','manifest.webmanifest','wallpaper.svg','night.svg','icon.svg','icon-192.png','icon-512.png','assets/fonts/Vazir.woff2','sw.js']) fingerprint.update(fs.readFileSync(path.join(dest,name)));
const worker=path.join(dest,'sw.js');
fs.writeFileSync(worker, fs.readFileSync(worker,'utf8').replace('__BUILD__',fingerprint.digest('hex').slice(0,14)));
