import test from 'node:test';
import assert from 'node:assert/strict';
import {elapsedDays,interestEstimate} from '../src/lib/interest.mjs';
const p={principal:100000,rate:12,days:365};
test('simple interest one year',()=>{assert.equal(interestEstimate(p).interest,12000);assert.equal(interestEstimate(p).total,112000)});
test('monthly compound interest',()=>{const r=interestEstimate({...p,method:'compound',frequency:12});assert.ok(Math.abs(r.total-112682.5030132)<0.0001)});
test('annual compounding and leap year convention',()=>{assert.equal(elapsedDays('2024-01-01','2025-01-01'),366);assert.ok(Math.abs(interestEstimate({...p,method:'compound',frequency:1}).total-112000)<1e-7)});
test('zero duration and zero rate',()=>{assert.equal(interestEstimate({...p,days:0}).interest,0);assert.equal(interestEstimate({...p,rate:0,method:'compound'}).interest,0)});
test('fractional periods',()=>{const r=interestEstimate({...p,days:30,method:'compound',frequency:12});assert.ok(Math.abs(r.interest-100000*((1.01)**(12*30/365)-1))<1e-8)});
test('calendar validation',()=>{assert.throws(()=>elapsedDays('2023-02-29','2023-03-01'));assert.throws(()=>elapsedDays('2024-03-01','2024-02-29'));assert.equal(elapsedDays('2024-02-29','2024-03-01'),1)});
test('reject invalid and excessive inputs',()=>{for(const x of [{principal:0},{principal:NaN},{rate:-1},{days:1.5},{method:'unknown'},{method:'compound',frequency:3},{rate:1000,days:100000,method:'compound'}])assert.throws(()=>interestEstimate({...p,...x}))});

import {msmeDueDate,msmeEstimate} from '../src/lib/msme-interest.mjs';
const inv={id:'A',amount:100000,acceptance:'2025-01-01',terms:null};
const bank={from:'2025-01-01',to:'2026-01-01',rate:6,source:'Synthetic test only'};
test('MSME appointed day and maximum terms',()=>{assert.deepEqual(msmeDueDate('2025-01-01',null),{due:'2025-01-16',defaultDate:'2025-01-17'});assert.equal(msmeDueDate('2025-01-01',45).defaultDate,'2025-02-16');assert.throws(()=>msmeDueDate('2025-01-01',46))});
test('MSME monthly rests',()=>{const r=msmeEstimate([inv],[bank],'2025-03-17').rows[0];const a=100000*.18*31/365,b=(100000+a)*.18*28/365;assert.ok(Math.abs(r.interest-a-b)<1e-8)});
test('MSME changes within a rest',()=>{const r=msmeEstimate([inv],[{...bank,to:'2025-02-01'},{...bank,from:'2025-02-01',rate:5}],'2025-02-17').rows[0];assert.ok(Math.abs(r.interest-100000*(.18*15+.15*16)/365)<1e-8)});
test('MSME coverage and multiple invoices',()=>{assert.throws(()=>msmeEstimate([inv],[],'2025-02-17'),/coverage/);assert.throws(()=>msmeEstimate([inv],[bank,bank],'2025-02-17'),/overlap/);assert.equal(msmeEstimate([inv],[],'2025-01-16').totals.interest,0);assert.equal(msmeEstimate([inv,{...inv,id:'B'}],[bank],'2025-02-17').totals.principal,200000)});
test('MSME month-end clamp',()=>{const r=msmeEstimate([{...inv,acceptance:'2025-01-30',terms:0}],[bank],'2025-03-31').rows[0];const a=100000*.18*28/365,b=(100000+a)*.18*31/365;assert.ok(Math.abs(r.interest-a-b)<1e-8)});

