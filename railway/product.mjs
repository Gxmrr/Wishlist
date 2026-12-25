import https from "node:https";
import {lookup} from "node:dns/promises";
import ipaddr from "ipaddr.js";
import {load} from "cheerio";
import sharp from "sharp";

// Never pass client cookies or authorization to shops. Resolve and pin each hop.
async function download(input, kind, signal, hops = 0) {
  const url = new URL(input);
  if (hops>4 || url.href.length>4096 || url.username || url.password || url.port ||
      !["https:", "http:"].includes(url.protocol) || !/^[\w.-]+\.[a-z]{2,}$/i.test(url.hostname)) throw Error("Invalid shop");
  url.protocol = "https:";
  const addresses = await lookup(url.hostname,{all:true, family:4});
  signal.throwIfAborted();
  if (!addresses.length || addresses.some(a=>ipaddr.parse(a.address).range() !== "unicast")) throw Error("Invalid address");
  const response = await new Promise((resolve,reject) => {
    https.get(url,{
      signal, agent:false, family:4, autoSelectFamily:false,
      lookup:(_host,_opts,cb)=>cb(null,addresses[0].address,4),
      headers:{"Accept-Language":"ru,en;q=0.7", "Accept":kind==="image"?"image/avif,image/webp,image/*":"text/html,application/xhtml+xml"}
    },resolve).once("error",reject);
  });
  if ([301,302,303,307,308].includes(response.statusCode) && response.headers.location) {
    response.destroy();
    return download(new URL(response.headers.location,url),kind,signal,hops+1);
  }
  const type = response.headers["content-type"] || "";
  if(response.statusCode!==200 || (kind==="image" && !/^image\/(jpeg|png|webp|avif)/i.test(type))) {
    response.destroy(); throw Error("No product");
  }
  const chunks=[];
  let length=0;
  for await (const piece of response) {
    length+=piece.length;
    if(length > (kind==="image"?8000000:3500000)) throw Error("Too large");
    chunks.push(piece);
  }
  return {data:Buffer.concat(chunks),url};
}

async function picture(url,signal,fromBasket=false) {
  if(!url) return;
  try {
    const data=fromBasket ? await basketFile(url,signal) : (await download(url,"image",signal)).data;
    const image=sharp(data,{limitInputPixels:32000000}).rotate().resize({width:940,height:940,fit:"inside",withoutEnlargement:true});
    for(const quality of [83,60,38]) {
      const bytes=await image.webp({quality}).toBuffer();
      if(bytes.length<=405000) return "data:image/webp;base64,"+bytes.toString("base64");
    }
  } catch {}
}

function productNode(node, depth=0) {
  if (!node || typeof node!=="object" || depth>6) return;
  if ([node["@type"]].flat().some(t=>/^(?:https?:\/\/schema.org\/)?Product(?:Group)?$/i.test(t))) return node;
  for(const child of Array.isArray(node)?node:[node["@graph"],node.mainEntity,node.item]) {
    const result=productNode(child,depth+1);
    if(result) return result;
  }
}

