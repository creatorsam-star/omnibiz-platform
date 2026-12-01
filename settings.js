(() => {
 const $=id=>document.getElementById(id);
 let ctx=null,user=null;
 const msg=(id,t)=>$(id).textContent=t;
 async function loadNotificationHistory(){if(!ctx)return;const box=$("notificationHistory");try{const r=await ctx.client.rpc("list_notification_events",{target_business:ctx.business.id});if(r.error)throw r.error;box.replaceChildren();if(!r.data?.length){box.textContent="No notification activity yet.";return}r.data.forEach(item=>{const row=document.createElement("div");row.style.cssText="padding:9px 0;border-bottom:1px solid #eaecf0";const title=document.createElement("strong"),detail=document.createElement("div");title.textContent=item.event_type.replaceAll("_"," ")+" · "+item.status.toUpperCase();detail.style.cssText="font-size:.85rem;color:#667085;margin-top:4px";detail.textContent=new Date(item.created_at).toLocaleString()+(item.sent_at?" · Sent "+new Date(item.sent_at).toLocaleString():"")+(item.error_message?" · "+item.error_message:"");row.append(title,detail);box.append(row)})}catch(e){box.textContent="Notification history unavailable: "+e.message}}
 async function start(){
  try{
   ctx=await OmniBizCloud.requireContext();
   const session=await ctx.client.auth.getUser();if(session.error)throw session.error;user=session.data.user;
   $("email").value=user.email||"";
   const profile=await ctx.client.from("profiles").select("full_name").eq("id",user.id).maybeSingle();if(profile.error)throw profile.error;
   $("fullName").value=profile.data?.full_name||user.user_metadata?.full_name||"";
   $("businessName").value=ctx.business.name;$("currency").value=ctx.business.currency||"NGN";
   $("storefrontSlug").value=ctx.business.storefront_slug||"";$("storefrontEnabled").checked=!!ctx.business.storefront_enabled;
   msg("profileStatus","Profile loaded.");msg("businessStatus","Workspace loaded.");msg("storefrontStatus","Storefront settings loaded.");
   const n=await ctx.client.rpc("get_notification_preferences",{target_business:ctx.business.id});if(n.error)throw n.error;
   const pref=n.data?.[0]||{};$("notificationEmail").value=pref.owner_email||user.email||"";
   $("notifyOrderCreated").checked=pref.email_order_created!==false;$("notifyPaymentReceived").checked=pref.email_payment_received!==false;
   $("notifyOrderDispatched").checked=pref.email_order_dispatched!==false;$("notifyOrderDelivered").checked=pref.email_order_delivered!==false;
   msg("notificationStatus","Notification preferences loaded.");await loadNotificationHistory();
  }catch(e){msg("profileStatus","Unable to load profile: "+e.message);msg("businessStatus","Unable to load workspace: "+e.message);msg("notificationStatus","Unable to load notification preferences: "+e.message)}
 }
 $("profileForm").addEventListener("submit",async e=>{e.preventDefault();if(!ctx)return;const full_name=$("fullName").value.trim();try{const r=await ctx.client.from("profiles").upsert({id:user.id,full_name},{onConflict:"id"});if(r.error)throw r.error;const u=await ctx.client.auth.updateUser({data:{full_name}});if(u.error)throw u.error;msg("profileStatus","Profile saved successfully.")}catch(e){msg("profileStatus","Could not save profile: "+e.message)}});
 $("businessForm").addEventListener("submit",async e=>{e.preventDefault();if(!ctx)return;const name=$("businessName").value.trim(),currency=$("currency").value;try{const r=await ctx.client.from("businesses").update({name,currency}).eq("id",ctx.business.id);if(r.error)throw r.error;ctx.business.name=name;ctx.business.currency=currency;msg("businessStatus","Business details saved.")}catch(e){msg("businessStatus","Could not save business details: "+e.message)}});
 $("storefrontForm").addEventListener("submit",async e=>{e.preventDefault();if(!ctx)return;const slug=$("storefrontSlug").value.trim().toLowerCase(),enabled=$("storefrontEnabled").checked;if(enabled&&!/^[a-z0-9][a-z0-9-]{2,39}$/.test(slug)){msg("storefrontStatus","Use 3–40 lowercase letters, numbers or hyphens; start with a letter or number.");return}try{const r=await ctx.client.from("businesses").update({storefront_slug:slug||null,storefront_enabled:enabled}).eq("id",ctx.business.id);if(r.error)throw r.error;ctx.business.storefront_slug=slug||null;ctx.business.storefront_enabled=enabled;msg("storefrontStatus",enabled?"Storefront enabled. Public link: "+location.origin+location.pathname.replace(/settings\.html$/,"store.html")+"?shop="+encodeURIComponent(slug):"Storefront settings saved; public store is disabled.")}catch(e){msg("storefrontStatus","Could not save storefront: "+e.message)}});
 $("notificationForm").addEventListener("submit",async e=>{e.preventDefault();if(!ctx)return;const email=$("notificationEmail").value.trim();if(email&&!/^[^\\s@]+@[^\\s@]+\\.[^\\s@]+$/.test(email)){msg("notificationStatus","Enter a valid email address.");return}try{const r=await ctx.client.rpc("save_notification_preferences",{target_business:ctx.business.id,order_created:$("notifyOrderCreated").checked,payment_received:$("notifyPaymentReceived").checked,order_dispatched:$("notifyOrderDispatched").checked,order_delivered:$("notifyOrderDelivered").checked,notification_email:email||null});if(r.error)throw r.error;msg("notificationStatus","Notification preferences saved. Email delivery activates after the email provider secrets are configured.");await loadNotificationHistory()}catch(e){msg("notificationStatus","Could not save notification preferences: "+e.message)}});
 $("signOut").addEventListener("click",()=>OmniBizCloud.signOut());
 start();
})();