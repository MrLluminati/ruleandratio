// Sandbox-only. Never enable against a production member database.
const provider='razorpay-test';
const prep=(db,sql,...args)=>db.prepare(sql).bind(...args);
const first=(db,sql,...args)=>prep(db,sql,...args).first();
const all=async(db,sql,...args)=>(await prep(db,sql,...args).all()).results;
const enc=new TextEncoder();
const hex=b=>Array.from(new Uint8Array(b),x=>x.toString(16).padStart(2,'0')).join('');
const id=(v,prefix)=>typeof v==='string'&&new RegExp('^'+prefix+'_[A-Za-z0-9]{1,80}$').test(v);
const integer=n=>Number.isSafeInteger(n)&&n>=0;
const result=(message,status=200)=>new Response(JSON.stringify({message}),{status,headers:{'content-type':'application/json; charset=utf-8','cache-control':'no-store, private','x-content-type-options':'nosniff','x-robots-tag':'noindex'}});
export async function billingEnabled(env){
 if(env.BILLING_MODE!=='sandbox'||!/^rzp_test_[A-Za-z0-9]+$/.test(env.RAZORPAY_KEY_ID??'')||!env.RAZORPAY_KEY_SECRET||!env.RAZORPAY_WEBHOOK_SECRET||!id(env.RAZORPAY_ACCOUNT_ID,'acc'))return false;
 const row=await first(env.DB,'SELECT enabled FROM billing_sandbox_settings WHERE id=1 AND razorpay_account_id=?',env.RAZORPAY_ACCOUNT_ID);
 return row?.enabled===1;
}
export async function verifyWebhook(raw,signature,secret){
 if(typeof signature!=='string'||!/^[a-f0-9]{64}$/i.test(signature)||typeof secret!=='string'||!secret)return false;
 const key=await crypto.subtle.importKey('raw',enc.encode(secret),{name:'HMAC',hash:'SHA-256'},false,['verify']);
 return crypto.subtle.verify('HMAC',key,Uint8Array.from(signature.match(/../g),s=>parseInt(s,16)),raw);
}
async function rawBody(req){
 const reader=req.body?.getReader();if(!reader)return null;
 let n=0;const parts=[];
 while(true){const {done,value}=await reader.read();if(done)break;n+=value.byteLength;if(n>262144){await reader.cancel();return null}parts.push(value)}
 const raw=new Uint8Array(n);let offset=0;for(const p of parts){raw.set(p,offset);offset+=p.byteLength}return raw;
}
// Keep the native Workers fetch receiver and never forward payment API credentials.
const nativePaymentFetch=(url,options)=>globalThis.fetch(url,options);
async function paymentFromAPI(paymentId,env,fetcher){
 if(!id(paymentId,'pay'))throw Error('Invalid payment ID');
 const res=await fetcher('https://api.razorpay.com/v1/payments/'+paymentId,{headers:{authorization:'Basic '+btoa(env.RAZORPAY_KEY_ID+':'+env.RAZORPAY_KEY_SECRET),accept:'application/json'},redirect:'manual',signal:AbortSignal.timeout(8000)});
 if(res.status>=300&&res.status<400)throw Error('Payment API redirect rejected');
 if(!res.ok)throw Error('Payment reconciliation unavailable');
 return res.json();
}
const lifecycle=new Set(['subscription.authenticated','subscription.activated','subscription.charged','subscription.completed','subscription.updated','subscription.pending','subscription.halted','subscription.cancelled','subscription.paused','subscription.resumed']);
const refunds=new Set(['refund.created','refund.processed','refund.failed','refund.speed_changed']);
export async function billingWebhook(req,env,now,{fetcher=nativePaymentFetch}={}){
 try{
  if(req.method!=='POST')return result('Method not allowed',405);
  if(!await billingEnabled(env))return result('Not found',404);
  const raw=await rawBody(req);
  if(!raw)return result('Invalid body',413);
  if(!await verifyWebhook(raw,req.headers.get('x-razorpay-signature'),env.RAZORPAY_WEBHOOK_SECRET))return result('Invalid signature',401);
  const eventId=req.headers.get('x-razorpay-event-id');
  if(!eventId||!/^[A-Za-z0-9_-]{1,150}$/.test(eventId))return result('Invalid event ID',400);
  let e;try{e=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(raw))}catch{return result('Invalid event',400)}
  if(e?.account_id!==env.RAZORPAY_ACCOUNT_ID||!integer(e.created_at)||e.created_at>now+300)return result('Invalid account or time',400);
  if(!lifecycle.has(e.event)&&!refunds.has(e.event))return result('Ignored event');
  const db=env.DB,digest=hex(await crypto.subtle.digest('SHA-256',raw));
  const existing=await first(db,'SELECT payload_sha256 FROM billing_events WHERE provider=? AND event_id=?',provider,eventId);
  if(existing)return result(existing.payload_sha256===digest?'Already recorded':'Event ID conflict',existing.payload_sha256===digest?200:409);
  const s=e.payload?.subscription?.entity,p=e.payload?.payment?.entity,r=e.payload?.refund?.entity;
  let sub=null,paymentId=null,charge=null,hold=null;
  if(lifecycle.has(e.event)){
   if(!id(s?.id,'sub'))return result('Invalid subscription',400);
   sub=await first(db,'SELECT s.*,p.provider_plan_id,p.period FROM billing_subscriptions s JOIN billing_plans p ON p.id=s.plan_id WHERE s.provider_subscription_id=?',s.id);
   // A signed event alone cannot associate a subscription with a member.
   if(!sub)return result('Subscription mapping not provisioned',503);
   if(s.plan_id!==sub.provider_plan_id||s.quantity!==1)return result('Plan or quantity mismatch',422);
   if(e.event==='subscription.cancelled'&&s.status!=='cancelled')return result('Cancellation status mismatch',422);
   if(id(p?.id,'pay'))paymentId=p.id;
   if(e.event==='subscription.charged'){
    const start=s.current_start,end=s.current_end,cycle=s.paid_count;
    const maxDays=sub.period==='monthly'?32:367,minDays=sub.period==='monthly'?27:364;
    if(!paymentId||!id(p.invoice_id,'inv')||p.status!=='captured'||p.currency!=='INR'||p.amount!==sub.expected_amount_paise||!integer(start)||!integer(end)||end-start<minDays*86400||end-start>maxDays*86400||!integer(cycle)||cycle===0||start>now+300)return result('Charge needs manual reconciliation',422);
    // The signed subscription.charged payload binds this payment to its exact cycle;
    // the independent API fetch confirms capture, amount, invoice and current refund state.
    const verified=await paymentFromAPI(paymentId,env,fetcher);
    if(verified.id!==paymentId||verified.invoice_id!==p.invoice_id||verified.amount!==p.amount||verified.currency!=='INR'||!integer(verified.amount_refunded))return result('Payment reconciliation mismatch',422);
    if(verified.amount_refunded>0||verified.status==='refunded')hold={paymentId,refundId:'observed-refund'};
    else if(verified.status!=='captured')return result('Payment not captured',422);
    else charge={paymentId,invoice:p.invoice_id,cycle,start,end,amount:p.amount};
   }
  }else{
   if(!id(r?.id,'rfnd')||!id(r.payment_id,'pay'))return result('Invalid refund',400);
   paymentId=r.payment_id;
   if(e.event==='refund.created'||e.event==='refund.processed')hold={paymentId,refundId:r.id};
  }
  // D1 batch is atomic. Every event mutation is conditioned on the exact ledger digest.
  // A different payload with the same event ID cannot modify the ledger during a race.
  const guard="EXISTS(SELECT 1 FROM billing_events WHERE provider=? AND event_id=? AND payload_sha256=?)";
  const g=[provider,eventId,digest],q=[
   prep(db,'INSERT INTO billing_events(provider,event_id,payload_sha256,received_at) VALUES (?,?,?,?) ON CONFLICT DO NOTHING',provider,eventId,digest,now),
   prep(db,'INSERT INTO billing_event_details(provider,event_id,event_type,subscription_id,payment_id,occurred_at) SELECT ?,?,?,?,?,? WHERE '+guard+' ON CONFLICT DO NOTHING',provider,eventId,e.event,sub?.id??null,paymentId,e.created_at,...g)
  ];
  // Cancellation confirmation is independent of paid access and refund handling.
  if(e.event==='subscription.cancelled')q.push(prep(db,"UPDATE billing_cancellation_requests SET status='confirmed',resolved_at=COALESCE(resolved_at,?) WHERE subscription_id=? AND "+guard,now,sub.id,...g));
  if(hold){
   q.push(prep(db,'INSERT INTO billing_refund_holds(payment_id,refund_id,recorded_at) SELECT ?,?,? WHERE '+guard+' ON CONFLICT DO NOTHING',hold.paymentId,hold.refundId,now,...g));
   q.push(prep(db,'UPDATE membership_entitlements SET revoked_at=COALESCE(revoked_at,?) WHERE source_ref=? AND '+guard,now,provider+':'+hold.paymentId,...g));
  }
  if(charge){
   const c=charge,ref=provider+':'+c.paymentId;
   q.push(prep(db,'INSERT INTO billing_charges(payment_id,invoice_id,subscription_id,cycle_number,amount_paise,period_start,period_end,verified_at) SELECT ?,?,?,?,?,?,?,? WHERE '+guard+' ON CONFLICT DO NOTHING',c.paymentId,c.invoice,sub.id,c.cycle,c.amount,c.start,c.end,now,...g));
   // No extension by replay or by a second payment claiming the same invoice/cycle.
   // A refund hold may arrive before the charge; it permanently blocks automatic re-grant.
   q.push(prep(db,"INSERT INTO membership_entitlements(id,member_id,capability,valid_from,valid_until,source_ref) SELECT ?,s.member_id,'premium-research',c.period_start,c.period_end,? FROM billing_charges c JOIN billing_subscriptions s ON s.id=c.subscription_id WHERE c.payment_id=? AND c.invoice_id=? AND c.subscription_id=? AND c.cycle_number=? AND c.amount_paise=? AND c.period_start=? AND c.period_end=? AND NOT EXISTS(SELECT 1 FROM billing_refund_holds h WHERE h.payment_id=c.payment_id) AND "+guard+" ON CONFLICT DO NOTHING",ref,ref,c.paymentId,c.invoice,sub.id,c.cycle,c.amount,c.start,c.end,...g));
  }
  await db.batch(q);
  const saved=await first(db,'SELECT payload_sha256 FROM billing_events WHERE provider=? AND event_id=?',provider,eventId);
  if(saved?.payload_sha256!==digest)return result('Event ID conflict',409);
  return result('Recorded');
 }catch{return result('Billing reconciliation unavailable',503)}
}
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const amount=n=>new Intl.NumberFormat('en-IN',{style:'currency',currency:'INR'}).format(n/100);
const date=n=>new Intl.DateTimeFormat('en-IN',{dateStyle:'medium',timeZone:'Asia/Kolkata'}).format(new Date(n*1000));
function checkoutLink(s){try{const u=new URL(s);return u.protocol==='https:'&&u.hostname==='rzp.io'&&!u.port&&!u.username&&!u.password&&/^\/(?:rzp|i)\/[A-Za-z0-9]+$/.test(u.pathname)&&!u.search&&!u.hash?u.href:null}catch{return null}}
const active="EXISTS(SELECT 1 FROM member_sessions ms JOIN member_profiles m ON m.id=ms.member_id WHERE ms.token_hash=? AND ms.member_id=? AND ms.expires_at>? AND m.status='active')";

 // Only pre-provisioned subscriptions owned by the current active member may use checkout.
