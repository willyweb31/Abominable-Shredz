// Run with node tests/ready.cjs before uploading a build. Lists what still has to be filled in for the App Store.
const fs = require('node:fs');
const path = require('node:path');
const root = path.join(__dirname,'..'), read = f => fs.readFileSync(path.join(root,f),'utf8');
const problems = [];
const need = (ok, text) => { if(!ok) problems.push(text); };

const legal = ['privacy','terms','accessibility','support'].map(n => `web/legal/${n}.html`);
for(const token of ['LEGAL_NAME','CONTACT_EMAIL']){
  const files = legal.filter(f => read(f).includes(`[[${token}]]`));
  need(!files.length, `Replace [[${token}]] in ${files.join(', ')}`);
}
const project = read('ios/FallLineYeti.xcodeproj/project.pbxproj');
const ids = [...new Set([...project.matchAll(/PRODUCT_BUNDLE_IDENTIFIER = "?([^;"]+)"?;/g)].map(m => m[1]))];
need(ids.length === 1 && !ids[0].startsWith('com.example'), `Set your own bundle ID in Xcode (now ${ids.join(', ')})`);
need(!/DEVELOPMENT_TEAM = "";/.test(project), 'Choose your team under Signing & Capabilities in Xcode');
const products = [...read('ios/FallLineYeti/FirstChair.storekit').matchAll(/"productID"\s*:\s*"([^"]+)"/g)].map(m => m[1]);
const wanted = ['firstchair','husky','jacked','outlaw','rockstar','captain'].map(k => `${ids[0]}.${k}.v1`);
need(products.sort().join() === wanted.sort().join(), 'Make the product IDs in FirstChair.storekit start with your bundle ID');
// The privacy answers say nothing is collected. Hold the shipped files to that.
const swift = fs.readdirSync(path.join(root,'ios/FallLineYeti/Platform')).map(f => 'ios/FallLineYeti/Platform/'+f).concat('ios/FallLineYeti/GameViewController.swift');
const code = ['web/index.html','web/alpine.js','web/audio.js','web/sculpt.js','web/legal/legal.js',...swift];
for(const f of code) need(!/\bfetch\(|XMLHttpRequest|WebSocket\(|sendBeacon|URLSession|ASIdentifierManager|ATTrackingManager/.test(read(f)), `${f} can reach the network: review the privacy policy and App Privacy answers`);
need(/NSPrivacyTracking<\/key>\s*<false\/>/.test(read('ios/FallLineYeti/PrivacyInfo.xcprivacy')), 'The privacy manifest should say there is no tracking');

if(problems.length){ console.log('Not ready to upload yet:\n'+problems.map(p => '  - '+p).join('\n')); process.exit(1); }
console.log('Ready to upload');
