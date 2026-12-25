import { pageView } from "@site/config/page-view";
import type { APIRoute } from "astro";
import { env } from "cloudflare:workers";
import { getEmDashEntry } from "emdash";
import { isRequired, requestPages, bookingDateError, configuredClosedDates } from "../../lib/service-request/form-policy";
import { requestSecurity } from "../../lib/service-request/request-security";

export const prerender = false;
const reply = (status: number, body: object) => new Response(JSON.stringify(body), {
 status, headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" },
});
const limits: Record<string, number> = {ten:100,dien_thoai:24,email:254,chu_de:150,tieu_de:200,noi_dung:3000,hang_xe:100,dong_xe:120,dich_vu:150,ngay_hen:10};
const runtimeSecrets = env as unknown as { EMDASH_ENCRYPTION_KEY?: string };
async function rateKey(request: Request) {
 const ip=request.headers.get("CF-Connecting-IP")||"local";
 const window=Math.floor(Date.now()/600000);
 const secret=runtimeSecrets.EMDASH_ENCRYPTION_KEY;
 if(!secret)throw new Error("Missing rate-limit key");
 const key=await crypto.subtle.importKey("raw",new TextEncoder().encode(secret),{name:"HMAC",hash:"SHA-256"},false,["sign"]);
 const digest=await crypto.subtle.sign("HMAC",key,new TextEncoder().encode(`${window}:${ip}`));
 return {value:Array.from(new Uint8Array(digest),x=>x.toString(16).padStart(2,"0")).join(""),expires:new Date((window+1)*600000).toISOString()};
}
async function verifyTurnstile(token: unknown, request: Request, secret: string) {
 if(!secret)return true;
 if(typeof token!=="string"||token.length<10||token.length>2048)return false;
 const body=new URLSearchParams({secret,response:token});
 const ip=request.headers.get("CF-Connecting-IP");if(ip)body.set("remoteip",ip);
 const response=await fetch("https://challenges.cloudflare.com/turnstile/v0/siteverify",{method:"POST",body,signal:AbortSignal.timeout(8000)});
 if(!response.ok)return false;
 const result=await response.json() as {success?:boolean};
 return result.success===true;
}
export const POST: APIRoute = async ({ request, url }) => {
 if (request.headers.get("Origin") !== url.origin || !request.headers.get("Content-Type")?.startsWith("application/json")) return reply(403,{ok:false,message:"Yêu cầu không hợp lệ."});
 try {
  const reader=request.body?.getReader();
  if(!reader)return reply(400,{ok:false,message:"Dữ liệu không hợp lệ."});
  let length=0;const decoder=new TextDecoder();let raw="";
  try{for(;;){const {value,done}=await reader.read();if(done)break;length+=value.byteLength;if(length>16000){await reader.cancel();return reply(413,{ok:false,message:"Thông tin quá dài."});}raw+=decoder.decode(value,{stream:true});}raw+=decoder.decode();}finally{reader.releaseLock();}
  const body=JSON.parse(raw) as Record<string,unknown>;
  if(!body||typeof body!=="object"||Array.isArray(body))return reply(400,{ok:false,message:"Dữ liệu không hợp lệ."});
  const {kind,id,website}=body;
  if(website||typeof id!=="string"||!/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(id)||(kind!=="booking"&&kind!=="contact"&&kind!=="question"))return reply(400,{ok:false,message:"Yêu cầu không hợp lệ."});
  const storageKind=kind==="question"?"contact":kind;
  const input=body.fields;
  if(!input||typeof input!=="object"||Array.isArray(input))return reply(400,{ok:false,message:"Dữ liệu không hợp lệ."});
  const values:Record<string,string>={};
  const keys=kind==="booking"?["ten","dien_thoai","hang_xe","dong_xe","dich_vu","ngay_hen","noi_dung"]:["ten","dien_thoai","email","chu_de","tieu_de","hang_xe","dong_xe","noi_dung"];
  for(const key of keys){const v=(input as Record<string,unknown>)[key]??"";if(typeof v!=="string"||v.length>limits[key])return reply(400,{ok:false,message:"Vui lòng kiểm tra độ dài thông tin."});values[key]=v.trim();}
  const config=await getEmDashEntry("pages",requestPages[kind],{locale:"vi"});
  if(config.error||!config.entry||config.fallbackLocale)return reply(503,{ok:false,message:"Không thể tải cấu hình biểu mẫu."});
  for(const field of pageView(config.entry.data).form_fields??[]){
   const name=field.name??"";
   if(!keys.includes(name))return reply(503,{ok:false,message:"Cấu hình biểu mẫu chưa được hỗ trợ."});
   if(isRequired(field,kind)&&!values[name])return reply(400,{ok:false,message:`Vui lòng nhập ${field.label||name}.`});
  }
  let phone=values.dien_thoai.replace(/[\s.()-]/g,"").replace(/^(?:\+84|84)/,"0");
  if(values.ten.length<2||!/[\p{L}]/u.test(values.ten)||/\d/.test(values.ten)||!/^0\d{9}$/.test(phone))return reply(400,{ok:false,message:"Vui lòng kiểm tra họ tên và số điện thoại."});
  values.dien_thoai=phone;
  if(values.email&&!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(values.email))return reply(400,{ok:false,message:"Email không hợp lệ."});
  if(kind==="question"&&!values.tieu_de)return reply(400,{ok:false,message:"Vui lòng nhập tiêu đề câu hỏi."});
  if((kind==="contact"||kind==="question")&&!values.noi_dung)return reply(400,{ok:false,message:"Vui lòng nhập nội dung liên hệ."});
  if(kind==="booking"){
   const day=values.ngay_hen, today=new Intl.DateTimeFormat("sv-SE",{timeZone:"Asia/Ho_Chi_Minh",year:"numeric",month:"2-digit",day:"2-digit"}).format(new Date());
   const closedDates=configuredClosedDates((env as unknown as {VQ_BOOKING_CLOSED_DATES?:string}).VQ_BOOKING_CLOSED_DATES);
   const error=bookingDateError(day,today,closedDates);
   if(error)return reply(400,{ok:false,message:error});
  }
  // D1 is private; no public GET route. Atomic insert limits repeated submissions per phone.
  const db=env.DB;
  const payload=JSON.stringify(values);
  const existing=await db.prepare("SELECT id FROM vq_service_requests WHERE id=? AND phone=? AND request_kind=? AND payload=?").bind(id,phone,kind,payload).first();
  if(existing)return reply(200,{ok:true,id});
  const security=requestSecurity();
  if(!security.valid)return reply(503,{ok:false,message:"Hệ thống xác minh chưa sẵn sàng. Vui lòng gọi trực tiếp."});
  const key=await rateKey(request);
  const limited=await db.prepare("INSERT INTO vq_request_rate_limits (key,count,expires_at) VALUES (?,1,?) ON CONFLICT(key) DO UPDATE SET count=count+1 WHERE count<10")
   .bind(key.value,key.expires).run();
  if(!limited.success)throw new Error("Rate limit write failed");
  if(!limited.meta.changes)return reply(429,{ok:false,message:"Bạn đã gửi nhiều yêu cầu. Vui lòng thử lại sau."});
  if(!(await verifyTurnstile(body.turnstileToken,request,security.secret)))return reply(400,{ok:false,message:"Xác minh chống spam chưa thành công. Vui lòng thử lại."});
  if(Math.random()<0.01)await db.prepare("DELETE FROM vq_request_rate_limits WHERE expires_at < ?").bind(new Date().toISOString()).run();
  const result=await db.prepare("INSERT INTO vq_service_requests (id,kind,request_kind,customer_name,phone,email,payload) SELECT ?,?,?,?,?,?,? WHERE (SELECT COUNT(*) FROM vq_service_requests WHERE phone=? AND created_at >= strftime('%Y-%m-%dT%H:%M:%fZ','now','-10 minutes')) < 3 ON CONFLICT(id) DO NOTHING").bind(id,storageKind,kind,values.ten,phone,values.email||null,payload,phone).run();
  if(!result.success)return reply(503,{ok:false,message:"Chưa thể lưu yêu cầu. Vui lòng thử lại."});
  if(!result.meta.changes){const retry=await db.prepare("SELECT id FROM vq_service_requests WHERE id=? AND phone=? AND request_kind=? AND payload=?").bind(id,phone,kind,payload).first();if(retry)return reply(200,{ok:true,id});const conflict=await db.prepare("SELECT id FROM vq_service_requests WHERE id=?").bind(id).first();if(conflict)return reply(409,{ok:false,message:"Mã yêu cầu đã được sử dụng. Vui lòng chỉnh sửa và gửi lại."});return reply(429,{ok:false,message:"Bạn đã gửi nhiều yêu cầu. Vui lòng thử lại sau hoặc gọi trực tiếp."});}
  return reply(201,{ok:true,id});
 } catch(error){if(error instanceof SyntaxError)return reply(400,{ok:false,message:"Dữ liệu không hợp lệ."});console.error("[vq-service-request] unable to persist request");return reply(503,{ok:false,message:"Chưa thể gửi yêu cầu. Vui lòng thử lại hoặc gọi trực tiếp."});}
};
