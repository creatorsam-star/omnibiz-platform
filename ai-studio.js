(() => {
 const $=id=>document.getElementById(id);let ctx=null;
 $("prompt").addEventListener("input",()=>$("charCount").textContent=String($("prompt").value.length));
 $("copy").addEventListener("click",async()=>{try{await navigator.clipboard.writeText($("result").textContent);$("status").textContent="Copied to clipboard."}catch{$("status").textContent="Copy unavailable in this browser."}});
 async function init(){try{ctx=await OmniBizCloud.requireContext();$("status").textContent="Workspace connected. Daily credits are managed in Settings → AI Usage Credits."}catch(e){$("status").textContent=e.message}}
 $("generate").addEventListener("click",async()=>{const prompt=$("prompt").value.trim();if(!prompt){$("status").textContent="Enter a description first.";return}if(!ctx){$("status").textContent="Sign in to your OmniBiz workspace first.";return}
 const button=$("generate");button.disabled=true;button.textContent="Generating…";$("status").textContent="Checking provider and credit availability…";$("copy").disabled=true;
 try{const {data:{session},error:sessionError}=await ctx.client.auth.getSession();if(sessionError||!session)throw new Error("Your session has expired. Sign in again.");
 const response=await fetch(window.OMNIBIZ_SUPABASE_CONFIG.url+"/functions/v1/ai-generate-content",{method:"POST",headers:{"Content-Type":"application/json","apikey":window.OMNIBIZ_SUPABASE_CONFIG.anonKey,"Authorization":"Bearer "+session.access_token},body:JSON.stringify({business_id:ctx.business.id,prompt,content_type:$("contentType").value,tone:$("tone").value})});
 const data=await response.json().catch(()=>({}));if(!response.ok)throw new Error(data.error||"Generation failed.");
 $("result").textContent=data.content||"No content returned."; $("copy").disabled=!data.content;$("status").textContent="Generated successfully. Credits remaining: "+data.balance;
 }catch(e){$("status").textContent=e.message;$("result").textContent="No content generated. If the AI provider is not configured, no credits will be deducted."}
 finally{button.disabled=false;button.textContent="Generate content · 1 credit"}
 });
 init();
})();