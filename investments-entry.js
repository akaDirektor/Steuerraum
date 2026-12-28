import {InvestmentsUI} from './investments/ui.js';
window.SteuerraumInvestments=InvestmentsUI;
const host=document.getElementById('view');
if(host?.dataset.investments==='active')void InvestmentsUI.open(host);
