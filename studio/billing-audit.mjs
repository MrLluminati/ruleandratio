import {billingEnabled} from './billing-sandbox.mjs';
const prep=(db,sql,...args)=>db.prepare(sql).bind(...args);
const all=async(db,sql,...args)=>(await prep(db,sql,...args).all()).results;
const first=(db,sql,...args)=>prep(db,sql,...args).first();
const validId=(v,prefix)=>typeof v==='string'&&new RegExp('^'+prefix+'_[A-Za-z0-9]{1,80}$').test(v);
const int=n=>Number.isSafeInteger(n)&&n>=0;
const email=v=>typeof v==='string'&&v.includes('@')?v.trim().toLowerCase():null;
const statuses=new Set(['created','authenticated','active','pending','halted','cancelled','completed','expired','paused']);
async function get(env,path){
 const r=await globalThis.fetch('https://api.razorpay.com/v1/'+path,{method:'GET',headers:{authorization:'Basic '+btoa(env.RAZORPAY_KEY_ID+':'+env.RAZORPAY_KEY_SECRET),accept:'application/json'},redirect:'manual',signal:AbortSignal.timeout(8000)});
 if(!r.ok)throw Error('Audit API unavailable');
 return r.json();
}
// Scheduled only, no HTTP route. Oldest or never-checked subscriptions first.
// Max 4 subscriptions, 4 * (subscription + plan + customer + 5 payments) provider GETs.
export async function auditBilling(env,now){
 if(env.APP_MODE!=='member'||env.BILLING_AUDIT_ENABLED!=='true'||!await billingEnabled(env))return {checked:0};
 const db=env.DB;
 const subs=await all(db,"SELECT s.*,p.provider_plan_id,p.period,p.amount_paise AS plan_amount,v.email,c.status AS cancel_status,c.gateway_state,c.gateway_cycle_end FROM billing_subscriptions s JOIN billing_plans p ON p.id=s.plan_id LEFT JOIN member_verified_contacts v ON v.member_id=s.member_id LEFT JOIN billing_cancellation_requests c ON c.subscription_id=s.id LEFT JOIN billing_audit_snapshots a ON a.subscription_id=s.id ORDER BY COALESCE(a.checked_at,0),s.id LIMIT 4");
 for(const s of subs){
  const flags=new Set();let complete=1,status=null,paid=null;
  const charges=await all(db,"SELECT c.*,h.payment_id AS refund_hold,e.id AS entitlement_id,e.member_id AS entitlement_member,e.valid_from,e.valid_until,e.revoked_at,e.capability FROM billing_charges c LEFT JOIN billing_refund_holds h ON h.payment_id=c.payment_id LEFT JOIN membership_entitlements e ON e.source_ref='razorpay-test:'||c.payment_id WHERE c.subscription_id=? ORDER BY c.cycle_number DESC LIMIT 6",s.id);
  const count=(await first(db,'SELECT COUNT(*) AS n FROM billing_charges WHERE subscription_id=?',s.id)).n;
  if(charges.length>5){flags.add('PAYMENT_SCAN_LIMIT');complete=0}
  if(s.cancel_status==='requested'&&s.gateway_cycle_end&&now>s.gateway_cycle_end+3600)flags.add('CANCELLATION_OVERDUE_REVIEW');
  if(s.cancel_status==='requested'&&['sending','review','manual'].includes(s.gateway_state))flags.add('CANCELLATION_OPERATOR_REVIEW');
  try{
   if(!validId(s.provider_subscription_id,'sub')||!validId(s.provider_plan_id,'plan'))throw Error('Bad mapping');
   const p=await get(env,'subscriptions/'+s.provider_subscription_id);
   if(p.id!==s.provider_subscription_id||p.plan_id!==s.provider_plan_id||p.quantity!==1){flags.add('SUBSCRIPTION_MAPPING_MISMATCH');throw Error('Bad mapping')}
   if(!statuses.has(p.status)||!int(p.paid_count))throw Error('Incomplete subscription');
   status=p.status;paid=p.paid_count;
   // A count difference is a review signal, not proof of a missing payment. Refund-before-charge can also cause it.
   if(paid!==count)flags.add('PAID_COUNT_LEDGER_DIFFERENCE');
   if(status==='cancelled'&&s.cancel_status==='requested')flags.add('CANCELLATION_NOT_RECONCILED');
   if(s.cancel_status==='confirmed'&&!['cancelled','completed'].includes(status))flags.add('CANCELLATION_STATUS_CONFLICT');
   if(status==='active'&&paid>0&&!charges.some(c=>c.entitlement_member===s.member_id&&c.capability==='premium-research'&&c.revoked_at===null&&c.valid_from<=now&&c.valid_until>now))flags.add('ACTIVE_SUBSCRIPTION_NO_PAID_ACCESS_REVIEW');
   if(status==='active'&&paid>0&&charges.length&&p.current_end!==charges[0].period_end)flags.add('CURRENT_CYCLE_DIFFERENCE');
   try{
    const plan=await get(env,'plans/'+s.provider_plan_id);
    if(plan.id!==s.provider_plan_id||plan.interval!==1||plan.period!==(s.period==='monthly'?'monthly':'yearly')||plan.item?.currency!=='INR'||plan.item?.amount!==s.expected_amount_paise||s.plan_amount!==s.expected_amount_paise)flags.add('PLAN_PRICE_OR_CURRENCY_MISMATCH');
   }catch{flags.add('PLAN_CHECK_UNAVAILABLE');complete=0}
   if(p.customer_id){
    try{
     if(!validId(p.customer_id,'cust'))throw Error('Bad customer ID');
     const customer=await get(env,'customers/'+p.customer_id);
     if(customer.id!==p.customer_id)throw Error('Bad customer ID');
     if(!email(customer.email)||!email(s.email))flags.add('CUSTOMER_EMAIL_UNAVAILABLE');
     else if(email(customer.email)!==email(s.email))flags.add('CUSTOMER_EMAIL_MISMATCH');
    }catch{flags.add('CUSTOMER_CHECK_UNAVAILABLE');complete=0}
   }else if(paid>0){flags.add('CUSTOMER_ID_UNAVAILABLE');complete=0}
   for(const c of charges.slice(0,5)){
    if(c.entitlement_member!==s.member_id||c.capability!=='premium-research'||c.valid_from!==c.period_start||c.valid_until!==c.period_end)flags.add('ENTITLEMENT_MAPPING_REVIEW');
    if(c.refund_hold&&c.revoked_at===null)flags.add('REFUND_HOLD_ACCESS_CONFLICT');
    try{
     if(!validId(c.payment_id,'pay'))throw Error('Bad payment ID');
     const payment=await get(env,'payments/'+c.payment_id);
     if(payment.id!==c.payment_id||payment.invoice_id!==c.invoice_id||payment.amount!==c.amount_paise||c.amount_paise!==s.expected_amount_paise||payment.currency!=='INR')flags.add('PAYMENT_MAPPING_OR_AMOUNT_MISMATCH');
     if(!int(payment.amount_refunded)){flags.add('REFUND_STATE_UNAVAILABLE');complete=0}
     else if((payment.amount_refunded>0||payment.status==='refunded')&&!c.refund_hold)flags.add('PROVIDER_REFUND_NOT_RECONCILED');
     if(!['captured','refunded'].includes(payment.status))flags.add('PAYMENT_STATUS_CONFLICT');
     if(email(payment.email)&&email(s.email)&&email(payment.email)!==email(s.email))flags.add('PAYMENT_EMAIL_MISMATCH');
    }catch{flags.add('PAYMENT_CHECK_UNAVAILABLE');complete=0}
   }
  }catch{flags.add('SUBSCRIPTION_CHECK_UNAVAILABLE');complete=0}
  await prep(db,'INSERT INTO billing_audit_snapshots(subscription_id,checked_at,complete,provider_status,provider_paid_count,ledger_charge_count,flags_json) VALUES (?,?,?,?,?,?,?) ON CONFLICT(subscription_id) DO UPDATE SET checked_at=excluded.checked_at,complete=excluded.complete,provider_status=excluded.provider_status,provider_paid_count=excluded.provider_paid_count,ledger_charge_count=excluded.ledger_charge_count,flags_json=excluded.flags_json WHERE excluded.checked_at>=billing_audit_snapshots.checked_at',s.id,now,complete,status,paid,count,JSON.stringify([...flags].sort())).run();
 }
 return {checked:subs.length};
}
