// Original in-app wallpaper composed of local Lucide vector icons.
import fs from 'node:fs';
import {createRequire} from 'node:module';
import {fileURLToPath} from 'node:url';
const req=createRequire(new URL('../frontend/package.json',import.meta.url));
const R=req('react'),{renderToStaticMarkup}=req('react-dom/server'),icons=req('lucide-react');
const tiles=[
 ['Camera',15,17,39,-15],['Plane',97,12,29,18],['Coffee',150,25,32,-14],['Cloud',227,6,36,8],['Gamepad2',311,22,44,16],
 ['Music2',57,62,32,20],['Telescope',114,72,48,-12],['Lollipop',202,61,34,14],['Cat',269,70,43,-17],['Radio',337,90,35,-8],
 ['Gift',7,115,40,9],['Headphones',73,135,32,-16],['Bike',147,129,53,8],['Sparkles',235,130,27,-11],['Pizza',291,133,36,14],
 ['Leaf',347,161,33,12],['TentTree',23,185,48,-10],['Umbrella',99,194,41,13],['MessageCircle',179,190,35,-19],['Sailboat',249,184,47,9],
 ['IceCreamCone',307,213,36,-16],['Palmtree',5,254,36,16],['WandSparkles',69,256,42,-7],['Rocket',141,246,39,7],['Glasses',211,266,45,-8],['Bicycle',277,265,30,9],['Star',340,265,29,17]];
let body='';
for(const [name,x,y,s,r] of tiles){const Icon=icons[name]||icons.Star;body+='<g transform="translate('+x+' '+y+') rotate('+r+' '+s/2+' '+s/2+')">'+renderToStaticMarkup(R.createElement(Icon,{size:s,strokeWidth:1.05,color:'#777d76'}))+'</g>';}
for(let n=0;n<48;n++){const x=(n*89+43)%378,y=(n*71+29)%300;body+='<circle cx="'+x+'" cy="'+y+'" r="'+(n%3===0?1.8:1)+'" fill="none" stroke="#828681" stroke-width="1"/>';}
const path=fileURLToPath(new URL('../frontend/public/',import.meta.url));
fs.writeFileSync(path+'wallpaper.svg','<svg xmlns="http://www.w3.org/2000/svg" width="380" height="306" viewBox="0 0 380 306">'+body+'</svg>');
let stars='';for(let n=0;n<87;n++){const x=(n*173+31)%370,y=(n*109+11)%760;stars+='<circle cx="'+x+'" cy="'+y+'" r="'+(n%6===0?1:.5)+'" fill="#aec5cf" opacity="'+(.09+(n%5)*.045)+'"/>';}
fs.writeFileSync(path+'night.svg','<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 370 760" preserveAspectRatio="xMidYMid slice"><defs><linearGradient id="sky" x2=".8" y2="1"><stop stop-color="#08111a"/><stop offset="1" stop-color="#080c0f"/></linearGradient><linearGradient id="moon" x2="1" y2=".5"><stop stop-color="#536573" stop-opacity=".25"/><stop offset="1" stop-color="#afbec7" stop-opacity=".26"/></linearGradient></defs><rect width="370" height="760" fill="url(#sky)"/>'+stars+'<path d="M296 317a53 53 0 0 1-50 79 60 60 0 0 0 50-79Z" fill="url(#moon)"/></svg>');