import {readFileSync} from 'node:fs';
import {historicalRatePeriods} from '../src/lib/rbi-rates.mjs';
const history=JSON.parse(readFileSync(new URL('../src/data/rbi-bank-rates.json',import.meta.url),'utf8'));
test('RBI history is ordered, sourced and continuous',()=>{const r=historicalRatePeriods(history,history.coverageStart,history.endExclusive);assert.equal(r.length,history.changes.length);assert.equal(r[0].rate,6);assert.equal(r.at(-1).rate,6.25);assert.ok(r.every((p,i)=>i===0||p.from===r[i-1].to));assert.ok(r.every(p=>p.url.startsWith('https://')&&p.source.includes('RBI')))});
test('RBI 2025 rate transitions and clipping',()=>{const r=historicalRatePeriods(history,'2025-04-08','2025-06-07');assert.deepEqual(r.map(p=>[p.from,p.to,p.rate]),[['2025-04-08','2025-04-09',6.5],['2025-04-09','2025-06-06',6.25],['2025-06-06','2025-06-07',5.75]])});
test('RBI history rejects extrapolation',()=>{assert.throws(()=>historicalRatePeriods(history,'2006-10-01','2006-10-03'),/coverage/);assert.throws(()=>historicalRatePeriods(history,history.verifiedThrough,'2026-12-31'),/coverage/)});
test('RBI automatic rates integrate with MSME model',()=>{const r=msmeEstimate([inv],historicalRatePeriods(history,'2025-01-17','2025-01-27'),'2025-01-27');assert.ok(Math.abs(r.totals.interest-100000*.2025*10/365)<1e-8)});
test('RBI December 2026 exact rate boundary and provenance',()=>{
 const r=historicalRatePeriods(history,'2026-12-03','2026-12-05');
 assert.deepEqual(r.map(p=>[p.from,p.to,p.rate]),[['2026-12-03','2026-12-04',5.75],['2026-12-04','2026-12-05',6.25]]);
 assert.match(r[1].source,/RBI\/2026-27\/324/);
 assert.equal(r[1].url,'https://www.rbi.org.in/scripts/NotificationUser.aspx?Id=13777&Mode=0');
});
test('RBI November cutoff extension and new inclusive boundary',()=>{
 assert.deepEqual(historicalRatePeriods(history,'2026-11-26','2026-11-28').map(p=>p.rate),[5.75]);
 assert.equal(history.verifiedThrough,'2026-12-29');
 assert.equal(history.endExclusive,'2026-12-30');
 assert.deepEqual(historicalRatePeriods(history,'2026-12-29','2026-12-30').map(p=>p.rate),[6.25]);
 assert.throws(()=>historicalRatePeriods(history,'2026-12-29','2026-12-31'),/coverage/);
});
test('Section 16 worked example across December rate change and monthly rest',()=>{
 const rates=historicalRatePeriods(history,'2026-11-17','2026-12-29');
 const row=msmeEstimate([{id:'RR-SECTION16-EXAMPLE',amount:100000,acceptance:'2026-11-01',terms:null}],rates,'2026-12-29').rows[0];
 const a=100000*0.1725*17/365,b=100000*0.1875*13/365,c=(100000+a+b)*0.1875*12/365;
 assert.equal(row.due,'2026-11-16');assert.equal(row.defaultDate,'2026-11-17');
 assert.deepEqual(row.ledger.map(p=>[p.days,p.bankRate,p.rest]),[[17,5.75,false],[13,6.25,true],[12,6.25,false]]);
 assert.ok(Math.abs(row.interest-a-b-c)<1e-8);assert.equal(row.interest.toFixed(2),'2096.74');assert.equal(row.total.toFixed(2),'102096.74');
});

import {msmeCsv,csvCell} from '../src/lib/msme-export.mjs';
test('principal-only payment splits accrual at payment date',()=>{const r=msmeEstimate([{...inv,payments:[{date:'2025-01-22',amount:30000,mode:'principal-only'}]}],[bank],'2025-01-27').rows[0];assert.equal(r.principal,70000);assert.equal(r.principalPaid,30000);assert.ok(Math.abs(r.interest-170000*.18*5/365)<1e-8)});
test('interest-first payment pays accrued interest then principal',()=>{const r=msmeEstimate([{...inv,payments:[{date:'2025-01-22',amount:1000,mode:'interest-first'}]}],[bank],'2025-01-22').rows[0];const interest=100000*.18*5/365;assert.ok(Math.abs(r.interestPaid-interest)<1e-8);assert.ok(Math.abs(r.principal-(99000+interest))<1e-8);assert.equal(r.interest,0)});
test('pre-default settlement needs no manual rates',()=>{const r=msmeEstimate([{...inv,payments:[{date:'2025-01-10',amount:100000,mode:'principal-only'}]}],[],'2025-02-17').rows[0];assert.equal(r.total,0)});
test('invalid payments rejected',()=>{for(const p of [{date:'2024-12-31',amount:1,mode:'principal-only'},{date:'2025-01-22',amount:100001,mode:'principal-only'},{date:'2025-01-22',amount:500,mode:'interest-only'},{date:'2025-01-22',amount:1,mode:''}])assert.throws(()=>msmeEstimate([{...inv,payments:[p]}],[bank],'2025-01-27'))});
test('payment on rest posts prior accrual first and ledger reconciles',()=>{const r=msmeEstimate([{...inv,payments:[{date:'2025-02-17',amount:2000,mode:'interest-first'}]}],[bank],'2025-03-17').rows[0];assert.ok(r.ledger[0].rest);assert.ok(Math.abs(r.interestEarned-r.interestPaid-r.interest)<1e-8);assert.ok(Math.abs(r.amount-r.principalPaid-r.principal)<1e-8)});
test('CSV includes rate inputs and ledger, neutralizes formula-like strings',()=>{const r=msmeEstimate([{...inv,id:'=example'}],[bank],'2025-01-27');const csv=msmeCsv(r,[bank],'Manual');assert.ok(csv.includes('Accrual intervals'));assert.ok(csv.includes('Payment allocations'));assert.ok(csv.includes(csvCell('=example')));assert.notEqual(csvCell('=example'),'"=example"')});

