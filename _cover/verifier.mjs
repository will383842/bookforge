import sharp from "sharp";
const D="C:/Users/willi/Bookforge/_cover";
const W=3759,H=2775,SECU=112;
const CB={x0:1163,y0:2303,x1:1762,y1:2662};
// On re-rend la couche TEXTE seule pour mesurer ou l'encre se pose.
const {data,info}=await sharp(`${D}/wrap-final.png`).raw().toBuffer({resolveWithObject:true});
const orig=await sharp("C:/Users/willi/Downloads/couverture-full-wrap-3759x2775.png").raw().toBuffer({resolveWithObject:true});
const C=info.channels, Co=orig.info.channels;
let x0=1e9,x1=-1,y0=1e9,y1=-1,dansCB=0;
for(let y=0;y<H;y++)for(let x=0;x<W;x++){
  const i=(y*W+x)*C, j=(y*W+x)*Co;
  const d=Math.abs(data[i]-orig.data[j])+Math.abs(data[i+1]-orig.data[j+1])+Math.abs(data[i+2]-orig.data[j+2]);
  if(d>26){ // pixel modifie = encre posee
    if(x<x0)x0=x; if(x>x1)x1=x; if(y<y0)y0=y; if(y>y1)y1=y;
    if(x>=CB.x0&&x<=CB.x1&&y>=CB.y0&&y<=CB.y1) dansCB++;
  }
}
console.log(`encre composee : x ${x0} -> ${x1}   y ${y0} -> ${y1}`);
console.log(`marge de securite exigee : ${SECU} px de chaque bord`);
console.log(`  gauche ${x0} ${x0>=SECU?"OK":"TROP PRES"}   droite ${W-x1} ${W-x1>=SECU?"OK":"TROP PRES"}`);
console.log(`  haut   ${y0} ${y0>=SECU?"OK":"TROP PRES"}   bas    ${H-y1} ${H-y1>=SECU?"OK":"TROP PRES"}`);
console.log(`pixels composes DANS la zone code-barres : ${dansCB} ${dansCB===0?"OK — zone vierge":"VIOLATION"}`);
