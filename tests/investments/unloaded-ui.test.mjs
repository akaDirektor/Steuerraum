import test from 'node:test';
import assert from 'node:assert/strict';
import {parseHTML} from 'linkedom';
import 'fake-indexeddb/auto';
test('a failed investment load shows no zero totals, ready results or empty full backup',async()=>{
 const {window,document}=parseHTML('<html><body><div id="view"></div></body></html>');
 globalThis.window=window;globalThis.document=document;
 window.getSteuerraumInvestmentsTransport=()=>({context:'load-failure',rootParts:['workspace','Investments'],graph:async()=>{throw Error('Connection unavailable');}});
 const {InvestmentsUI}=await import('../../investments/ui.js');
 await InvestmentsUI.open(document.querySelector('#view'));
 const root=document.querySelector('#view');
 assert.match(root.textContent,/Інвестиційні дані не завантажено/);
 assert.doesNotMatch(root.textContent,/0\.00 EUR|Звірок IBKR: 0 \/ 0/);
 assert.equal(root.querySelector('[data-invest-export]').hasAttribute('disabled'),true);
 assert.equal(root.querySelector('[data-invest-close]'),null);
 delete globalThis.window;delete globalThis.document;
});