import {dateDuration,shiftCalendarDate,weekday} from '../src/lib/calendar.mjs';
test('calendar duration and inclusive count',()=>{const r=dateDuration('2024-02-28','2024-03-01');assert.equal(r.days,2);assert.equal(r.inclusiveDays,3);assert.equal(r.calendarRemainder,2);assert.equal(dateDuration('2025-01-01','2025-01-01').inclusiveDays,1)});
test('month end clamp and leap day',()=>{assert.equal(shiftCalendarDate('2025-01-31',{months:1}).result,'2025-02-28');assert.equal(shiftCalendarDate('2024-02-29',{years:1}).result,'2025-02-28');assert.equal(shiftCalendarDate('2024-03-31',{months:1,direction:'subtract'}).result,'2024-02-29')});
test('combined month shift then days',()=>{assert.equal(shiftCalendarDate('2024-01-31',{months:2,weeks:1,days:1}).result,'2024-04-08');assert.equal(shiftCalendarDate('2024-01-31',{years:1,months:1}).result,'2025-02-28')});
test('calendar duration reproduces endpoint',()=>{for(const [a,b] of [['2024-01-31','2024-02-29'],['2024-02-29','2025-03-01'],['2025-01-31','2025-03-30'],['1900-01-01','2200-12-31']]){const r=dateDuration(a,b);assert.equal(shiftCalendarDate(a,{years:r.years,months:r.months,days:r.calendarRemainder}).result,b)}});
test('calendar validation and weekday',()=>{assert.equal(weekday('2024-02-29'),'Thursday');assert.throws(()=>dateDuration('2025-03-01','2025-02-28'));assert.throws(()=>shiftCalendarDate('2023-02-29',{days:1}));assert.throws(()=>shiftCalendarDate('2200-12-31',{days:1}));assert.throws(()=>shiftCalendarDate('1900-01-01',{days:1,direction:'subtract'}));assert.throws(()=>shiftCalendarDate('2025-01-01',{months:0.5}))});

import {limitationEstimate} from '../src/lib/limitation.mjs';
test('limitation preset uses statute period, excludes trigger',()=>{assert.equal(limitationEstimate({preset:'116b',trigger:'2025-01-01'}).deadline,'2025-01-31');assert.equal(limitationEstimate({preset:'54',trigger:'2024-02-29'}).deadline,'2027-02-28')});
test('limitation exclusions and verified reopening remain separate',()=>{const r=limitationEstimate({preset:'116b',trigger:'2025-01-01',excluded:2,exclusionBasis:'Synthetic verified period',closureDate:'2025-02-02',reopening:'2025-02-03',closureBasis:'Synthetic closure',comparison:'2025-02-05'});assert.equal(r.base,'2025-01-31');assert.equal(r.adjusted,'2025-02-02');assert.equal(r.deadline,'2025-02-03');assert.equal(r.delta,2)});
test('limitation rejects unverified adjustment inputs',()=>{assert.throws(()=>limitationEstimate({preset:'116b',trigger:'2025-01-01',excluded:2}),/basis/);assert.throws(()=>limitationEstimate({preset:'116b',trigger:'2025-01-01',closureDate:'2025-02-01',reopening:'2025-02-03',closureBasis:'Test'}),/match/);assert.throws(()=>limitationEstimate({trigger:'2025-01-01',period:0,unit:'days'}))});
test('limitation no automatic weekend or condonation adjustment',()=>{const r=limitationEstimate({trigger:'2025-01-01',period:3,unit:'days',comparison:'2025-01-05'});assert.equal(r.deadline,'2025-01-04');assert.equal(r.delta,1);assert.match(r.condonation,/no automatic extension/);assert.equal(limitationEstimate({preset:'54',trigger:'2019-01-01'}).historicalWarning,true)});