export function metadata(html, url) {
  const $=load(html);
  const meta=key=>$('meta[property="'+key+'"],meta[name="'+key+'"]').attr("content");
  let product;
  for(const tag of $('script[type="application/ld+json"]')) {
    try {product=productNode(JSON.parse($(tag).text()));}catch {}
    if(product) break;
  }
  const first=x=>Array.isArray(x)?x[0]:x;
  const offer=first(product?.offers);
  const spec=first(offer?.priceSpecification);
  const micro=key=>{
    const el=$('[itemprop="'+key+'"]').first();
    return el.attr("content") || el.attr("href") || el.text().trim();
  };
  const raw=offer?.price ?? offer?.lowPrice ?? spec?.price ?? meta("product:price:amount") ?? meta("og:price:amount") ?? micro("price");
  const currency=String(offer?.priceCurrency || spec?.priceCurrency || meta("product:price:currency") || meta("og:price:currency") || micro("priceCurrency") || "").toUpperCase();
  const value=Number(String(raw).replace(/[\s₽]/g,"").replace(",","."));
  const amount=value>0 && value<=999999999 ? Math.round(value*100)/100 : undefined;
  const name=product?.name || meta("og:title") || $("h1").first().text() || (amount && $("title").text());
  if (!name || /captcha|подтвердите|заблокирован|доступ ограничен|проверка браузера|access denied|just a moment|не найден|ошибка 40/i.test(name))return {};
  const img=first(product?.image);
  const src=img?.url || img?.contentUrl || (typeof img==="string" && img) || meta("og:image:secure_url") || meta("og:image") || $('img[itemprop="image"]').attr("src");
  let image;
  try { if(src)image=new URL(src,url).href; }catch {}
  return {title:String(name).replace(/\s+/g," ").trim().slice(0,90),image,
    rub:currency==="RUB" || currency==="RUR" || currency==="₽" || (!currency && (String(raw).includes("₽") || url.hostname.endsWith(".ru")))?amount:undefined,
    byn:currency==="BYN" || (!currency && url.hostname.endsWith(".by"))?amount:undefined};
}

let mapping;
// The product ID is digits only and each origin is fixed by the WB adapter.
async function basketFile(url,signal) {
  const res=await fetch(url,{signal,redirect:"error"});
  if (!res.ok) throw Error("No data");
  const parts=[];
  let length=0;
  for await (const part of res.body) {
    length+=part.length;
    if(length>8000000) throw Error("Too large");
    parts.push(part);
  }
  return Buffer.concat(parts);
}
async function json(url,signal){
  return JSON.parse((await basketFile(url,signal)).toString());
}

async function wildberries(id,signal) {
  const vol=Math.floor(id/100000);
  const prices=json("https://card.wb.ru/cards/v4/detail?appType=1&curr=rub&dest=-1257786&nm="+id,AbortSignal.timeout(4500)).catch(()=>null);
  if(!mapping || mapping.until<Date.now()) {
    const routes=await json("https://cdn.wbbasket.ru/api/v3/upstreams",signal);
    mapping={until:Date.now()+3600000,hosts:routes.origin.mediabasket_route_map[0].hosts};
  }
  const host=mapping.hosts.find(h=>h.vol_range_from<=vol && vol<=h.vol_range_to)?.host;
  if (!/^basket-\d+\.wbbasket\.ru$/.test(host))return {};
  const base="https://"+host+"/vol"+vol+"/part"+Math.floor(id/1000)+"/"+id+"/";
  const [card,photo,list]=await Promise.all([json(base+"info/ru/card.json",signal).catch(()=>null),picture(base+"images/big/1.webp",signal,true),prices]);
  const product=(list?.products || list?.data?.products || []).find(p=>String(p.id)===id);
  const price=product?.sizes?.find(s=>s.price?.product)?.price.product ?? product?.salePriceU;
  return {title:(card?.imt_name || product?.name)?.slice(0,90),photo,rub:price>0?price/100:undefined};
}

export async function importProduct(value) {
  const url=new URL(value);
  const signal=AbortSignal.timeout(11500);
  let wb;
  if (/(^|\.)(wildberries\.(ru|by|kz)|wb\.ru)$/.test(url.hostname)) {
    const id=url.pathname.match(/\/catalog\/(\d{5,12})(?:\/|$)/)?.[1];
    if(id) {
      wb=await wildberries(id,signal).catch(()=>null);
      if(wb?.title && wb?.photo && wb?.rub)return wb;
    }
  }
  const page=await download(url,"html",wb?.title ? AbortSignal.timeout(2500) : signal).catch(()=>null);
  if (!page) return wb || {};
  const {image,...fields}=metadata(page.data.toString(),page.url);
  return {title:wb?.title || fields.title, rub:wb?.rub || fields.rub, byn:fields.byn,
    photo:wb?.photo || await picture(image,signal)};
}
