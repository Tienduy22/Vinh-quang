export function transientSyncError(message:string){return /\b8008\b|\b(?:429|502|503|504)\b|internal server error|timeout|timed out|temporar|network|fetch failed|rate limit|connection reset/i.test(message)&&!/credit|billing|unauthor|forbidden|invalid|corpus changed|restart sync/i.test(message);}
export async function retryTransient<T>(fn:()=>Promise<T>,attempts=3,wait=(ms:number)=>new Promise<void>(r=>setTimeout(r,ms))):Promise<T>{
 for(let i=0;;i++){try{return await fn();}catch(e){if(i+1>=attempts||!transientSyncError(e instanceof Error?e.message:String(e)))throw e;await wait(350*2**i);}}
}