import {section34Estimate} from '../src/lib/section34.mjs';
test('Section 34 three calendar months, not 90 days',()=>{const r=section34Estimate({receipt:'2022-06-30'});assert.equal(r.ordinary,'2022-09-30');assert.equal(r.outer,'2022-10-30');assert.equal(section34Estimate({receipt:'2025-01-31'}).ordinary,'2025-04-30')});
test('Section 33 disposal requires formal timely request and notice',()=>{const x={receipt:'2025-01-01',mode:'section33',requestDate:'2025-01-31',disposal:'2025-02-20',formal:true,notice:true};const r=section34Estimate(x);assert.equal(r.ordinary,'2025-05-20');assert.equal(r.receiptOnlyOrdinary,'2025-04-01');assert.throws(()=>section34Estimate({...x,notice:false}));assert.throws(()=>section34Estimate({...x,requestDate:'2025-02-01'}))});
test('Section 4 reopening does not shift conditional window',()=>{const r=section34Estimate({receipt:'2022-04-09',closureDate:'2022-07-09',reopening:'2022-07-11',closureBasis:'Synthetic closure fixture',filing:'2022-07-11'});assert.equal(r.ordinary,'2022-07-09');assert.equal(r.outer,'2022-08-08');assert.match(r.status,/Within ordinary/);assert.throws(()=>section34Estimate({receipt:'2022-04-09',closureDate:'2022-08-08',reopening:'2022-08-09',closureBasis:'Test'}))});
test('Section 34 comparison and independently verified exclusion',()=>{const x={receipt:'2025-01-01',excluded:2,exclusionBasis:'Verified hypothetical Section 14'};assert.equal(section34Estimate(x).outer,'2025-05-03');assert.match(section34Estimate({...x,filing:'2025-05-03'}).status,/conditional/);assert.match(section34Estimate({...x,filing:'2025-05-04'}).status,/Beyond/);assert.throws(()=>section34Estimate({...x,exclusionBasis:''}))});

import {validateDictionary,normalizeDictionaryQuery,dictionarySearchText} from '../src/lib/dictionary.mjs';
const maxims=JSON.parse(readFileSync(new URL('../src/data/legal-maxims.json',import.meta.url),'utf8'));
test('maxim data has unique routes, sources and resolvable related entries',()=>{const list=validateDictionary(maxims);assert.equal(list.length,11);assert.throws(()=>validateDictionary([...maxims,maxims[0]]));assert.throws(()=>validateDictionary([{...maxims[0],status:'reviewed'}]));assert.throws(()=>validateDictionary([{...maxims[0],related:['missing']}]))});
test('dictionary search normalization',()=>{assert.equal(normalizeDictionaryQuery('  FALSUS, IN UNO '),'falsus in uno');assert.match(dictionarySearchText(maxims.find(e=>e.slug==='audi-alteram-partem')),/hear the other side/)});

const terms=JSON.parse(readFileSync(new URL('../src/data/legal-terms.json',import.meta.url),'utf8'));
test('legal terminology records validate across seven subjects',()=>{const list=validateDictionary(terms);assert.equal(list.length,28);assert.equal(new Set(list.map(e=>e.category)).size,7);assert.ok(list.every(e=>e.status==='preview'));assert.match(dictionarySearchText(list.find(e=>e.slug==='first-information-report')),/\bfir\b/);assert.match(dictionarySearchText(list.find(e=>e.slug==='special-leave-petition')),/\bslp\b/)});

import {validateComparison,comparisonMatches} from '../src/lib/comparison.mjs';
const ipcBns=JSON.parse(readFileSync(new URL('../src/data/ipc-bns.json',import.meta.url),'utf8'));
test('comparison validates records and supports bidirectional exact section search',()=>{const rows=validateComparison(ipcBns);assert.equal(rows.length,23);assert.deepEqual(rows.filter(r=>comparisonMatches(r,'420','old')).map(r=>r.slug),['cheating']);assert.deepEqual(rows.filter(r=>comparisonMatches(r,'318(4)','new')).map(r=>r.slug),['cheating']);assert.equal(rows.filter(r=>comparisonMatches(r,'106','new')).length,2);assert.equal(rows.filter(r=>comparisonMatches(r,'30','old')).length,0);assert.throws(()=>validateComparison({...ipcBns,entries:[...rows,rows[0]]}))});

test('explicit code prefix and exact subsection correspondence',()=>{const rows=validateComparison(ipcBns);assert.deepEqual(rows.filter(r=>comparisonMatches(r,'BNS 303')).map(r=>r.slug),['theft']);assert.deepEqual(rows.filter(r=>comparisonMatches(r,'IPC 303')).map(r=>r.slug),[]);assert.deepEqual(rows.find(r=>r.slug==='cheating').pairs.find(p=>p.old==='420'),{old:'420',new:'318(4)'});assert.equal(rows.find(r=>r.slug==='murder-punishment').pairs[1].old,null)});

