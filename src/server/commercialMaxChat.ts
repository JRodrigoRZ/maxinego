import { createHash } from 'node:crypto';
import { GoogleGenAI, ThinkingLevel } from '@google/genai';
import { commercialMaxReply, type MaxReply } from '../lib/commercialMax.js';
import { maxIntentPrompt,maxIntentSchema,parseMaxIntent,replyFromMaxIntent,sanitizeMaxContext,maxPrivateMessage,privateMaxReply, type MaxAiContext } from '../lib/commercialMaxAi.js';
export const COMMERCIAL_MAX_MODE='maxinego-commercial-v1';
type ModelCall=(message:string,context:MaxAiContext)=>Promise<string>;
type CommercialResult={success:true;reply:MaxReply;source:'gemini'|'guided';reason?:'privacy'|'rate'|'unavailable'};
type RequestLike={body?:unknown; headers?:Record<string,string|string[]|undefined>;socket?:{remoteAddress?:string};method?:string;query?:Record<string,unknown>};
type HttpResponse={setHeader:(name:string,value:string)=>unknown;status:(code:number)=>{json:(value:unknown)=>unknown}};
// Local per-instance safety valve, not a distributed quota. Provider account quotas remain authoritative.
// Separate budget from the merchant chat; no request payloads or raw IP addresses are retained.
const windows=new Map<string,{expires:number;count:number}>();
export function allowCommercialMax(key:string,now=Date.now()):boolean{
  for(const [k,v] of windows)if(v.expires<=now)windows.delete(k);
  const globalKey='global';
  const ipKey=createHash('sha256').update(key.slice(0,128)).digest('hex');
  const checks:[[string,number,number],[string,number,number],[string,number,number]]=[
    [globalKey,60,20],['ip-minute:'+ipKey,60,6],['ip-hour:'+ipKey,3600,45]
  ];
  if(windows.size>3000||checks.some(([k,,max])=>(windows.get(k)?.count??0)>=max))return false;
  for(const [k,seconds] of checks){
    const prior=windows.get(k);windows.set(k,prior?{...prior,count:prior.count+1}:{expires:now+seconds*1000,count:1});
  }
  return true;
}
export function cleanCommercialRequest(body:unknown):{message:string;context:MaxAiContext}|null {
  if(!body||typeof body!=='object'||Array.isArray(body))return null;
  const b=body as Record<string,unknown>;
  if(b.mode!==COMMERCIAL_MAX_MODE || typeof b.message!=='string'||!b.message.trim()||b.message.length>400)return null;
  // Commercial mode never accepts store identifiers or history with arbitrary text.
  if(['store_id','storeId','tenant_id','tenantId','slug','history','messages'].some(k=>k in b))return null;
  return {message:b.message.trim(),context:sanitizeMaxContext(b.context)};
}
export async function commercialMaxAnswer(message:string,context:MaxAiContext, call?:ModelCall, allowed=true):Promise<CommercialResult>{
  if(maxPrivateMessage(message))return {success:true,reply:privateMaxReply(context),source:'guided',reason:'privacy'};
  const fallback=(reason:CommercialResult['reason']):CommercialResult=>({success:true,reply:commercialMaxReply(message,context),source:'guided',reason});
  // Explicit negation never becomes a positive plan selection through the model.
  if(/\b(no quiero|no me interesa|no necesito|sin pro|sin basic)\b.*\b(pro|basic|basico)\b/i.test(message))return {success:true,reply:commercialMaxReply(message,context),source:'guided'};
  if(!allowed)return fallback('rate');
  if(!call)return fallback('unavailable');
  try{
    const parsed=parseMaxIntent(await call(message,context));
    if(!parsed)return fallback('unavailable');
    return {success:true,reply:replyFromMaxIntent(parsed,context),source:'gemini'};
  }catch{return fallback('unavailable');}
}
async function callGemini(message:string,context:MaxAiContext):Promise<string>{
  const apiKey=process.env.GEMINI_API_KEY||process.env.GOOGLE_API_KEY;
  if(!apiKey)throw new Error('provider-unavailable');
  const model=process.env.GEMINI_MODEL||'gemini-3.5-flash-lite';
  const ai=new GoogleGenAI({apiKey});
  // Existing model and server-only secret. No retries across multiple providers, no DB access, no tools.
  const signal=AbortSignal.timeout(7000);
  const run=async (name:string)=>{
    const response=await ai.models.generateContent({
      model:name,contents:JSON.stringify({question:message,context}),
      config:{systemInstruction:maxIntentPrompt,temperature:0.3,maxOutputTokens:512,responseMimeType:'application/json',responseJsonSchema:maxIntentSchema,abortSignal:signal,
        ...(/gemini-2\.5-flash/.test(name)?{thinkingConfig:{thinkingBudget:0}}:/gemini-3.*flash/.test(name)?{thinkingConfig:{thinkingLevel:ThinkingLevel.LOW}}:{})}
    });
    return response.text??'';
  };
  try{return await run(model);}
  catch(error){
    const status=(error as {status?:number})?.status;
    // Only retry a rejected model/configuration, not overload, quota or timeout.
    if(!signal.aborted&&(status===404||status===400)&&model!=='gemini-3.5-flash-lite')return run('gemini-3.5-flash-lite');
    throw error;
  }
}
export async function handleCommercialMax(req:RequestLike,res:HttpResponse){
  res.setHeader('Cache-Control','no-store');
  res.setHeader('X-Robots-Tag','noindex');
  // Override the legacy merchant handler's wildcard CORS for the homepage-specific API.
  const origin=req.headers?.origin;
  const allowedOrigin=typeof origin==='string' && (/^https:\/\/(www\.)?maxinego\.app$/.test(origin)||(!process.env.VERCEL&&/^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin)));
  res.setHeader('Access-Control-Allow-Origin',allowedOrigin?String(origin):'https://www.maxinego.app');
  res.setHeader('Vary','Origin');
  if(origin&&!allowedOrigin)return res.status(403).json({success:false,error:'Origen no permitido'});
  if(req.query?.mode!==COMMERCIAL_MAX_MODE)return res.status(400).json({success:false,error:'Ruta comercial inválida'});
  const cleaned=cleanCommercialRequest(req.body);
  if(!cleaned)return res.status(400).json({success:false,error:'Consulta comercial inválida'});
  const forwarded=req.headers?.['x-vercel-forwarded-for'];
  const ip=(typeof forwarded==='string'?forwarded.split(',')[0].trim():req.socket?.remoteAddress)||'anonymous';
  const hasKey=!!(process.env.GEMINI_API_KEY||process.env.GOOGLE_API_KEY);
  const allowed=!maxPrivateMessage(cleaned.message)&&allowCommercialMax(ip);
  const result=await commercialMaxAnswer(cleaned.message,cleaned.context,hasKey?callGemini:undefined,allowed);
  return res.status(200).json(result);
}
