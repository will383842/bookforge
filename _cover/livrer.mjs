import { readFileSync, writeFileSync } from "node:fs";
import sharp from "sharp";
import { chromium } from "playwright";
const D="C:/Users/willi/Bookforge/_cover";
const L_IN=12.529248, H_IN=9.25;

/* 1. PDF de couverture pour KDP — MediaBox posee en pouces, pas en pixels. */
const nav=await chromium.launch();
const page=await nav.newPage();
const b64=readFileSync(`${D}/wrap-final.png`).toString("base64");
await page.setContent(`<!doctype html><html><head><style>
 @page{size:${L_IN}in ${H_IN}in;margin:0} html,body{margin:0;padding:0}
 img{display:block;width:${L_IN}in;height:${H_IN}in}
</style></head><body><img src="data:image/png;base64,${b64}"></body></html>`);
await page.waitForTimeout(800);
const pdf=await page.pdf({width:`${L_IN}in`,height:`${H_IN}in`,printBackground:true,
  margin:{top:"0",bottom:"0",left:"0",right:"0"}});
writeFileSync(`${D}/couverture-full-wrap.pdf`,pdf);
await page.close(); await nav.close();
console.log(`PDF   : couverture-full-wrap.pdf  ${(pdf.length/1048576).toFixed(2)} Mo`);

/* 2. Couverture ebook — face avant HORS fond perdu, 1600 x 2560. */
const FP=Math.round(0.125*300);           // 38 px
const X_AVANT=1921;
const avant=await sharp(`${D}/wrap-final.png`)
  .extract({left:X_AVANT, top:FP, width:3759-X_AVANT-FP, height:2775-2*FP})
  .resize({width:1600,height:2560,fit:"cover",position:"center",kernel:"lanczos3"})
  .jpeg({quality:94}).toBuffer();
writeFileSync(`${D}/couverture-ebook.jpg`,avant);
const m=await sharp(avant).metadata();
console.log(`ebook : couverture-ebook.jpg  ${m.width}x${m.height}  ${(avant.length/1024).toFixed(0)} ko`);