async function checkoutSubscription(env,memberId,sessionHash,now,localId){
 if(!await billingEnabled(env)||typeof localId!=='string'||!/^[a-z0-9-]{1,100}$/.test(localId))return null;
 return first(env.DB,'SELECT s.*,p.title,p.period,p.enabled AS plan_enabled,c.status AS cancellation_status,(SELECT event_type FROM billing_event_details e WHERE e.subscription_id=s.id ORDER BY occurred_at DESC,event_id DESC LIMIT 1) AS last_event FROM billing_subscriptions s JOIN billing_plans p ON p.id=s.plan_id LEFT JOIN billing_cancellation_requests c ON c.subscription_id=s.id WHERE s.id=? AND s.member_id=? AND '+active,localId,memberId,sessionHash,memberId,now);
}
export async function verifyCheckoutReturn(env,memberId,sessionHash,now,localId,form){
 const sub=await checkoutSubscription(env,memberId,sessionHash,now,localId);
 if(!sub||!id(sub.provider_subscription_id,'sub'))return false;
 const payment=form.get('razorpay_payment_id'),reportedSub=form.get('razorpay_subscription_id'),signature=form.get('razorpay_signature');
 if([...form.keys()].length!==3||[...form.keys()].some(k=>!['razorpay_payment_id','razorpay_subscription_id','razorpay_signature'].includes(k))||!id(payment,'pay')||reportedSub!==sub.provider_subscription_id)return false;
 // Checkout response authentication is separate from webhook reconciliation; no ledger writes or grants here.
 return verifyWebhook(enc.encode(payment+'|'+sub.provider_subscription_id),signature,env.RAZORPAY_KEY_SECRET);
}
export async function standardCheckoutPage(env,memberId,sessionHash,now,localId){
 const sub=await checkoutSubscription(env,memberId,sessionHash,now,localId);
 if(!sub||sub.plan_enabled!==1||sub.last_event||sub.cancellation_status||!Number.isSafeInteger(sub.checkout_expires_at)||sub.checkout_expires_at<=now||!id(sub.provider_subscription_id,'sub'))return null;
 const contact=await first(env.DB,'SELECT email FROM member_verified_contacts WHERE member_id=? AND '+active,memberId,sessionHash,memberId,now);
 if(!contact?.email)return new Response('<!doctype html><html lang="en"><meta charset="utf-8"><title>Sign in again | Rule &amp; Ratio</title><h1>Verify your billing contact</h1><p>Sign in again to retrieve your verified account email before starting checkout.</p><a href="/login">Sign in again</a></html>',{status:409,headers:{'content-type':'text/html; charset=utf-8','cache-control':'no-store, private','referrer-policy':'no-referrer','x-content-type-options':'nosniff','x-robots-tag':'noindex, nofollow','content-security-policy':"default-src 'none'; frame-ancestors 'none'; base-uri 'none'"}});
 const nonce=hex(crypto.getRandomValues(new Uint8Array(24))),fallback=checkoutLink(sub.checkout_url);
 const action='/account/billing/checkout/'+localId;
 const body='<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Test checkout | Rule &amp; Ratio</title><style>*{box-sizing:border-box}body{font:15px/1.65 system-ui,sans-serif;background:#f5f7fa;color:#202c38;margin:0;padding:20px}main{width:min(100%,650px);background:white;border:1px solid #dce1e6;border-top:4px solid #c99b2b;border-radius:12px;padding:clamp(22px,5vw,40px);margin:5vh auto;box-shadow:0 14px 48px #08223d12;overflow-wrap:anywhere}h1{font:700 clamp(27px,5vw,40px)/1.15 Georgia,serif;letter-spacing:-.025em;color:#08223d}main>p:first-child{color:#82600d;font-size:11px;font-weight:750;letter-spacing:.12em}button{background:#08223d;color:white;padding:13px 22px;border:1px solid #08223d;border-radius:6px;font:650 14px system-ui;cursor:pointer}button:disabled{opacity:.6;cursor:wait}a{color:#143b58;text-underline-offset:4px}button:focus-visible,a:focus-visible{outline:3px solid #82600d;outline-offset:3px}small{color:#526172}</style></head><body><main><p>RULE &amp; RATIO · TEST MODE</p><h1>'+esc(sub.title)+'</h1><p>'+esc(amount(sub.expected_amount_paise))+' / '+esc(sub.period)+'</p><p>No real payments. After authorisation, you will return to Membership. Premium access requires a verified payment webhook.</p><p>Account email: <strong id="billing-email">'+esc(contact.email)+'</strong></p><p>Check that this email is selected in Razorpay before authorising payment. If it differs, correct it or close checkout.</p><button id="start" type="button">Start test subscription</button><p id="status" role="status"></p><form id="receipt" method="post" action="'+esc(action)+'" hidden><input name="razorpay_payment_id"><input name="razorpay_subscription_id"><input name="razorpay_signature"></form><p><a href="/account/membership">Return to membership</a></p>'+(fallback?'<p><a href="'+esc(fallback)+'" target="_blank" rel="noopener noreferrer">Use hosted test checkout instead</a></p>':'')+'<noscript>JavaScript is required for integrated checkout. Use the hosted checkout link if available.</noscript></main><script src="https://checkout.razorpay.com/v1/checkout.js"></script><script nonce="'+nonce+'">const start=document.getElementById("start"),status=document.getElementById("status"),receipt=document.getElementById("receipt"); start.addEventListener("click",()=>{if(typeof Razorpay!=="function"){status.textContent="Checkout could not load. Use the hosted link or try again.";return;} start.disabled=true; try{const checkout=new Razorpay({key:'+JSON.stringify(env.RAZORPAY_KEY_ID)+',subscription_id:'+JSON.stringify(sub.provider_subscription_id)+',name:"Rule & Ratio",description:"Test subscription",prefill:{email:document.getElementById("billing-email").textContent},handler:function(result){for(const name of ["razorpay_payment_id","razorpay_subscription_id","razorpay_signature"]){receipt.elements.namedItem(name).value=result[name]||"";}receipt.submit();},modal:{ondismiss:function(){start.disabled=false;status.textContent="Checkout closed. You can retry or return to membership.";}}}); checkout.on("payment.failed",()=>{status.textContent="Payment attempt failed. Check your membership before retrying.";});checkout.open();}catch{start.disabled=false;status.textContent="Checkout unavailable. Use the hosted link or return to membership.";}});</script></body></html>';
 const policy="default-src 'none'; script-src 'nonce-"+nonce+"' https://checkout.razorpay.com/v1/checkout.js; frame-src https://api.razorpay.com https://checkout.razorpay.com; connect-src https://api.razorpay.com https://checkout.razorpay.com https://lumberjack.razorpay.com; img-src data: https://checkout.razorpay.com https://cdn.razorpay.com; style-src 'unsafe-inline'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'";
 return new Response(body,{headers:{'content-type':'text/html; charset=utf-8','cache-control':'no-store, private','referrer-policy':'same-origin','x-content-type-options':'nosniff','x-frame-options':'DENY','x-robots-tag':'noindex, nofollow','content-security-policy':policy}});
}


