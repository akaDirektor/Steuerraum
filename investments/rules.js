export const RULE_VERSION='DE-private-2026-12-28-v2';
export const SOURCES={estg20:'https://www.gesetze-im-internet.de/estg/__20.html',estg23:'https://www.gesetze-im-internet.de/estg/__23.html',inv18:'https://www.gesetze-im-internet.de/invstg_2018/__18.html',inv19:'https://www.gesetze-im-internet.de/invstg_2018/__19.html',inv20:'https://www.gesetze-im-internet.de/invstg_2018/__20.html',bmfFx:'https://www.bundesfinanzministerium.de/Content/DE/Downloads/BMF_Schreiben/Steuerarten/Abgeltungsteuer/2025-05-14-einzelfragen-zur-abgeltungsteuer.pdf?__blob=publicationFile&v=6',elster:year=>'https://www.elster.de/elsterweb/helpGlobal?themaGlobal=help_est_ufa_10_'+year};
// Year of fund performance, not the year of deemed receipt. Historic rates must
// remain part of each closed report, even when a newer ruleset is released.
export const YEARS={
 '2021':{basiszins:'-0.0045',receiptDate:'2022-01-03',saverAllowance:'801',basisSource:'BMF 06.01.2021, BStBl I 2021 S. 56'},
 '2022':{basiszins:'-0.0005',receiptDate:'2023-01-02',saverAllowance:'801',basisSource:'BMF 07.01.2022, BStBl I 2022 S. 122'},
 '2023':{basiszins:'0.0255',receiptDate:'2024-01-02',saverAllowance:'1000',basisSource:'BMF 04.01.2023, BStBl I 2023 S. 178'},
 '2024':{basiszins:'0.0229',receiptDate:'2025-01-02',saverAllowance:'1000',basisSource:'BMF 05.01.2024, BStBl I 2024 S. 154'},
 '2025':{basiszins:'0.0253',receiptDate:'2026-01-02',saverAllowance:'1000',basisSource:'BMF 10.01.2025, BStBl I 2025 S. 273'},
 '2026':{basiszins:'0.032',receiptDate:'2027-01-04',saverAllowance:'1000',basisSource:'BMF 13.01.2026, IV C 1 - S 1980/00230/012/001'}
};
export const FUND_EXEMPTIONS={equity:'0.30',mixed:'0.15',realEstate:'0.60',foreignRealEstate:'0.80',other:'0'};
export function rulesFor(year){const r=YEARS[String(year)];return r?{year:String(year),version:RULE_VERSION,...r,formSource:SOURCES.elster(year),legalSources:[SOURCES.estg20,SOURCES.inv18,SOURCES.inv19,SOURCES.inv20],note:'Враховувати стан попередньої декларації, перехідні норми та підтвердження консультанта; тарифи не визначають остаточний податок сім’ї.'}:null;}
