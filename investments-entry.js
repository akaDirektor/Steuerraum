import {InvestmentsUI} from './investments/dividends-ui.js';
window.SteuerraumInvestments=InvestmentsUI;
const host=document.getElementById('view');
if(host?.dataset.investments==='active')void InvestmentsUI.open(host);