const crpcBnss=JSON.parse(readFileSync(new URL('../src/data/crpc-bnss.json',import.meta.url),'utf8'));
test('CrPC BNSS comparison distinguishes the two section 482 provisions',()=>{const rows=validateComparison(crpcBnss);assert.equal(rows.length,30);const search=q=>rows.filter(r=>comparisonMatches(r,q,'both',['CRPC','BNSS'])).map(r=>r.slug);assert.deepEqual(search('CrPC 482'),['inherent-powers']);assert.deepEqual(search('BNSS 482'),['anticipatory-bail']);assert.deepEqual(search('CrPC 156(3)'),['investigation-powers']);assert.deepEqual(search('BNSS 187'),['remand']);assert.equal(search('482').length,2)});

const ieaBsa=JSON.parse(readFileSync(new URL('../src/data/iea-bsa.json',import.meta.url),'utf8'));
test('IEA BSA comparison handles electronic evidence and consolidated subsections',()=>{const rows=validateComparison(ieaBsa);assert.equal(rows.length,33);const search=q=>rows.filter(r=>comparisonMatches(r,q,'both',['IEA','BSA'])).map(r=>r.slug);assert.deepEqual(search('IEA 65B'),['electronic-certificate']);assert.deepEqual(search('BSA 63(4)'),['electronic-certificate']);assert.deepEqual(search('IEA 27'),['police-confession']);assert.deepEqual(search('BSA 27'),['previous-testimony']);assert.deepEqual(rows.find(r=>r.slug==='leading-questions').pairs.filter(p=>p.old==='142').map(p=>p.new),['146(2)','146(3)'])});

import {courtFeeEstimate} from '../src/lib/court-fees.mjs';
test('Bihar printed fee table boundaries and increments',()=>{for(const [valuation,fee] of [[5.01,2],[100,20],[100.01,22],[1000,200],[5000,840],[10000,1480],[20000,2440],[20000.01,2504],[30000,3080],[50000,3720],[100000,4520],[205000,6200],[2940000,49960],[2940000.01,50000],[3500000,50000]])assert.equal(courtFeeEstimate({valuation}).baseFee,fee)});
test('Bihar fee discrepancy, surcharge and fixed entries',()=>{const r=courtFeeEstimate({valuation:2005000,surcharge:true});assert.equal(r.baseFee,35000);assert.equal(r.alternate,35002);assert.equal(r.scenarioTotal,38500);assert.equal(courtFeeEstimate({type:'writ226'}).baseFee,250);assert.equal(courtFeeEstimate({type:'joint-writ'}).baseFee,500);assert.throws(()=>courtFeeEstimate({state:'delhi',valuation:100000}));assert.throws(()=>courtFeeEstimate({type:'section34',valuation:100000}));assert.throws(()=>courtFeeEstimate({valuation:5}))});

import {stampDutyEstimate} from '../src/lib/stamp-duty.mjs';
const stampData=JSON.parse(readFileSync(new URL('../src/data/bihar-stamp-rates.json',import.meta.url),'utf8'));
const stampInput={instrument:'sale',transfer:'male-female',date:'2026-11-27',consideration:900000,mvr:1000000,confirmed:true};
test('Bihar stamp scenario separates charges and uses higher sale base',()=>{const r=stampDutyEstimate(stampData,stampInput);assert.equal(r.base,1000000);assert.equal(r.stamp,66000);assert.equal(r.registration,19000);assert.equal(r.total,85000);assert.equal(stampDutyEstimate(stampData,{...stampInput,transfer:'female-male'}).total,91000);assert.equal(stampDutyEstimate(stampData,{...stampInput,transfer:'other'}).total,90000)});
test('Bihar gift and separate registration base',()=>{const r=stampDutyEstimate(stampData,{...stampInput,instrument:'gift',consideration:2000000,registrationBase:800000});assert.equal(r.base,1000000);assert.equal(r.registration,15200);assert.equal(r.total,81200)});
test('Bihar stamp scenario rejects unsupported inputs',()=>{for(const patch of [{date:'2026-06-17'},{date:'2026-11-28'},{instrument:'mortgage'},{transfer:'unknown'},{mvr:0},{confirmed:false},{consideration:0},{state:'delhi'}])assert.throws(()=>stampDutyEstimate(stampData,{...stampInput,...patch}))});
