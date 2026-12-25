import {copyFile, mkdtemp} from "node:fs/promises";
import {join} from "node:path";
import {tmpdir} from "node:os";
import {createWorker} from "tesseract.js";
import sharp from "sharp";

let languages;
async function prepareLanguages() {
  const dir = await mkdtemp(join(tmpdir(), "wishlist-ocr-"));
  for (const code of ["rus","eng"]) {
    const name = code + ".traineddata.gz";
    await copyFile(new URL("./node_modules/@tesseract.js-data/"+code+"/4.0.0_best_int/"+name,import.meta.url), join(dir,name));
  }
  return dir;
}

function longest(values, min, gap) {
  let start = -1, last = -1, best = [0, 0];
  values.forEach((v, i) => {
    if (v < min) return;
    if (start < 0 || i - last > gap + 1) start = i;
    last = i;
    if (last - start + 1 > best[1] - best[0]) best = [start, last + 1];
  });
  return best;
}

// Look for the solid gallery panel between white gutters, independently of screen zoom.
function gallery(pixels, w, h) {
  const desktop = w > h * 1.12;
  const filled = (x, y) => {
    const i = (y*w+x)*3;
    return Math.min(pixels[i],pixels[i+1],pixels[i+2]) < 250;
  };
  function rows(left, right) {
    const result = new Float32Array(h);
    for (let y=0; y<h; y++) {
      for (let x=left; x<right; x+=3) if (filled(x,y)) result[y]++;
      result[y] *= 3/(right-left);
    }
    return longest(result, .42, Math.round(h*.005));
  }
  let left = 0, right = w;
  if (desktop) {
    const counts = new Float32Array(Math.round(w*.69));
    for (let x=0; x<counts.length; x++) {
      for (let y=Math.floor(h*.31); y<h*.82; y+=3) if (filled(x,y)) counts[x]++;
    }
    [left,right] = longest(counts,h*.049,Math.max(2,Math.round(w*.002)));
  }
  if (right-left < w*.16 || (desktop && right > w*.65)) return;
  const [top, bottom] = rows(left, right);
  if (bottom-top < h*.27 || (desktop ? bottom-top < (right-left)*.62 : bottom>h*.88)) return;
  return {left,top,width:right-left,height:bottom-top};
}

function details(lines, desktop) {
  const priceRe = /(?:^|[^\d])(\d{1,3}(?:[ \u00a0]\d{3})+|\d{1,8})(?:[,.](\d{1,2}))?\s*(?:₽|р(?:уб)?\.?(?=\s|$))/iu;
  const prices = lines.filter(l=>priceRe.test(l.text)).sort((a,b)=>b.h-a.h || a.x-b.x);
  const price = prices[0];
  const article = lines.find(l=>/артикул/i.test(l.text));
  const sku = article && lines.filter(l=>Math.abs(l.y-article.y)<article.h)
    .map(l=>l.text.match(/\b\d{6,10}\b/)?.[0]).find(Boolean);
  const commerce = article || lines.some(l=>/корзин|оценок|купить|отзыв|доставк|характеристик|рассрочк|кешбэк/i.test(l.text));
  if (!commerce || (!price && !sku)) return {};
  const match = price?.text.match(priceRe);
  const rub = match && Number(match[1].replace(/\s/g,"")+"."+(match[2]||"0"));
  const titles = lines.filter(l=>l.confidence>45 && /[а-яёa-z]{3}/i.test(l.text) &&
    !/₽|артикул|добавить|корзин|оценок|купить|отзыв|доставк|характеристик|рассрочк|кешбэк|вопрос|скидк|завтра|продаж|рейтинг/i.test(l.text) &&
    (!desktop || (l.y < (article?.y ?? Infinity) && (!price || l.x < price.x-20))));
  const main = titles.sort((a,b)=>b.h-a.h || a.y-b.y)[0];
  let title;
  if (main) {
    title = titles.filter(l=>Math.abs(l.x-main.x)<main.h*1.4 && l.h>=main.h*.78 &&
      Math.abs(l.y-main.y)<main.h*2.9).sort((a,b)=>a.y-b.y).map(l=>l.text).join(" ").slice(0,90);
  }
  return {title,rub,sku};
}

export async function screenshot(buffer) {
  const original = sharp(buffer,{limitInputPixels:32000000}).rotate().flatten({background:"#fff"}).toColourspace("srgb");
  const {data,info:{width:w,height:h}} = await original.resize({width:2400,height:2800,fit:"inside",withoutEnlargement:true})
    .removeAlpha().raw().toBuffer({resolveWithObject:true});
  const image = () => sharp(data,{raw:{width:w,height:h,channels:3}});
  const box = gallery(data,w,h);
  const desktop = w > 1.12*h;
  const left = desktop ? (box ? box.left + box.width : Math.round(w*.44)) : 0;
  const top = desktop ? (box?.top ?? Math.round(h*.1)) : (box ? box.top+box.height : Math.floor(h*.4));
  const height = Math.min(h-top,Math.round(desktop ? w*.21 : w*1.2));
  const region = await image().extract({left,top,width:w-left,height}).resize(Math.min(2440,(w-left)*2)).grayscale().png().toBuffer();
  languages ??= prepareLanguages();
  const worker = await createWorker(["rus","eng"],1,{langPath:await languages,cacheMethod:"none"});
  try {
    await worker.setParameters({tessedit_pageseg_mode:"11"});
    const {data:result} = await worker.recognize(region, {}, {blocks:true});
    const lines = (result.blocks || []).flatMap(b=>b.paragraphs.flatMap(p=>p.lines.map(l=>({
      text:l.text.trim(),x:l.bbox.x0,y:l.bbox.y0,h:l.bbox.y1-l.bbox.y0,confidence:l.confidence
    }))));
    const parsed = details(lines, desktop);
    const wb = parsed.sku && (lines.some(l=>/wildberries|\bwb\b/i.test(l.text)) || hasPurpleHeader(data,w,h));
    const crop = box && parsed.title && (parsed.rub || parsed.sku) ? box : null;
    return {title:parsed.title, rub:parsed.rub, url:wb ? "https://www.wildberries.ru/catalog/"+parsed.sku+"/detail.aspx" : undefined,
      crop:crop && {x:crop.left/w,y:crop.top/h,w:crop.width/w,h:crop.height/h}};
  } finally { await worker.terminate(); }
}

function hasPurpleHeader(rgb,w,h) {
  for (let y=0; y<h*.28;y+=4) {
    let n=0;
    for(let x=0;x<w;x+=5) {
      const i=(y*w+x)*3;
      if(rgb[i]>95 && rgb[i+1]<100 && rgb[i+2]>165)n++;
    }
    if(n>w*.08)return true;
  }
  return false;
}
