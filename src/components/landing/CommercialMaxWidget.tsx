import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Send, X, RotateCcw, ArrowUpRight, MessageCircle } from 'lucide-react';
import { AgenteMaxAvatar } from '../common/AgenteMaxAvatar';
import { commercialMaxReply, MAX_GREETING, MAX_SUGGESTIONS, type MaxContext, type MaxReply } from '../../lib/commercialMax';
import { maxPrivateMessage, privateMaxReply, sanitizeMaxContext, type MaxAiContext } from '../../lib/commercialMaxAi';
import type { InquiryChoice } from '../../lib/commercialInquiry';
import './commercialMaxWidget.css';

type Message = { role: 'visitor'; text: string } | { role: 'max'; reply: MaxReply };
type Props = { onOpenForm: (choice?: InquiryChoice) => void; motionPaused?: boolean };
const initial = (): Message[] => [{role:'max',reply:{text:MAX_GREETING,context:{},suggestions:MAX_SUGGESTIONS}}];

export function CommercialMaxWidget({onOpenForm,motionPaused=false}: Props) {
  const [revealed,setRevealed] = useState(false);
  const [hasOpened,setHasOpened] = useState(false);
  // Reveal when the visitor reaches Max's presentation (also handles a deep link below it).
  // Once shown, keep the advisor available until the visitor leaves the homepage.
  useEffect(() => {
    const section=document.getElementById('agente-max');
    if(!section){setRevealed(true);return;}
    let frame=0,finished=false;
    const remove=()=>{
      window.removeEventListener('scroll',schedule);
      window.removeEventListener('resize',schedule);
      if(frame)window.cancelAnimationFrame(frame);
    };
    const check=()=>{
      frame=0;
      if(finished)return;
      if(section.getBoundingClientRect().top<=window.innerHeight*0.85){
        finished=true;
        remove();
        setRevealed(true);
      }
    };
    function schedule(){if(!finished&&!frame)frame=window.requestAnimationFrame(check);}
    window.addEventListener('scroll',schedule,{passive:true});
    window.addEventListener('resize',schedule,{passive:true});
    check();
    return ()=>{finished=true;remove();};
  },[]);
  const [open,setOpen] = useState(false);
  const [messages,setMessages] = useState<Message[]>(initial);
  const [context,setContext] = useState<MaxAiContext>({});
  const [busy,setBusy] = useState(false);
  const [fallback,setFallback] = useState(false);
  const pending = useRef<AbortController|null>(null);
  useEffect(()=>()=>pending.current?.abort(),[]);
  const [input,setInput] = useState('');
  const launcher = useRef<HTMLButtonElement>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const content = useRef<HTMLDivElement>(null);
  const close = () => {
    dialog.current?.close();
    setOpen(false);
    launcher.current?.focus({preventScroll:true});
  };
  useEffect(() => {
    if (open && dialog.current && !dialog.current.open) {
      dialog.current.showModal();
      // Focus the close control rather than summoning the mobile keyboard.
      dialog.current.querySelector<HTMLButtonElement>('[data-max-close]')?.focus({preventScroll:true});
    }
  }, [open]);
  useEffect(() => {
    if (open && content.current) content.current.scrollTop = content.current.scrollHeight;
  }, [messages,open,busy]);
  async function send(value: string, useGemini=false) {
    const text = value.trim().slice(0,400);
    if (!text || pending.current) return;
    const localReply = maxPrivateMessage(text) ? privateMaxReply(context) : commercialMaxReply(text,context);
    // Sensitive data is not even echoed into the transcript; no model call.
    const privateInput=maxPrivateMessage(text);
    setMessages(previous => [...previous.slice(-22),{role:'visitor',text:privateInput?'[Consulta privada omitida]':text}]);
    setInput('');
    if (!useGemini || privateInput) {
      setContext(sanitizeMaxContext(localReply.context));
      setMessages(previous=>[...previous,{role:'max',reply:localReply}]);
      setFallback(false);
      return;
    }
    const controller=new AbortController();
    pending.current=controller;
    setBusy(true);
    setFallback(false);
    const timer=window.setTimeout(()=>controller.abort(),9000);
    let reply=localReply,degraded=true;
    try {
      const response=await fetch('/api/chat?mode=maxinego-commercial-v1',{
        method:'POST',headers:{'Content-Type':'application/json'},
        body:JSON.stringify({mode:'maxinego-commercial-v1',message:text,context:sanitizeMaxContext(context)}),
        signal:controller.signal,
      });
      if(response.ok) {
        const data=await response.json();
        if(data?.success && typeof data.reply?.text==='string' && Array.isArray(data.reply.suggestions)){
          reply=data.reply as MaxReply;
          degraded=data.source!=='gemini';
        }
      }
    } catch { /* Keep the locally verified answer when Gemini is unavailable. */ }
    finally {
      window.clearTimeout(timer);
      if(pending.current===controller) {
        pending.current=null;
        setBusy(false);
        setFallback(degraded);
        setContext(sanitizeMaxContext(reply.context));
        setMessages(previous=>[...previous,{role:'max',reply}]);
      }
    }
  }
  function resetConversation(){
    pending.current?.abort();pending.current=null;
    setBusy(false);setFallback(false);setMessages(initial());setContext({});setInput('');
  }
  function goToForm(plan?: MaxContext['plan'],period?: MaxContext['period']) {
    close();
    onOpenForm(plan && period ? {plan,period} : undefined);
  }
  const last = messages[messages.length-1];
  const suggestions = last.role==='max' ? last.reply.suggestions : MAX_SUGGESTIONS;

  if(!revealed)return null;

  return createPortal(
    <>
      <button ref={launcher} type="button" aria-label="Abrir chat con Agente Max, asesor comercial" aria-expanded={open} aria-controls={open?'max-commercial-dialog':undefined}
        onClick={()=>{setHasOpened(true);setOpen(true);}}
        className="max-commercial-launcher fixed z-40 flex items-center gap-1.5 rounded-full border border-cyan-300/60 bg-gradient-to-br from-[#1769ff] via-[#284ae4] to-[#7c3aed] p-1.5 text-white shadow-[0_6px_24px_rgba(37,99,235,.4)] focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-blue-400 sm:gap-2 sm:pr-4"
        style={{right:'max(12px, env(safe-area-inset-right))',bottom:'max(14px, calc(env(safe-area-inset-bottom) + 10px))'}}>
        {!hasOpened && <span aria-hidden="true" data-testid="max-commercial-invitation"
          className={`max-commercial-invitation ${motionPaused?'max-commercial-invitation--still':''}`}>
          <strong>¡Hola! Soy Max</strong>
          <span>¿Te ayudo a elegir tu plan?</span>
        </span>}
        <span className="flex h-12 w-12 items-center justify-center rounded-full bg-[#0b142a]/70"><AgenteMaxAvatar className="h-11 w-11" showStatusDot={false}/></span>
        <span className="hidden text-left sm:block"><span className="block text-sm font-extrabold">Agente Max</span><span className="block text-[11px] text-blue-100">Asesor comercial</span></span>
      </button>
      {open && <dialog ref={dialog} id="max-commercial-dialog" aria-labelledby="max-commercial-title"
        onCancel={e=>{e.preventDefault();close();}}
        onClick={e=>{if(e.target===e.currentTarget)close();}}
        className="m-0 max-h-none max-w-none border-0 bg-transparent p-0 text-slate-900 dark:text-white backdrop:bg-slate-950/40"
        style={{position:'fixed',inset:'auto max(8px, env(safe-area-inset-right)) max(8px, env(safe-area-inset-bottom)) auto',width:'min(420px, calc(100vw - 16px))'}}>
        <div style={{height:messages.length===1?'min(390px, calc(100dvh - 16px))':'min(650px, calc(100dvh - 16px))',maxHeight:'calc(100dvh - 16px)'}} className="flex min-h-0 flex-col overflow-hidden rounded-2xl border border-blue-200 bg-white shadow-2xl dark:border-[#26395c] dark:bg-[#0b1428]">
          <header className="flex shrink-0 items-center gap-2.5 bg-gradient-to-r from-[#123b91] to-[#342078] px-3 py-2.5 text-white">
            <AgenteMaxAvatar className="h-11 w-11" showStatusDot={false}/>
            <div className="min-w-0 flex-1">
              <h2 id="max-commercial-title" className="text-base font-black leading-tight">Agente Max</h2>
              <p className="text-xs text-blue-100">Asesor comercial de MaxiNego</p>
            </div>
            <button type="button" aria-label="Reiniciar conversación" title="Reiniciar conversación" onClick={resetConversation} className="grid h-10 w-10 shrink-0 place-items-center rounded-xl hover:bg-white/15 focus-visible:outline-2"><RotateCcw className="h-4 w-4"/></button>
            <button data-max-close type="button" aria-label="Cerrar chat" onClick={close} className="grid h-10 w-10 shrink-0 place-items-center rounded-xl hover:bg-white/15 focus-visible:outline-2"><X className="h-5 w-5"/></button>
          </header>
          <div ref={content} className="min-h-0 flex-1 space-y-3 overflow-y-auto overscroll-contain px-3 py-3" role="log" aria-live="polite" aria-label="Conversación con Max">
            {messages.map((m,i)=>m.role==='visitor' ?
              <div key={i} className="ml-auto max-w-[88%] whitespace-pre-line break-words rounded-2xl rounded-br-sm bg-[#2458e9] px-3 py-2.5 text-sm leading-relaxed text-white">{m.text}</div> :
              <div key={i} className="flex items-start gap-1.5">
                <span aria-hidden="true"><AgenteMaxAvatar className="h-8 w-8" showStatusDot={false}/></span>
                <div className="min-w-0 max-w-[calc(100%_-_38px)] space-y-2 rounded-2xl rounded-tl-sm border border-slate-200 bg-slate-50 px-3 py-2.5 text-sm leading-relaxed dark:border-[#203150] dark:bg-[#15223a]">
                  <p className="whitespace-pre-line break-words">{m.reply.text}</p>
                  {m.reply.actions?.map((action,j)=>action.type==='form' ?
                    <button key={j} type="button" onClick={()=>goToForm(action.plan,action.period)} className="flex w-full items-center justify-between gap-2 rounded-xl bg-[#1769ff] px-3 py-2.5 text-left text-xs font-bold text-white hover:bg-blue-700 focus-visible:outline-2 focus-visible:outline-offset-2">{action.label}<ArrowUpRight className="h-4 w-4 shrink-0"/></button>
                    : <a key={j} target="_blank" rel="noopener noreferrer" href={action.type==='legal'?(action.privacy?'/privacidad':'/terminos-y-condiciones'):action.slug?`/demos/${action.slug}`:'/demos'} className="flex items-center justify-between gap-2 rounded-xl border border-blue-300 px-3 py-2.5 text-xs font-bold text-blue-800 hover:bg-blue-50 focus-visible:outline-2 dark:border-blue-700 dark:text-blue-200 dark:hover:bg-blue-950">{action.label}<ArrowUpRight className="h-4 w-4 shrink-0"/></a>)}
                </div>
              </div>)}
            {busy && <div role="status" className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400"><AgenteMaxAvatar className="h-8 w-8" showStatusDot={false}/> Max está preparando tu respuesta…</div>}
          </div>
          <div className="shrink-0 border-t border-slate-200 px-3 pt-2 dark:border-slate-800">
            <div className="flex flex-wrap gap-1.5 pb-2" aria-label="Preguntas sugeridas">
              {suggestions.slice(0,3).map(q=><button key={q} type="button" disabled={busy} onClick={()=>void send(q,false)} className="min-h-9 max-w-full rounded-full border border-blue-200 bg-blue-50 px-3 text-xs font-semibold text-blue-800 hover:bg-blue-100 focus-visible:outline-2 dark:border-blue-800 dark:bg-blue-950/60 dark:text-blue-200 dark:hover:bg-blue-900">{q}</button>)}
            </div>
            <form className="flex items-center gap-2 pb-2" onSubmit={e=>{e.preventDefault();void send(input,true);}}>
              <input value={input} onChange={e=>setInput(e.target.value)} maxLength={400} placeholder="Escribí tu consulta…" aria-label="Consulta para Agente Max" className="min-h-11 min-w-0 flex-1 rounded-xl border border-slate-300 bg-white px-3 text-base text-slate-900 placeholder:text-slate-500 focus:outline-2 focus:outline-blue-500 dark:border-slate-700 dark:bg-[#081122] dark:text-white dark:placeholder:text-slate-400"/>
              <button type="submit" disabled={busy||!input.trim()} aria-label="Enviar consulta" className="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-[#1769ff] text-white focus-visible:outline-2 focus-visible:outline-offset-2 disabled:opacity-50"><Send className="h-5 w-5"/></button>
            </form>
            <div className="flex items-center justify-between gap-2 pb-2 text-[10px] leading-tight text-slate-500 dark:text-slate-400">
              <span>{fallback?'Respuesta guiada disponible. ':'IA de Google Gemini. '}No compartas datos personales. <a href="/privacidad" target="_blank" rel="noopener noreferrer" className="underline">Privacidad</a></span>
              <button onClick={()=>goToForm(context.plan,context.period)} type="button" className="flex shrink-0 items-center gap-1 font-bold text-blue-700 dark:text-blue-300"><MessageCircle className="h-3 w-3"/> Contacto</button>
            </div>
          </div>
        </div>
      </dialog>}
    </>, document.body
  );
}