const provisioningEnabled=env=>env.BILLING_SELF_SERVICE_ENABLED==='true';
// A conservative sandbox gate: prior subscription or grant requires operator review before new provisioning.
const noExisting="NOT EXISTS(SELECT 1 FROM billing_subscriptions s WHERE s.member_id=?) AND NOT EXISTS(SELECT 1 FROM membership_entitlements e WHERE e.member_id=? AND e.capability='premium-research' AND e.revoked_at IS NULL AND e.valid_from<=? AND e.valid_until>?)";
async function provisioningAPI(env,path,body){
 const res=await nativePaymentFetch('https://api.razorpay.com/v1/'+path,{method:body?'POST':'GET',headers:{authorization:'Basic '+btoa(env.RAZORPAY_KEY_ID+':'+env.RAZORPAY_KEY_SECRET),accept:'application/json',...(body?{'content-type':'application/json'}:{})},...(body?{body:JSON.stringify(body)}:{}),redirect:'manual',signal:AbortSignal.timeout(8000)});
 if(!res.ok)throw Error('Provider request not confirmed');
 return res.json();
}
export async function provisionSubscription(env,memberId,sessionHash,now,form){
 if(!provisioningEnabled(env)||!await billingEnabled(env))return {status:404,message:'Subscription creation unavailable'};
 const planId=form.get('plan');
 if(typeof planId!=='string'||!/^[a-z0-9-]{1,100}$/.test(planId)||[...form.keys()].length!==1)return {status:400,message:'Invalid subscription plan'};
 const db=env.DB,session=[sessionHash,memberId,now];
 const contact=await first(db,'SELECT email FROM member_verified_contacts WHERE member_id=? AND '+active,memberId,...session);
 if(!contact?.email)return {status:409,message:'Sign in again to verify your account email'};
 const existing=await first(db,'SELECT local_id,state FROM billing_provisioning_attempts WHERE member_id=? AND '+active,memberId,...session);
 if(existing){
  if(existing.state==='created'){
   const sub=await checkoutSubscription(env,memberId,sessionHash,now,existing.local_id);
   if(sub&&sub.plan_id===planId&&sub.plan_enabled===1&&!sub.last_event&&!sub.cancellation_status&&sub.checkout_expires_at>now)return {location:'/account/billing/checkout/'+sub.id};
  }
  return {status:409,message:'An existing subscription or provisioning attempt requires review. Check Membership.'};
 }
 const available=await first(db,'SELECT 1 AS ok WHERE '+noExisting+' AND '+active,memberId,memberId,now,now,...session);
 if(!available)return {status:409,message:'An existing subscription or premium entitlement requires review before creating another.'};
 const plan=await first(db,'SELECT * FROM billing_plans WHERE id=? AND enabled=1 AND '+active,planId,...session);
 if(!plan||!id(plan.provider_plan_id,'plan')||plan.currency!=='INR'||!integer(plan.amount_paise)||plan.amount_paise===0)return {status:404,message:'Plan unavailable'};
 // Read-only verification may be retried. Do not reserve or POST against a mismatched plan.
 try{
  const p=await provisioningAPI(env,'plans/'+plan.provider_plan_id);
  if(p.id!==plan.provider_plan_id||p.interval!==1||p.period!==(plan.period==='monthly'?'monthly':'yearly')||p.item?.amount!==plan.amount_paise||p.item?.currency!=='INR')return {status:409,message:'Plan configuration requires review'};
 }catch{return {status:503,message:'Plan verification unavailable. Try again later.'}}
 const localId='rr-auto-'+crypto.randomUUID(),expiry=now+7*86400;
 // Atomic reservation prevents overlapping requests for the same member. No expiry-based unlocking.
 const reserved=await first(db,"INSERT INTO billing_provisioning_attempts(member_id,local_id,plan_id,state,created_at,updated_at) SELECT ?,?,?,'reserved',?,? WHERE "+noExisting+" AND "+active+" AND EXISTS(SELECT 1 FROM member_verified_contacts WHERE member_id=?) AND EXISTS(SELECT 1 FROM billing_plans WHERE id=? AND enabled=1 AND provider_plan_id=? AND amount_paise=? AND currency='INR' AND period=?) ON CONFLICT(member_id) DO NOTHING RETURNING local_id",memberId,localId,planId,now,now,memberId,memberId,now,now,...session,memberId,planId,plan.provider_plan_id,plan.amount_paise,plan.period);
 if(!reserved)return {status:409,message:'Subscription creation already in progress or unavailable. Check Membership.'};
 let providerId=null;
 try{
  const sub=await provisioningAPI(env,'subscriptions',{plan_id:plan.provider_plan_id,total_count:3,quantity:1,customer_notify:false,expire_by:expiry,notes:{rr_attempt:localId}});
  if(id(sub?.id,'sub'))providerId=sub.id;
  const url=checkoutLink(sub?.short_url);
  if(!providerId||sub.plan_id!==plan.provider_plan_id||sub.quantity!==1||sub.total_count!==3||sub.paid_count!==0||sub.status!=='created'||sub.expire_by!==expiry||sub.notes?.rr_attempt!==localId||!url)throw Error('Provider response requires review');
  // Complete mapping before exposing checkout, even if the initiating browser disconnects.
  await db.batch([
   prep(db,"INSERT INTO billing_subscriptions(id,member_id,plan_id,provider_subscription_id,expected_amount_paise,checkout_url,checkout_expires_at,created_at) SELECT ?,?,?,?,?,?,?,? WHERE EXISTS(SELECT 1 FROM billing_provisioning_attempts WHERE member_id=? AND local_id=? AND state='reserved')",localId,memberId,planId,providerId,plan.amount_paise,url,expiry,now,memberId,localId),
   prep(db,"UPDATE billing_provisioning_attempts SET state='created',provider_subscription_id=?,updated_at=? WHERE member_id=? AND local_id=? AND state='reserved'",providerId,now,memberId,localId)
  ]);
  const mapped=await first(db,'SELECT id FROM billing_subscriptions WHERE id=? AND member_id=? AND provider_subscription_id=?',localId,memberId,providerId);
  if(!mapped)throw Error('Mapping unavailable');
  return {location:'/account/billing/checkout/'+localId};
 }catch{
  // The provider may have created the subscription even if the response was lost. Never retry POST automatically.
  try{await prep(db,"UPDATE billing_provisioning_attempts SET state='review',provider_subscription_id=?,updated_at=? WHERE member_id=? AND local_id=? AND state='reserved'",providerId,now,memberId,localId).run()}catch{/* Durable reservation remains in place. */}
  return {status:503,message:'Subscription creation requires operator review. Do not create another subscription.'};
 }
}

