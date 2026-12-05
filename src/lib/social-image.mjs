// Only public, validated media references or the controlled brand fallback.
export const fallbackSocialImage=Object.freeze({src:'/brand/social-card-v1.png',width:1200,height:630,alt:'Rule & Ratio',mime:'image/png'});
export function resolveSocialImage(featuredImage,canonical,absolute){
 if(!canonical)return undefined;
 const v=featuredImage?.featured;
 const image=v?{src:v.src,width:v.width,height:v.height,alt:featuredImage.alt,mime:'image/webp'}:fallbackSocialImage;
 if(v&&(!/^[a-f0-9]{64}$/.test(v.sha256)||v.src!=='/media/featured-'+v.sha256+'.webp'||!Number.isInteger(v.width)||!Number.isInteger(v.height)||v.width<1||v.height<1||v.width>1600||v.height>1600||typeof image.alt!=='string'||!image.alt.trim()))throw Error('Invalid public social image');
 const url=absolute(image.src);
 if(!url||new URL(url).origin!==new URL(canonical).origin||new URL(url).pathname!==image.src)throw Error('Social image must use the confirmed canonical origin');
 return {...image,url,articleSpecific:Boolean(v)};
}
