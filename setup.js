(() => {
 const status=document.getElementById("connectionStatus"),detail=document.getElementById("connectionDetail");
 async function check(){
  const config=window.OMNIBIZ_SUPABASE_CONFIG||{};
  if(!config.url||!config.anonKey||!window.supabase){status.textContent="Not connected yet";status.className="setup-status";detail.textContent="Add the Project URL and publishable/anon key to supabase-config.js, commit the change, then refresh this page.";return}
  try{
   const client=window.supabase.createClient(config.url,config.anonKey);
   const {error}=await client.from("businesses").select("id").limit(1);
   if(error){
    status.textContent="Configuration found, database check failed";status.className="setup-status";
    detail.textContent=error.code==="42P01"||error.code==="PGRST205"?"The project key works, but the OmniBiz database tables were not found. Run supabase/schema.sql in the Supabase SQL Editor.":error.message;
   }else{status.textContent="Supabase connection successful";status.className="setup-status setup-ok";detail.textContent="The project is reachable and the businesses table exists. Sign-up and workspace creation can now be tested."}
  }catch(e){status.textContent="Could not reach Supabase";detail.textContent=e.message||"Check the project URL and network connection."}
 }
 document.getElementById("checkAgain").addEventListener("click",check);check();
})();