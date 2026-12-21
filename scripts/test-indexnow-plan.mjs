import test from 'node:test';
import assert from 'node:assert/strict';
import {plan} from './indexnow-plan.mjs';
const a='https://ruleandratio.in/education/a/',b='https://ruleandratio.in/education/b/';
test('deduplicates and excludes receipted URLs',()=>assert.deepEqual(plan([a,a,b],[a,b],[b]).urlList,[a]));
test('rejects preview, foreign, query and unverified URLs',()=>{
 for(const u of ['https://preview.ruleandratio.in/a/','https://example.com/a/',a+'?x=1',b])assert.throws(()=>plan([u],[a]));
});
test('never submits',()=>assert.equal(plan([a],[a]).mode,'dry-run'));