const cancellationEnabled=env=>env.BILLING_AUTO_CANCEL_ENABLED==='true';
export async function billingPanel(env,memberId,sessionHash,now){
 if(!await billingEnabled(env))return '';
 const db=env.DB,session=[sessionHash,memberId,now];
 const plans=await all(db,'SELECT id,title,period,amount_paise FROM billing_plans WHERE enabled=1 AND '+active+' ORDER BY amount_paise',...session);
 const subs=await all(db,'SELECT s.*,p.title,p.period,p.enabled AS plan_enabled,c.status AS cancellation_status,c.gateway_state,c.gateway_cycle_end,EXISTS(SELECT 1 FROM billing_event_details t WHERE t.subscription_id=s.id AND t.event_type IN (\'subscription.cancelled\',\'subscription.completed\')) AS terminal_event,EXISTS(SELECT 1 FROM billing_charges bc WHERE bc.subscription_id=s.id AND bc.period_start<=? AND bc.period_end>?) AS paid_cycle,(SELECT event_type FROM billing_event_details e WHERE e.subscription_id=s.id ORDER BY occurred_at DESC,event_id DESC LIMIT 1) AS last_event FROM billing_subscriptions s JOIN billing_plans p ON p.id=s.plan_id LEFT JOIN billing_cancellation_requests c ON c.subscription_id=s.id WHERE s.member_id=? AND '+active+' ORDER BY s.created_at DESC LIMIT 20',now,now,memberId,...session);
 const charges=await all(db,'SELECT c.*,p.title,h.payment_id AS refund_hold FROM billing_charges c JOIN billing_subscriptions s ON s.id=c.subscription_id JOIN billing_plans p ON p.id=s.plan_id LEFT JOIN billing_refund_holds h ON h.payment_id=c.payment_id WHERE s.member_id=? AND '+active+' ORDER BY verified_at DESC LIMIT 100',memberId,...session);
 const self=provisioningEnabled(env);
 const attempt=self?await first(db,'SELECT state FROM billing_provisioning_attempts WHERE member_id=? AND '+active,memberId,...session):null;
 const eligible=self&&!attempt&&await first(db,'SELECT 1 AS ok WHERE '+noExisting+' AND '+active,memberId,memberId,now,now,...session);
 return '<div class="test-notice" role="note"><div><strong>TEST MODE — NO REAL PAYMENT</strong><p>'+(self?'Self-service test subscriptions are available to eligible members.':'Subscription links are provisioned by the operator.')+(cancellationEnabled(env)?' Eligible paid subscriptions can request cycle-end cancellation directly. API acceptance is not final confirmation; unresolved requests require operator review.':' A cancellation request is not a confirmed cancellation; the operator must complete it in the gateway dashboard.')+'</p></div></div><section><h2>Configured test plans</h2><div class="plan-grid">'+(plans.map(p=>'<div class="plan-card"><h3>'+esc(p.title)+'</h3><div class="price-line"><strong>'+esc(amount(p.amount_paise))+'</strong><small>/ '+esc(p.period)+'</small></div>'+(eligible?'<form method="post" action="/account/billing/subscribe"><input type="hidden" name="plan" value="'+esc(p.id)+'"><button type="submit">Subscribe in Test Mode (3 billing cycles)</button></form>':'')+'</div>').join('')||'<p>No test prices configured.</p>')+'</div>'+(self&&!eligible?'<p class="muted">Existing subscription or provisioning attempt: resume an available checkout or contact the operator for review.</p>':'')+'</section><section><h2>My test subscriptions</h2>'+(subs.map(s=>{
  const url=checkoutLink(s.checkout_url),auto=cancellationEnabled(env)&&!!s.paid_cycle;
  const cancellationText=s.cancellation_status==='confirmed'?'confirmed by gateway — paid access is unchanged':s.cancellation_status==='rejected'?'rejected — contact operator':s.gateway_state==='accepted'?'submitted to Razorpay for cycle end '+esc(date(s.gateway_cycle_end))+' — final cancellation not yet confirmed':s.gateway_state==='review'?'requires operator review — outcome unconfirmed':s.gateway_state==='sending'?'submission in progress or unresolved — contact operator if it persists':'requested — operator review required';
  return '<div class="row"><div class="billing-summary"><div><strong>'+esc(s.title)+'</strong><p class="muted">'+esc(s.period)+' billing</p></div><span class="price">'+esc(amount(s.expected_amount_paise))+'</span></div><p class="billing-state">Latest recorded event: '+esc(s.last_event??'Awaiting authorisation')+'</p>'+(url&&s.plan_enabled===1&&s.checkout_expires_at>now&&!s.last_event&&!s.cancellation_status&&!s.terminal_event?'<a class="button" href="/account/billing/checkout/'+esc(s.id)+'">Start integrated test checkout</a> <a href="'+esc(url)+'" target="_blank" rel="noopener noreferrer">Open test checkout</a><p class="muted">Checkout opens in a new tab. After payment, return here and refresh your membership status.</p><a href="/account/membership">Refresh membership status</a>':'')+(s.cancellation_status?'<p class="billing-state">Cancellation request: '+cancellationText+'</p>':s.terminal_event?'<p>Subscription ended — no cancellation request needed.</p>':'<form method="post" action="/account/billing/cancel"><input type="hidden" name="subscription" value="'+esc(s.id)+'"><label><input style="width:auto" type="checkbox" name="confirm" value="yes"> Request cancellation at cycle end'+(auto?' (paid access remains until its expiry)':' (operator review)')+'</label><button>Submit cancellation request</button></form>')+'</div>';
 }).join('')||'<p>No linked test subscriptions.</p>')+'</section><section><h2>Verified test charges</h2>'+(charges.length?'<table class="charge-table"><thead><tr><th scope="col">Payment</th><th scope="col">Billing period</th><th scope="col">Amount</th><th scope="col">Status</th></tr></thead><tbody>'+charges.map(c=>'<tr><td><strong>'+esc(c.title)+'</strong><span class="payment-id">'+esc(c.payment_id)+'</span></td><td>'+esc(date(c.period_start))+'<small>to '+esc(date(c.period_end))+'</small></td><td class="amount-cell">'+esc(amount(c.amount_paise))+'</td><td><span class="billing-state '+(c.refund_hold?'refunded':'paid')+'">'+(c.refund_hold?'Refund hold — access revoked':'Captured and verified')+'</span></td></tr>').join('')+'</tbody></table>':'<p class="muted">No verified charges.</p>')+'<p class="muted">These records are not tax invoices or proof of real payment.</p></section>';
}
export async function requestCancellation(env,memberId,sessionHash,now,form){
 if(!await billingEnabled(env))return false;
 const subscription=form.get('subscription');
 if(typeof subscription!=='string'||!/^[a-z0-9-]{1,100}$/.test(subscription)||form.get('confirm')!=='yes'||[...form.keys()].length!==2||[...form.keys()].some(k=>!['subscription','confirm'].includes(k)))return false;
 const db=env.DB,session=[sessionHash,memberId,now];
 const sub=await first(db,"SELECT s.*,p.provider_plan_id,c.status AS cancellation_status,EXISTS(SELECT 1 FROM billing_event_details t WHERE t.subscription_id=s.id AND t.event_type IN ('subscription.cancelled','subscription.completed')) AS terminal_event,(SELECT MAX(period_end) FROM billing_charges bc WHERE bc.subscription_id=s.id AND bc.period_start<=? AND bc.period_end>?) AS paid_until FROM billing_subscriptions s JOIN billing_plans p ON p.id=s.plan_id LEFT JOIN billing_cancellation_requests c ON c.subscription_id=s.id WHERE s.id=? AND s.member_id=? AND "+active,now,now,subscription,memberId,...session);
 if(!sub)return false;
 // A historic manual request or durable reservation must never be re-submitted.
 if(sub.cancellation_status||sub.terminal_event)return true;
 const auto=cancellationEnabled(env)&&integer(sub.paid_until)&&sub.paid_until>now&&id(sub.provider_subscription_id,'sub')&&id(sub.provider_plan_id,'plan');
 const reserved=await first(db,"INSERT INTO billing_cancellation_requests(subscription_id,requested_at,gateway_state,gateway_cycle_end,gateway_updated_at) SELECT id,?,?,?,? FROM billing_subscriptions WHERE id=? AND member_id=? AND "+active+" AND NOT EXISTS(SELECT 1 FROM billing_event_details t WHERE t.subscription_id=billing_subscriptions.id AND t.event_type IN ('subscription.cancelled','subscription.completed')) ON CONFLICT DO NOTHING RETURNING subscription_id",now,auto?'sending':'manual',auto?sub.paid_until:null,now,subscription,memberId,...session);
 if(!reserved||!auto)return true;
 try{
  const path='subscriptions/'+sub.provider_subscription_id;
  const matches=p=>p?.id===sub.provider_subscription_id&&p.plan_id===sub.provider_plan_id&&p.quantity===1;
  const current=await provisioningAPI(env,path);
  if(!matches(current))throw Error('Subscription identity mismatch');
  if(current.status==='cancelled'){
   await prep(db,"UPDATE billing_cancellation_requests SET status='confirmed',resolved_at=COALESCE(resolved_at,?),gateway_state='accepted',gateway_updated_at=? WHERE subscription_id=? AND status='requested' AND gateway_state='sending'",now,now,subscription).run();return true;
  }
  if(current.status!=='active'||!integer(current.paid_count)||current.paid_count===0||current.current_end!==sub.paid_until)throw Error('Current paid cycle needs review');
  const still=await first(db,"SELECT 1 AS ok FROM billing_cancellation_requests WHERE subscription_id=? AND status='requested' AND gateway_state='sending' AND "+active,subscription,...session);
  if(!still)return true;
  const cancelled=await provisioningAPI(env,path+'/cancel',{cancel_at_cycle_end:true});
  if(!matches(cancelled)||!['active','cancelled'].includes(cancelled.status)||(cancelled.status==='active'&&cancelled.current_end!==sub.paid_until))throw Error('Cancellation response needs review');
  // Active response confirms submission only. Never claim final cancellation from active status.
  await prep(db,"UPDATE billing_cancellation_requests SET gateway_state='accepted',gateway_updated_at=?,status=CASE WHEN ?='cancelled' THEN 'confirmed' ELSE status END,resolved_at=CASE WHEN ?='cancelled' THEN COALESCE(resolved_at,?) ELSE resolved_at END WHERE subscription_id=? AND status='requested' AND gateway_state='sending'",now,cancelled.status,cancelled.status,now,subscription).run();
 }catch{
  // No automatic retry after a possibly accepted POST (including Worker interruption).
  try{await prep(db,"UPDATE billing_cancellation_requests SET gateway_state='review',gateway_updated_at=? WHERE subscription_id=? AND status='requested' AND gateway_state='sending'",now,subscription).run()}catch{/* durable sending reservation remains */}
 }
 return true;
}
