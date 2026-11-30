import {auditBilling} from '../studio/billing-audit.mjs';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,readdirSync} from 'node:fs';
import {DatabaseSync} from 'node:sqlite';
import {billingWebhook,billingPanel,requestCancellation,standardCheckoutPage,verifyCheckoutReturn,provisionSubscription} from '../studio/billing-sandbox.mjs';
import {memberRoute} from '../studio/member-workspace.mjs';
const now=1700000000,secret='test-only-webhook-secret',enc=new TextEncoder(),hash='a'.repeat(64),site='https://account.example.invalid';
const envBase={BILLING_MODE:'sandbox',RAZORPAY_KEY_ID:'rzp_test_example',RAZORPAY_KEY_SECRET:'test-only',RAZORPAY_WEBHOOK_SECRET:secret,RAZORPAY_ACCOUNT_ID:'acc_test'};
test('test-only billing: signature, capture, replay, refund race, cancellation ownership',async t=>{
 const sql=new DatabaseSync(':memory:');
 try{
  const dir=new URL('../studio/migrations/',import.meta.url);
  for(const file of readdirSync(dir).filter(x=>x.endsWith('.sql')).sort())sql.exec(readFileSync(new URL(file,dir),'utf8'));
  const DB={prepare(query){return {bind(...args){return {first:async()=>sql.prepare(query).get(...args)??null,all:async()=>({results:sql.prepare(query).all(...args)}),run:async()=>sql.prepare(query).run(...args)}}}},async batch(statements){sql.exec('BEGIN');try{for(const s of statements)await s.run();sql.exec('COMMIT')}catch(e){sql.exec('ROLLBACK');throw e}}};
  const env={...envBase,DB};
  sql.exec("INSERT INTO billing_sandbox_settings VALUES (1,'acc_test',1); INSERT INTO member_profiles(id,issuer,subject,created_at) VALUES ('a','issuer','a',1),('b','issuer','b',1); INSERT INTO billing_plans VALUES ('monthly','Synthetic test plan','monthly',10000,'INR','plan_test',1); INSERT INTO billing_subscriptions VALUES ('sub-local','a','monthly','sub_test',10000,'https://rzp.io/rzp/abc',1700001000,1)");
  sql.prepare('INSERT INTO member_sessions VALUES (?,?,?,?)').run(hash,'a',now-10,now+600);
  sql.prepare('INSERT INTO member_sessions VALUES (?,?,?,?)').run('b'.repeat(64),'b',now-10,now+600);
  const key=await crypto.subtle.importKey('raw',enc.encode(secret),{name:'HMAC',hash:'SHA-256'},false,['sign']);
  const event=(payment='pay_one',invoice='inv_one',cycle=1)=>({account_id:'acc_test',created_at:now,event:'subscription.charged',payload:{subscription:{entity:{id:'sub_test',plan_id:'plan_test',quantity:1,current_start:now-60,current_end:now-60+30*86400,paid_count:cycle}},payment:{entity:{id:payment,invoice_id:invoice,status:'captured',currency:'INR',amount:10000}}}});
  const refund=payment=>({account_id:'acc_test',created_at:now,event:'refund.processed',payload:{refund:{entity:{id:'rfnd_one',payment_id:payment}}}});
  let expectedPayment,apiOverrides,redirectResponse=false,apiCalls=0;
  t.mock.method(globalThis,'fetch',async function(url,options){
   assert.equal(this,globalThis,'Native fetch receiver must be preserved');
   assert.equal(url,'https://api.razorpay.com/v1/payments/'+expectedPayment.id);
   assert.equal(options.redirect,'manual');
   assert.match(options.headers.authorization,/^Basic /);
   apiCalls++;
   if(redirectResponse)return new Response(null,{status:302,headers:{location:'https://unexpected.example.invalid/'}});
   return Response.json({...expectedPayment,amount_refunded:0,...apiOverrides});
  });
  const send=async(e,eventId,override={},bad=false,api={},redirect=false)=>{
   expectedPayment=e.payload.payment?.entity;apiOverrides=api;redirectResponse=redirect;
   const raw=JSON.stringify(e),sig=Array.from(new Uint8Array(await crypto.subtle.sign('HMAC',key,enc.encode(raw))),x=>x.toString(16).padStart(2,'0')).join('');
   return billingWebhook(new Request(site+'/webhooks/razorpay-test',{method:'POST',headers:{'x-razorpay-event-id':eventId,'x-razorpay-signature':bad?'0'.repeat(64):sig},body:raw}),{...env,...override},now);
  };
  const callsBeforeRedirect=apiCalls;
  assert.equal((await send(event(),'redirect',{},false,{},true)).status,503);
  assert.equal(apiCalls,callsBeforeRedirect+1);
  assert.equal(sql.prepare('SELECT COUNT(*) n FROM billing_events').get().n,0);
  assert.equal(sql.prepare('SELECT COUNT(*) n FROM billing_charges').get().n,0);
  assert.equal(sql.prepare('SELECT COUNT(*) n FROM membership_entitlements').get().n,0);
  assert.equal((await send(event(),'bad',{},true)).status,401);
  assert.equal((await send(event(),'live',{RAZORPAY_KEY_ID:'rzp_live_example'})).status,404);
  assert.equal((await send(event(),'disabled',{BILLING_MODE:'disabled'})).status,404);
  assert.equal((await send(event(),'uncaptured',{},false,{status:'authorized'})).status,422);
  assert.equal((await send(event(),'badamount',{},false,{amount:1})).status,422);
  assert.equal((await send(event(),'wrongaccount', {RAZORPAY_ACCOUNT_ID:'acc_other'})).status,404);
  const checkoutPanel=await billingPanel(env,'a',hash,now);
  assert.match(checkoutPanel,/Open test checkout/);
  assert.match(checkoutPanel,/target="_blank" rel="noopener noreferrer"/);
  assert.match(checkoutPanel,/href="\/account\/membership">Refresh membership status/);
  assert.ok(!(await billingPanel(env,'b','b'.repeat(64),now)).includes('Open test checkout'));
  assert.match(checkoutPanel,/Start integrated test checkout/);
  assert.equal((await standardCheckoutPage(env,'a',hash,now,'sub-local')).status,409);
  sql.exec("INSERT INTO member_verified_contacts VALUES ('a','a@example.invalid',1),('b','b@example.invalid',1)");
  const page=await standardCheckoutPage(env,'a',hash,now,'sub-local');
  assert.equal(page.status,200);
  assert.match(page.headers.get('content-security-policy'),/script-src 'nonce-[a-f0-9]+' https:\/\/checkout\.razorpay\.com\/v1\/checkout\.js/);
  const html=await page.text();
  assert.match(html,/subscription_id:"sub_test"/);
  assert.match(html,/id="billing-email">a@example\.invalid/);
  assert.match(html,/prefill:\{email:document\.getElementById/);
  assert.ok(!html.includes('b@example.invalid'));
  assert.ok(!html.includes(env.RAZORPAY_KEY_SECRET));
  assert.ok(!html.includes(env.RAZORPAY_WEBHOOK_SECRET));
  assert.equal(await standardCheckoutPage(env,'b','b'.repeat(64),now,'sub-local'),null);
  assert.equal(await standardCheckoutPage(env,'a',hash,now+1000,'sub-local'),null);
  assert.equal(await standardCheckoutPage({...env,BILLING_MODE:'disabled'},'a',hash,now,'sub-local'),null);
  const checkoutKey=await crypto.subtle.importKey('raw',enc.encode(env.RAZORPAY_KEY_SECRET),{name:'HMAC',hash:'SHA-256'},false,['sign']);
  const signature=Array.from(new Uint8Array(await crypto.subtle.sign('HMAC',checkoutKey,enc.encode('pay_one|sub_test'))),x=>x.toString(16).padStart(2,'0')).join('');
  const receipt=new URLSearchParams({razorpay_payment_id:'pay_one',razorpay_subscription_id:'sub_test',razorpay_signature:signature});
  assert.equal(await verifyCheckoutReturn(env,'a',hash,now,'sub-local',receipt),true);
  assert.equal(await verifyCheckoutReturn(env,'b','b'.repeat(64),now,'sub-local',receipt),false);
  assert.equal(await verifyCheckoutReturn(env,'a',hash,now,'sub-local',new URLSearchParams({...Object.fromEntries(receipt),razorpay_signature:'0'.repeat(64)})),false);
  assert.equal(await verifyCheckoutReturn(env,'a',hash,now,'sub-local',new URLSearchParams({...Object.fromEntries(receipt),razorpay_subscription_id:'sub_other'})),false);
  assert.equal(sql.prepare('SELECT COUNT(*) n FROM billing_charges').get().n,0);
  assert.equal(sql.prepare('SELECT COUNT(*) n FROM membership_entitlements').get().n,0);
  const checkoutPath=site+'/account/billing/checkout/sub-local';
  const memberA={id:'a',kind:'member',status:'active'},memberB={id:'b',kind:'member',status:'active'};
  const visit=(actor,session,request)=>memberRoute(request,DB,actor,session,now,'https://public.example.invalid',env);
  assert.equal((await visit(memberA,hash,new Request(checkoutPath))).status,200);
  assert.equal((await visit(memberB,'b'.repeat(64),new Request(checkoutPath))).status,404);
  const postReceipt=(origin,body=receipt)=>new Request(checkoutPath,{method:'POST',headers:{origin,'content-type':'application/x-www-form-urlencoded'},body});
  assert.equal((await visit(memberA,hash,postReceipt('https://attacker.invalid'))).status,403);
  assert.equal((await visit(memberB,'b'.repeat(64),postReceipt(site))).status,400);
  const returned=await visit(memberA,hash,postReceipt(site));
  assert.equal(returned.status,303);
  assert.equal(returned.headers.get('location'),'/account/membership');
  assert.equal(sql.prepare('SELECT COUNT(*) n FROM membership_entitlements').get().n,0);
  const cancellation=new URLSearchParams({subscription:'sub-local',confirm:'yes'});
  assert.equal(await requestCancellation(env,'b','b'.repeat(64),now,cancellation),false);
  assert.equal(await requestCancellation(env,'a',hash,now,cancellation),true);
  assert.match(await billingPanel(env,'a',hash,now),/Cancellation request: requested/);
  const activation=event();activation.event='subscription.activated';
  assert.equal((await send(activation,'activate')).status,200);
  assert.equal(sql.prepare('SELECT COUNT(*) n FROM membership_entitlements').get().n,0);
  assert.equal((await send(event(),'charge1')).status,200);
  assert.equal((await send(event(),'charge1')).status,200);
  assert.equal((await send(event('pay_fake','inv_fake',2),'charge1')).status,409);
  assert.equal((await send(event('pay_duplicate','inv_duplicate',1),'duplicatecycle')).status,200);
  assert.equal(sql.prepare('SELECT COUNT(*) n FROM membership_entitlements').get().n,1);
  assert.equal((await send(refund('pay_one'),'refund1')).status,200);
  assert.equal(sql.prepare('SELECT revoked_at FROM membership_entitlements').get().revoked_at,now);
  assert.equal((await send(event(),'replayedwithnewid')).status,200);
  assert.equal(sql.prepare('SELECT revoked_at FROM membership_entitlements').get().revoked_at,now);
  assert.equal((await send(refund('pay_two'),'earlyrefund')).status,200);
  assert.equal((await send(event('pay_two','inv_two',2),'charge2')).status,200);
  assert.equal(sql.prepare('SELECT COUNT(*) n FROM membership_entitlements').get().n,1);
  assert.equal((await send(event('pay_three','inv_three',3),'charge3',{},false,{amount_refunded:100})).status,200);
  assert.equal(sql.prepare('SELECT COUNT(*) n FROM membership_entitlements').get().n,1);
  assert.equal((await send(event('pay_four','inv_four',4),'charge4')).status,200);
  assert.equal(sql.prepare('SELECT COUNT(*) n FROM membership_entitlements WHERE revoked_at IS NULL').get().n,1);
  assert.match(await billingPanel(env,'a',hash,now),/Verified test charges/);
 }finally{sql.close()}
});

test('self-service sandbox: plan verification, durable reservation, duplicate prevention and uncertain POST',async t=>{
 const sql=new DatabaseSync(':memory:');
 try{
  const dir=new URL('../studio/migrations/',import.meta.url);
  for(const file of readdirSync(dir).filter(x=>x.endsWith('.sql')).sort())sql.exec(readFileSync(new URL(file,dir),'utf8'));
  const DB={prepare(query){return {bind(...args){return {first:async()=>sql.prepare(query).get(...args)??null,all:async()=>({results:sql.prepare(query).all(...args)}),run:async()=>sql.prepare(query).run(...args)}}}},async batch(statements){sql.exec('BEGIN');try{for(const s of statements)await s.run();sql.exec('COMMIT')}catch(e){sql.exec('ROLLBACK');throw e}}};
  const env={...envBase,DB,BILLING_SELF_SERVICE_ENABLED:'true'};
  sql.exec("INSERT INTO billing_sandbox_settings VALUES (1,'acc_test',1); INSERT INTO billing_plans VALUES ('monthly','Test plan','monthly',9900,'INR','plan_test',1)");
  for(const member of ['a','b','c','d']){
   sql.prepare('INSERT INTO member_profiles(id,issuer,subject,created_at) VALUES (?,?,?,?)').run(member,'issuer',member,now);
   sql.prepare('INSERT INTO member_sessions VALUES (?,?,?,?)').run(member.repeat(64),member,now-10,now+600);
   sql.prepare('INSERT INTO member_verified_contacts VALUES (?,?,?)').run(member,member+'@example.invalid',now);
  }
  const form=new URLSearchParams({plan:'monthly'});
  let posts=0,wrongPrice=false,ambiguous=false;
  t.mock.method(globalThis,'fetch',async function(url,options){
   assert.equal(this,globalThis);assert.equal(options.redirect,'manual');assert.match(options.headers.authorization,/^Basic /);
   if(url==='https://api.razorpay.com/v1/plans/plan_test'){assert.equal(options.method,'GET');return Response.json({id:'plan_test',period:'monthly',interval:1,item:{amount:wrongPrice?1:9900,currency:'INR'}})}
   assert.equal(url,'https://api.razorpay.com/v1/subscriptions');assert.equal(options.method,'POST');posts++;
   const body=JSON.parse(options.body);
   assert.equal(body.plan_id,'plan_test');assert.equal(body.quantity,1);assert.equal(body.total_count,3);assert.equal(body.customer_notify,false);
   assert.equal(body.expire_by,now+7*86400);assert.ok(!JSON.stringify(body).includes('@example.invalid'));
   assert.ok(sql.prepare("SELECT 1 FROM billing_provisioning_attempts WHERE local_id=? AND state='reserved'").get(body.notes.rr_attempt));
   if(ambiguous)throw Error('simulated response loss');
   return Response.json({id:'sub_created'+posts,status:'created',plan_id:body.plan_id,quantity:1,total_count:3,paid_count:0,expire_by:body.expire_by,notes:body.notes,short_url:'https://rzp.io/rzp/testABC'});
  });
  assert.match(await billingPanel(env,'a','a'.repeat(64),now),/Subscribe in Test Mode/);
  assert.equal((await provisionSubscription({...env,BILLING_SELF_SERVICE_ENABLED:'false'},'a',hash,now,form)).status,404);
  assert.equal((await provisionSubscription(env,'a','b'.repeat(64),now,form)).status,409);
  assert.equal((await provisionSubscription(env,'a',hash,now,new URLSearchParams({plan:'monthly',amount:'1'}))).status,400);
  wrongPrice=true;assert.equal((await provisionSubscription(env,'a',hash,now,form)).status,409);assert.equal(posts,0);wrongPrice=false;
  const results=await Promise.all([provisionSubscription(env,'a',hash,now,form),provisionSubscription(env,'a',hash,now,form)]);
  assert.equal(posts,1);const success=results.find(r=>r.location);assert.ok(success);
  assert.equal((await provisionSubscription(env,'a',hash,now,form)).location,success.location);assert.equal(posts,1);
  assert.equal(sql.prepare("SELECT expected_amount_paise FROM billing_subscriptions WHERE member_id='a'").get().expected_amount_paise,9900);
  assert.equal(sql.prepare('SELECT COUNT(*) n FROM membership_entitlements').get().n,0);
  assert.equal(await standardCheckoutPage(env,'b','b'.repeat(64),now,success.location.split('/').at(-1)),null);
  ambiguous=true;assert.equal((await provisionSubscription(env,'b','b'.repeat(64),now,form)).status,503);assert.equal(posts,2);
  assert.equal(sql.prepare("SELECT state FROM billing_provisioning_attempts WHERE member_id='b'").get().state,'review');
  assert.equal((await provisionSubscription(env,'b','b'.repeat(64),now,form)).status,409);assert.equal(posts,2);
  sql.prepare('INSERT INTO billing_subscriptions VALUES (?,?,?,?,?,?,?,?)').run('manual-c','c','monthly','sub_manual',9900,null,now-1,now-10);
  assert.equal((await provisionSubscription(env,'c','c'.repeat(64),now,form)).status,409);assert.equal(posts,2);
  const path=site+'/account/billing/subscribe',actor={kind:'member',status:'active',id:'d'};
  const request=origin=>new Request(path,{method:'POST',headers:{origin,'content-type':'application/x-www-form-urlencoded'},body:form});
  assert.equal((await memberRoute(request('https://other.invalid'),DB,actor,'d'.repeat(64),now,site,env)).status,403);
  ambiguous=false;
  const response=await memberRoute(request(site),DB,actor,'d'.repeat(64),now,site,env);
  assert.equal(response.status,303);assert.match(response.headers.get('location'),/^\/account\/billing\/checkout\/rr-auto-/);
  assert.equal(posts,3);
 }finally{sql.close()}
});

test('cycle-end cancellation: ownership, one submission, pending confirmation, timeout and paid access preservation',async t=>{
 const sql=new DatabaseSync(':memory:');
 try{
  const dir=new URL('../studio/migrations/',import.meta.url);
  for(const file of readdirSync(dir).filter(x=>x.endsWith('.sql')).sort())sql.exec(readFileSync(new URL(file,dir),'utf8'));
  const DB={prepare(query){return {bind(...args){return {first:async()=>sql.prepare(query).get(...args)??null,all:async()=>({results:sql.prepare(query).all(...args)}),run:async()=>sql.prepare(query).run(...args)}}}},async batch(statements){sql.exec('BEGIN');try{for(const s of statements)await s.run();sql.exec('COMMIT')}catch(e){sql.exec('ROLLBACK');throw e}}};
  const env={...envBase,DB,BILLING_AUTO_CANCEL_ENABLED:'true'},end=now+30*86400;
  sql.exec("INSERT INTO billing_sandbox_settings VALUES (1,'acc_test',1); INSERT INTO billing_plans VALUES ('monthly','Test plan','monthly',9900,'INR','plan_test',1)");
  for(const member of ['a','b','c','d','e']){
   sql.prepare('INSERT INTO member_profiles(id,issuer,subject,created_at) VALUES (?,?,?,?)').run(member,'issuer',member,now);
   sql.prepare('INSERT INTO member_sessions VALUES (?,?,?,?)').run(member.repeat(64),member,now-10,now+600);
   sql.prepare('INSERT INTO billing_subscriptions VALUES (?,?,?,?,?,?,?,?)').run('local-'+member,member,'monthly','sub_'+member,9900,null,now+100,now-100);
   if(member!=='d'){
    sql.prepare('INSERT INTO billing_charges VALUES (?,?,?,?,?,?,?,?)').run('pay_'+member,'inv_'+member,'local-'+member,1,9900,now-10,end,now);
    sql.prepare("INSERT INTO membership_entitlements(id,member_id,capability,valid_from,valid_until,source_ref) VALUES (?,?,'premium-research',?,?,?)").run('grant-'+member,member,now-10,end,'razorpay-test:pay_'+member);
   }
  }
  sql.prepare('INSERT INTO billing_cancellation_requests(subscription_id,requested_at) VALUES (?,?)').run('local-e',now-20);
  let posts=0,gets=0;
  t.mock.method(globalThis,'fetch',async function(url,options){
   assert.equal(this,globalThis);assert.equal(options.redirect,'manual');assert.match(options.headers.authorization,/^Basic /);
   const m=url.match(/^https:\/\/api\.razorpay\.com\/v1\/subscriptions\/(sub_[abc])(\/cancel)?$/);assert.ok(m);
   const entity={id:m[1],plan_id:'plan_test',quantity:1,status:'active',paid_count:1,current_end:end};
   if(!m[2]){gets++;assert.equal(options.method,'GET');return Response.json(entity)}
   posts++;assert.equal(options.method,'POST');assert.deepEqual(JSON.parse(options.body),{cancel_at_cycle_end:true});
   assert.equal(sql.prepare('SELECT gateway_state FROM billing_cancellation_requests WHERE subscription_id=?').get('local-'+m[1].at(-1)).gateway_state,'sending');
   if(m[1]==='sub_b')throw Error('response lost');
   if(m[1]==='sub_c')return Response.json({...entity,id:'sub_wrong'});
   return Response.json(entity);
  });
  const form=m=>new URLSearchParams({subscription:'local-'+m,confirm:'yes'});
  const cancel=(m,f=form(m))=>requestCancellation(env,m,m.repeat(64),now,f);
  assert.equal(await cancel('a',form('b')),false);assert.equal(posts,0);
  assert.equal(await cancel('a',new URLSearchParams({subscription:'local-a',confirm:'yes',cancel_at_cycle_end:'false'})),false);
  const req=new Request(site+'/account/billing/cancel',{method:'POST',headers:{origin:'https://attacker.invalid','content-type':'application/x-www-form-urlencoded'},body:form('a')});
  assert.equal((await memberRoute(req,DB,{id:'a',kind:'member',status:'active'},hash,now,site,env)).status,403);assert.equal(posts,0);
  assert.deepEqual(await Promise.all([cancel('a'),cancel('a')]),[true,true]);assert.equal(posts,1);
  assert.equal(await cancel('a'),true);assert.equal(posts,1);assert.equal(gets,1);
  const row=m=>sql.prepare('SELECT * FROM billing_cancellation_requests WHERE subscription_id=?').get('local-'+m);
  assert.equal(row('a').status,'requested');assert.equal(row('a').gateway_state,'accepted');assert.equal(row('a').gateway_cycle_end,end);
  assert.match(await billingPanel(env,'a',hash,now),/final cancellation not yet confirmed/);
  assert.equal(await cancel('b'),true);assert.equal(row('b').gateway_state,'review');assert.equal(await cancel('b'),true);assert.equal(posts,2);
  assert.equal(await cancel('c'),true);assert.equal(row('c').gateway_state,'review');assert.equal(posts,3);
  assert.equal(await cancel('d'),true);assert.equal(row('d').gateway_state,'manual');assert.equal(await cancel('e'),true);assert.equal(row('e').gateway_state,'manual');assert.equal(posts,3);
  const key=await crypto.subtle.importKey('raw',enc.encode(secret),{name:'HMAC',hash:'SHA-256'},false,['sign']);
  const send=async(status,eventId)=>{const raw=JSON.stringify({account_id:'acc_test',created_at:now,event:'subscription.cancelled',payload:{subscription:{entity:{id:'sub_a',plan_id:'plan_test',quantity:1,status}}}});const sig=Array.from(new Uint8Array(await crypto.subtle.sign('HMAC',key,enc.encode(raw))),x=>x.toString(16).padStart(2,'0')).join('');return billingWebhook(new Request(site+'/webhooks/razorpay-test',{method:'POST',headers:{'x-razorpay-event-id':eventId,'x-razorpay-signature':sig},body:raw}),env,now)};
  assert.equal((await send('active','wrong-status')).status,422);assert.equal(row('a').status,'requested');
  assert.equal((await send('cancelled','cancel-confirm')).status,200);assert.equal((await send('cancelled','cancel-confirm')).status,200);
  assert.equal(row('a').status,'confirmed');assert.equal(row('a').resolved_at,now);assert.match(await billingPanel(env,'a',hash,now),/confirmed by gateway/);
  assert.equal(row('b').status,'requested');assert.equal(sql.prepare('SELECT COUNT(*) n FROM membership_entitlements WHERE revoked_at IS NULL AND valid_until=?').get(end).n,4);
  assert.equal(sql.prepare('SELECT COUNT(*) n FROM billing_charges').get().n,4);
 }finally{sql.close()}
});

test('billing audit: read-only GETs, discrepancies, incomplete checks, private output and opt-in gating',async t=>{
 const sql=new DatabaseSync(':memory:');
 try{
  const dir=new URL('../studio/migrations/',import.meta.url);
  for(const file of readdirSync(dir).filter(x=>x.endsWith('.sql')).sort())sql.exec(readFileSync(new URL(file,dir),'utf8'));
  const DB={prepare(query){return {bind(...args){return {first:async()=>sql.prepare(query).get(...args)??null,all:async()=>({results:sql.prepare(query).all(...args)}),run:async()=>sql.prepare(query).run(...args)}}}}};
  const env={...envBase,DB,APP_MODE:'member',BILLING_AUDIT_ENABLED:'true'},end=now+1000;
  sql.exec("INSERT INTO billing_sandbox_settings VALUES (1,'acc_test',1); INSERT INTO billing_plans VALUES ('monthly','Test plan','monthly',9900,'INR','plan_test',1)");
  for(const member of ['a','b','c','d','e']){
   sql.prepare('INSERT INTO member_profiles(id,issuer,subject,created_at) VALUES (?,?,?,?)').run(member,'issuer',member,now);
   sql.prepare('INSERT INTO member_verified_contacts VALUES (?,?,?)').run(member,member+'@example.invalid',now);
   sql.prepare('INSERT INTO billing_subscriptions VALUES (?,?,?,?,?,?,?,?)').run('local-'+member,member,'monthly','sub_'+member,9900,null,now+100,now-100);
   if(member==='a'||member==='b'){
    sql.prepare('INSERT INTO billing_charges VALUES (?,?,?,?,?,?,?,?)').run('pay_'+member,'inv_'+member,'local-'+member,1,9900,now-10,end,now);
    sql.prepare("INSERT INTO membership_entitlements(id,member_id,capability,valid_from,valid_until,source_ref) VALUES (?,?,'premium-research',?,?,?)").run('grant-'+member,member,now-10,end,'razorpay-test:pay_'+member);
   }
  }
  sql.prepare("INSERT INTO billing_cancellation_requests(subscription_id,requested_at,gateway_state,gateway_cycle_end) VALUES (?,?,'accepted',?)").run('local-b',now-8000,now-7200);
  sql.prepare("INSERT INTO billing_provisioning_attempts(member_id,local_id,plan_id,state,created_at,updated_at) VALUES ('c','orphan-c','monthly','review',?,?)").run(now,now);
  let calls=0,clean=false,contactCase='normal';
  t.mock.method(globalThis,'fetch',async function(url,options){
   assert.equal(this,globalThis);assert.equal(options.method,'GET');assert.equal(options.redirect,'manual');assert.match(options.headers.authorization,/^Basic /);calls++;
   const path=url.replace('https://api.razorpay.com/v1/','');
   if(path==='plans/plan_test')return Response.json({id:'plan_test',period:'monthly',interval:1,item:{amount:9900,currency:'INR'}});
   if(path==='subscriptions/sub_d')return new Response(null,{status:302,headers:{location:'https://attacker.invalid'}});
   if(path.startsWith('subscriptions/')){
    const m=path.at(-1);
    return Response.json({id:'sub_'+m,plan_id:'plan_test',quantity:1,status:['a','b','c'].includes(m)?'active':'created',paid_count:m==='c'?1:m==='a'||m==='b'?1:0,current_end:end,customer_id:['a','b','c'].includes(m)?'cust_'+m:null});
   }
   if(path.startsWith('customers/')){const m=path.at(-1);return Response.json({id:'cust_'+m,email:contactCase!=='normal'&&m==='a'?null:m==='b'&&!clean?'a@example.invalid':m+'@example.invalid',contact:'sensitive-contact'})}
   if(path.startsWith('payments/')){const m=path.at(-1);return Response.json({id:'pay_'+m,invoice_id:'inv_'+m,amount:m==='a'&&contactCase==='bad-mapping'?1:m==='b'&&!clean?1:9900,currency:'INR',amount_refunded:m==='b'&&!clean?9900:0,status:m==='b'&&!clean?'refunded':'captured',email:m==='a'&&contactCase==='missing-payment'?null:m==='a'&&contactCase==='mismatch'?'wrong@example.invalid':m==='a'&&contactCase==='fallback'?' A@EXAMPLE.INVALID ':m==='b'&&!clean?'a@example.invalid':m+'@example.invalid',card_id:'sensitive-card'})}
   throw Error('Unexpected URL');
  });
  assert.equal((await auditBilling({...env,BILLING_AUDIT_ENABLED:'false'},now)).checked,0);
  assert.equal((await auditBilling({...env,APP_MODE:'staff'},now)).checked,0);
  assert.equal((await auditBilling({...env,RAZORPAY_KEY_ID:'rzp_live_example'},now)).checked,0);assert.equal(calls,0);
  assert.equal((await auditBilling(env,now)).checked,4);
  const row=m=>sql.prepare('SELECT * FROM billing_audit_snapshots WHERE subscription_id=?').get('local-'+m);
  const flags=m=>JSON.parse(row(m).flags_json);
  assert.deepEqual(flags('a'),[]);assert.equal(row('a').complete,1);
  for(const flag of ['CUSTOMER_EMAIL_MISMATCH','PAYMENT_EMAIL_MISMATCH','PAYMENT_MAPPING_OR_AMOUNT_MISMATCH','PROVIDER_REFUND_NOT_RECONCILED','CANCELLATION_OVERDUE_REVIEW'])assert.ok(flags('b').includes(flag),flag);
  assert.ok(flags('c').includes('PAID_COUNT_LEDGER_DIFFERENCE'));assert.ok(flags('c').includes('ACTIVE_SUBSCRIPTION_NO_PAID_ACCESS_REVIEW'));
  assert.equal(row('d').complete,0);assert.ok(flags('d').includes('SUBSCRIPTION_CHECK_UNAVAILABLE'));
  assert.equal(row('e'),undefined);
  assert.equal(sql.prepare('SELECT COUNT(*) n FROM billing_audit_pending_attempts').get().n,2);
  assert.doesNotMatch(JSON.stringify(sql.prepare('SELECT * FROM billing_audit_snapshots').all()),/@example|sensitive-|test-only/);
  assert.equal(sql.prepare('SELECT COUNT(*) n FROM membership_entitlements WHERE revoked_at IS NULL').get().n,2);
  assert.equal(sql.prepare('SELECT COUNT(*) n FROM billing_refund_holds').get().n,0);
  clean=true;assert.equal((await auditBilling(env,now+60)).checked,4);assert.equal(row('e').complete,1);assert.ok(!flags('b').includes('CUSTOMER_EMAIL_MISMATCH'));
  assert.equal(sql.prepare('SELECT COUNT(*) n FROM billing_charges').get().n,2);
  const severity=(m,flag)=>sql.prepare('SELECT severity FROM billing_audit_findings WHERE subscription_id=? AND flag=?').get('local-'+m,flag)?.severity;
  for(const [scenario,expected,complete] of [
   ['fallback','PAYMENT_EMAIL_FALLBACK_MATCH',1],
   ['missing-payment','PAYMENT_EMAIL_UNAVAILABLE',0],
   ['mismatch','PAYMENT_EMAIL_MISMATCH',0],
   ['bad-mapping','PAYMENT_MAPPING_OR_AMOUNT_MISMATCH',0]
  ]){
   contactCase=scenario;
   sql.exec("UPDATE billing_audit_snapshots SET checked_at=0 WHERE subscription_id='local-a'");
   assert.equal((await auditBilling(env,now+120)).checked,4);
   assert.ok(flags('a').includes('CUSTOMER_EMAIL_UNAVAILABLE'));
   assert.ok(flags('a').includes(expected),scenario);
   assert.equal(row('a').complete,complete,scenario);
   assert.equal(severity('a','CUSTOMER_EMAIL_UNAVAILABLE'),'informational');
   if(scenario==='fallback'){
    assert.equal(severity('a',expected),'informational');
    assert.ok(!flags('a').includes('CONTACT_VERIFICATION_INCOMPLETE'));
   }else{
    assert.ok(!flags('a').includes('PAYMENT_EMAIL_FALLBACK_MATCH'));
    assert.ok(flags('a').includes('CONTACT_VERIFICATION_INCOMPLETE'));
    assert.equal(severity('a',expected),scenario==='bad-mapping'?'critical':'warning');
   }
  }
  sql.exec("DELETE FROM member_verified_contacts WHERE member_id='a'; UPDATE billing_audit_snapshots SET checked_at=0 WHERE subscription_id='local-a'");
  contactCase='fallback';
  await auditBilling(env,now+180);
  assert.equal(row('a').complete,0);
  assert.ok(flags('a').includes('MEMBER_EMAIL_UNAVAILABLE'));
  assert.ok(!flags('a').includes('PAYMENT_EMAIL_FALLBACK_MATCH'));
  assert.doesNotMatch(JSON.stringify(sql.prepare('SELECT * FROM billing_audit_findings').all()),/@example|sensitive-/);
  assert.equal(sql.prepare('SELECT COUNT(*) n FROM membership_entitlements WHERE revoked_at IS NULL').get().n,2);

 }finally{sql.close()}
});
