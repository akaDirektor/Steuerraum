'use strict';
const fs=require('node:fs'),path=require('node:path');
const root=path.resolve(process.argv[2]||'_site'),html=fs.readFileSync(path.join(root,'index.html'),'utf8'),missing=[];
for(const match of html.matchAll(/(?:src|href)=["']([^"']+)["']/g)){
 const ref=match[1].split(/[?#]/)[0];if(!ref||/^(?:[a-z]+:|\/\/)/i.test(ref)||! /\.(?:js|css|svg|png|webmanifest)$/i.test(ref))continue;
 const target=path.resolve(root,ref);if(!target.startsWith(root+path.sep)||!fs.existsSync(target)||!fs.statSync(target).isFile())missing.push(ref);
}
if(html.includes('data-tab="investments"')&&!fs.existsSync(path.join(root,'investments.js')))missing.push('investments.js');
if(missing.length){console.error('Missing published assets: '+missing.join(', '));process.exit(1);}
console.log('All index assets are included in the published site.');

