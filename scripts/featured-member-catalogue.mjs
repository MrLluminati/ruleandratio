// Operator-side only. Rebuild from the current reviewed source and registered original.
import {ensure,sha,staffD1} from './public-release-bridge.mjs';
import {parseMediaPreparation,verifyLiveMedia,regenerateLiveMedia} from './media-release-preparation.mjs';
import {makePackage} from './media-release-package.mjs';
import {releaseFiles} from './media-handoff-contract.mjs';
import {featuredReceiptBinding} from './inline-member-catalogue.mjs';
import {parsePublicArticle,imageReferences,inlineArticlePath} from './verify-public-media.mjs';

const q=value=>"CAST(X'"+Buffer.from(String(value),'utf8').toString('hex')+"' AS TEXT)";
export function featuredCatalogueRelease(m,raw,row,p){
 const files=releaseFiles(p,m);
 const expected=Buffer.from(JSON.stringify(p.receipt,null,2)+'\n');
 ensure(p.receipt.schema==='rr.media-release-package.v1'&&p.receipt.state==='private-not-authorized-for-transfer'&&p.receipt.releaseId===m.releaseId&&p.receipt.revisionSha256===m.revisionSha256&&p.receipt.reviewId===m.reviewId&&Buffer.isBuffer(p.receiptBytes)&&p.receiptBytes.equals(expected)&&p.packageSha256===sha(expected),'Featured package identity differs');
 const receipt=featuredReceiptBinding(m,raw,row,p);
 const candidate=p.files[0].data,data=parsePublicArticle(candidate.toString('utf8')),refs=imageReferences(data);
 ensure(data.slug===m.slug&&inlineArticlePath(data)===m.publicPath&&data.featuredImage&&data.inlineImages===undefined&&refs.length===2&&refs.every((r,i)=>'public'+r.src===files[i+1].destination&&r.sha256===files[i+1].sha256),'Featured-only article references differ from the approved derivatives');
 return {m:{...m,title:data.title,kind:'article',artifactSha256:files[0].sha256},checked:{identity:{destination:m.destination}},candidate,receipt,receiptHash:row.receipt_sha256,manifestHash:sha(raw),files,package:p,source:'featured'};
}
export async function loadFeaturedCatalogueRelease(root,raw,prior){
 const m=parseMediaPreparation(raw);
 const receipts=staffD1(root,`SELECT receipt_sha256,release_id,deployment_id,merge_commit,deployment_commit,observed_at,recorded_at,receipt_json FROM editorial_featured_deployment_receipts WHERE release_id=${q(m.releaseId)} ORDER BY observed_at DESC,recorded_at DESC,receipt_sha256 DESC LIMIT 1`);
 ensure(receipts.length===1,'No registered featured staff deployment receipt for this release');
 const checked=await verifyLiveMedia(root,raw);
 let p;
 if(prior){
  ensure(prior.source==='featured'&&prior.manifestHash===sha(raw),'Featured preparation changed during sync');
  p=prior.package;
 }else p=makePackage(raw,checked,await regenerateLiveMedia(root,checked));
 return featuredCatalogueRelease(m,raw,receipts[0],p);
}
