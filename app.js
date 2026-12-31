
/* =====================================================
   МОС – СЛИВЕН
   Основна система – Google вход, права и администрация
===================================================== */

const MOS_CONFIG = {
  supabaseUrl: "https://yxjacpegrooryrsnbptv.supabase.co",
  supabaseKey: "sb_publishable_SavU3vEukEZYZ4peMZmO0Q_rbQ9NSLZ",
  siteUrl: "https://mossliven.com",
  adminEmail: "slavov650712@gmail.com"
};

const googleCallback = MOS_CONFIG.siteUrl + "/?portal=google";
const googleAttemptKey = "mos-google-flow-v1";
let mosGoogleReturnPortal = null;
const googleReply = (() => {
  if(location.origin!==MOS_CONFIG.siteUrl || location.pathname!=="/" || location.search!=="?portal=google")return null;
  const params=new URLSearchParams(location.hash.slice(1));
  if(!params.has("id_token") && !params.has("error") && !params.has("state"))return null;
  history.replaceState(null,"","/?portal=google");
  return params;
})();
function randomGoogleValue(){
  return Array.from(crypto.getRandomValues(new Uint8Array(32)),n=>n.toString(16).padStart(2,"0")).join("");
}
async function startGoogle() {
  if(location.origin!==MOS_CONFIG.siteUrl){location.replace(googleCallback);return;}
  try {
    showPortalGate("Пренасочваме към Google…");
    const state=randomGoogleValue(), nonce=randomGoogleValue();
    const hash=await crypto.subtle.digest("SHA-256",new TextEncoder().encode(nonce));
    const digest=Array.from(new Uint8Array(hash),n=>n.toString(16).padStart(2,"0")).join("");
    sessionStorage.setItem(googleAttemptKey,JSON.stringify({state,nonce,started:Date.now(),returnPortal:mosGoogleReturnPortal}));
    const url=new URL("https://accounts.google.com/o/oauth2/v2/auth");
    url.search=new URLSearchParams({
      client_id:"1072812489399-k0mlp3napqb5epmveb37708ujki2okhu.apps.googleusercontent.com",redirect_uri:googleCallback,
      response_type:"id_token",scope:"openid email profile",prompt:"select_account",
      nonce:digest,state
    }).toString();
    location.replace(url.href);
  } catch {
    showPortalGate("Входът не започна. Разреши бисквитките и опитай отново.",true);
  }
}
async function finishGoogle(){
  showPortalGate("Завършваме входа…");
  try{
    const reply=googleReply;
    const raw=sessionStorage.getItem(googleAttemptKey);
    sessionStorage.removeItem(googleAttemptKey);
    const attempt=JSON.parse(raw||"null");
    const age=Date.now()-attempt?.started;
    if(!attempt?.nonce || !attempt.state || !Number.isFinite(age) || age<0 || age>900000 ||
       reply.get("state")!==attempt.state || reply.has("error") || !reply.get("id_token"))throw Error();
    mosGoogleReturnPortal=null;
    const token=reply.get("id_token");
    reply.delete("id_token");
    const {data,error}=await supabaseClient.auth.signInWithIdToken({provider:"google",token,nonce:attempt.nonce});
    if(error||!data?.session?.user)throw Error();
    sessionReady=true;
    return handleAuthenticatedUser(data.session.user);
  }catch{
    googleReply.delete("id_token");
    sessionReady=true;
    window.MOS_STATE.loading=false;
    showPortalGate(googleReply.get("error")==="access_denied"?"Входът е отменен.":"Входът не завърши. Опитай отново от този раздел.",true);
  }
}

const supabaseClient = window.supabase.createClient(
  MOS_CONFIG.supabaseUrl,
  MOS_CONFIG.supabaseKey
);

window.MOS_DB = supabaseClient;

const PERMISSION_KEYS = [
  "admin_panel_access",
  "staff_mail_access",
  "can_manage_news",
  "can_manage_events",
  "can_manage_initiatives",
  "can_manage_gallery",
  "can_manage_team",
  "can_manage_documents",
  "can_view_registrations",
  "can_manage_members",
  "can_view_notifications",
  "can_view_audit_log"
];

const defaultPermissions = Object.fromEntries(
  PERMISSION_KEYS.map(key => [key, false])
);

window.MOS_ACCESS = {
  adminPanel: false,
  staffMail: false,
  permissions: { ...defaultPermissions },
  mailboxes: []
};

window.MOS_STATE = {
  user: null,
  profile: null,
  loading: true,
  members: []
};

const $ = id => document.getElementById(id);

function showMessage(element, message, success = false) {
  if (!element) return;
  element.textContent = message;
  element.style.color = success ? "#16803c" : "#c62828";
}

function escapeHTML(value) {
  return String(value ?? "").replace(/[&<>"']/g, char => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;"
  })[char]);
}

function isSuperAdmin() {
  const {user,profile} = window.MOS_STATE;
  return !!user?.id && profile?.id === user.id &&
    profile.status === "approved" && profile.role === "super_admin";
}

function isAdminMos(profile=window.MOS_STATE.profile){return !!profile?.id&&profile.status==="approved"&&profile.role==="admin"&&profile.admin_unit==="mos"&&mosRoleAssignments.get(profile.id)==="admin_mos";}
function isFullAdmin(){const {user,profile}=window.MOS_STATE;return isSuperAdmin()||(!!user?.id&&user.id===profile?.id&&isAdminMos(profile));}

function canOpenSettings() {
  const { user, profile } = window.MOS_STATE;
  return portal === "admin" && window.MOS_ACCESS.adminPanel === true &&
    !!user?.id && profile?.id === user.id && profile.status === "approved" &&
    ((profile.role === "admin" && profile.admin_unit === "youth") || profile.role === "super_admin" || isAdminMos(profile));
}

function syncMemberAccess() {
  syncPostAdminAccess();
  syncRoleCatalogEditor();
  const allowed=portal==="admin" && canAssignRoles();
  const tab=document.querySelector('[data-admin-tab="members"]');
  const section=document.querySelector('[data-admin-section="members"]');
  if(tab) tab.disabled=tab.hidden=!allowed;
  if(!section)return;
  section.inert=!allowed;
  if(allowed)return;
  const wasOpen=!section.hidden;
  section.hidden=true;
  window.MOS_STATE.members=[];
  $("permission-user-select")?.replaceChildren();
  $("selected-member-details")?.replaceChildren();
  clearAdminProfileView();
  $("permissions-status")?.replaceChildren();
  $("end-membership")?.remove();
  if($("member-role")) loadMemberPermissions("");
  if(wasOpen)document.querySelector('[data-admin-tab="dashboard"]')?.click();
}
document.addEventListener("click",event=>{
  if(event.target.closest('[data-admin-tab="members"]') && !canAssignRoles()){
    event.preventDefault();
    event.stopImmediatePropagation();
    syncMemberAccess();
  }
},true);

function syncRegistrationsAccess(){
 const allowed=hasPermission("can_view_registrations");
 const tab=document.querySelector('[data-admin-tab="registrations"]');
 const section=$("mos-member-registrations")||document.querySelector('[data-admin-section="registrations"]');
 const card=$("stat-pending")?.closest(".admin-stat");
 if(card){card.hidden=!allowed;card.style.display=allowed?"":"none";}
 if(tab)tab.disabled=tab.hidden=true;
 if(!section)return;
 section.inert=!allowed;section.hidden=!allowed;
 if(!allowed){section.open=false;$("admin-registrations-list")?.replaceChildren();$("stat-pending")?.replaceChildren();}
 else if(!isFullAdmin()&&$("admin-registrations-list"))$("admin-registrations-list").textContent="Одобрението на регистрации е достъпно за Супер администратор и Админ МОС.";
}

function canManagePostSection(){
 return portal==="admin"&&window.MOS_ACCESS.adminPanel===true&&isSuperAdmin();
}
function syncPostAdminAccess(){
 const tab=document.querySelector('[data-admin-tab="mailboxes"]'),section=document.querySelector('[data-admin-section="mailboxes"]');
 if(!tab||!section)return;
 const allowed=canManagePostSection();
 tab.hidden=tab.disabled=!allowed;section.inert=!allowed;
 if(!allowed){
  const wasOpen=!section.hidden;section.hidden=true;
  $("mos-staff-profile")?.replaceChildren(new Option("Избери профил",""));
  $("mos-staff-list")?.replaceChildren();
  if($("mos-staff-input"))$("mos-staff-input").value="";
  if(wasOpen)document.querySelector('[data-admin-tab="dashboard"]')?.click();
 }
}
let mosStaffLoadRevision=0;
async function mosRefreshStaffAddressLabel(userId=window.MOS_STATE.user?.id){
 const label=$("mos-profile-staff-address");
 const link=$("mos-integrated-mail-link");if(link){link.hidden=true;link.style.display="none";}
 if(!label||!userId)return;
 label.hidden=true;label.textContent="";
 try{
  const {data,error}=await supabaseClient.from("mos_staff_addresses").select("address").eq("profile_id",userId).order("address");
  if(error||window.MOS_STATE.user?.id!==userId||window.MOS_STATE.profile?.status!=="approved")return;
  const addresses=(data||[]).map(row=>row.address);
  label.textContent=addresses.join(" · ");label.hidden=!addresses.length;if(link){link.hidden=!addresses.length;link.style.display=addresses.length?"inline-flex":"none";}
 }catch{}
}
function setupPostAdminSection(){
 const members=document.querySelector('[data-admin-section="members"]'),memberTab=document.querySelector('[data-admin-tab="members"]');
 if(!members||!memberTab)return;
 const tab=mediaNode("button","Служебни адреси");tab.type="button";tab.className="admin-tab";tab.dataset.adminTab="mailboxes";tab.hidden=tab.disabled=true;memberTab.after(tab);
 const section=mediaNode("section");section.className="admin-section";section.dataset.adminSection="mailboxes";section.hidden=true;section.inert=true;
 section.innerHTML='<h2>Служебни адреси</h2><p>Свържи вече създаден служебен имейл с одобрен профил. Единствено Супер администраторът може да добавя или премахва адреси.</p><div class="admin-form"><label>Потребител<select id="mos-staff-profile"><option value="">Избери профил</option></select></label><div id="mos-staff-list" class="admin-list"></div><label>Съществуващ служебен адрес<input id="mos-staff-input" type="email" placeholder="име@mossliven.com" autocomplete="off"></label><button id="mos-staff-add" type="button" class="button button-primary" disabled>Добави адрес към профила</button><button id="mos-staff-refresh" type="button" class="button button-secondary">Обнови</button><p id="mos-staff-status" role="status"></p></div><p>След като свържеш адрес, активирай кутията еднократно. Членовете влизат през профила си без допълнителна парола.</p><a class="button button-secondary" href="/mail/?manage=1">Активирай пощенски кутии</a>';
 members.after(section);
 const picker=$("mos-staff-profile"),input=$("mos-staff-input"),list=$("mos-staff-list"),add=$("mos-staff-add"),status=$("mos-staff-status");
 let busy=false;
 const update=()=>{picker.disabled=busy||!canManagePostSection();input.disabled=add.disabled=busy||!canManagePostSection()||!picker.value;};
 async function loadAddresses(){
  const target=picker.value,rev=++mosStaffLoadRevision;
  list.replaceChildren();update();if(!canManagePostSection()||!target)return;
  list.textContent="Зареждане…";
  const {data,error}=await supabaseClient.from("mos_staff_addresses").select("address").eq("profile_id",target).order("address");
  if(rev!==mosStaffLoadRevision||picker.value!==target||!canManagePostSection())return;
  list.replaceChildren();
  if(error){list.textContent="Неуспешно зареждане. Опитай отново.";return;}
  if(!data?.length)list.textContent="Няма свързани служебни адреси.";
  for(const row of data||[]){
   const item=mediaNode("div");item.className="post-assigned-row";item.style.cssText="display:flex;align-items:center;justify-content:space-between;gap:12px;padding:10px 0;flex-wrap:wrap";
   const value=mediaNode("strong",row.address),remove=mediaNode("button","Премахни");remove.type="button";remove.className="post-detach";
   remove.onclick=async()=>{
    if(busy||!canManagePostSection()||picker.value!==target||!confirm("Да прекратя ли свързването на "+row.address+" с този профил? Самата пощенска кутия няма да се изтрие."))return;
    busy=true;update();remove.disabled=true;
    try{
     const {data:deleted,error}=await supabaseClient.from("mos_staff_addresses").delete().eq("profile_id",target).eq("address",row.address).select("address");
     if(error||deleted?.length!==1)throw Error("Промяната не е потвърдена.");
     showMessage(status,"Адресът е премахнат от профила.",true);
     await mosRefreshStaffAddressLabel();
    }catch{showMessage(status,"Адресът не можа да бъде премахнат.");}
    finally{busy=false;update();if(canManagePostSection())await loadAddresses();}
   };item.append(value,remove);list.append(item);
  }
 }
 async function loadProfiles(){
  if(!canManagePostSection()||busy)return;
  const previous=picker.value||window.MOS_STATE.user?.id||"",actor=window.MOS_STATE.user?.id;
  busy=true;update();status.textContent="Зареждане на профилите…";
  try{
   const {data,error}=await supabaseClient.from("profiles").select("id,full_name,role").eq("status","approved").order("full_name");
   if(error)throw error;
   if(!canManagePostSection()||actor!==window.MOS_STATE.user?.id)return;
   picker.replaceChildren(new Option("Избери профил",""));
   for(const p of data||[])picker.add(new Option((p.full_name||"Без име")+(p.id===actor?" (Ти)":""),p.id));
   picker.value=previous;status.textContent="";
  }catch{showMessage(status,"Профилите не се заредиха. Натисни „Обнови“.");}
  finally{busy=false;update();if(canManagePostSection())await loadAddresses();}
 }
 picker.onchange=()=>{input.value="";status.textContent="";void loadAddresses();};
 $("mos-staff-refresh").onclick=()=>void loadProfiles();
 add.onclick=async()=>{
  if(busy||!canManagePostSection()||!picker.value)return;
  const target=picker.value;let address;
  try{address=mosStaffAddress(input.value);}catch(error){showMessage(status,error.message);return;}
  busy=true;update();
  try{
   const {data,error}=await supabaseClient.from("mos_staff_addresses").insert({profile_id:target,address}).select("address");
   if(error||data?.length!==1)throw Error(error?.code==="23505"?"Адресът вече е свързан с този профил.":"Адресът не можа да бъде добавен.");
   input.value="";showMessage(status,"Адресът е свързан с профила.",true);await mosRefreshStaffAddressLabel();
  }catch(error){showMessage(status,error.message);}
  finally{busy=false;update();if(canManagePostSection())await loadAddresses();}
 };
 document.addEventListener("click",event=>{if(event.target.closest('[data-admin-tab="mailboxes"]')){if(!canManagePostSection()){event.preventDefault();event.stopImmediatePropagation();syncPostAdminAccess();}else void loadProfiles();}},true);
 syncPostAdminAccess();
}

function setupMemberHub(){
 const hub=document.querySelector('[data-admin-section="members"]'),old=document.querySelector('[data-admin-section="registrations"]'),list=$("admin-registrations-list");
 if(!hub||!old||!list)return;
 const header=hub.querySelector("h2");if(header)header.textContent="Членове и права";
 const note=hub.querySelector("p");if(note)note.textContent="Профили, роли, индивидуални права и регистрации на едно място.";
 const group=mediaNode("details");group.id="mos-member-registrations";group.className="admin-note";group.hidden=true;
 const summary=mediaNode("summary","Регистрации и чакащи одобрение");summary.style.cssText="cursor:pointer;font-weight:700;color:#102747;font-size:17px";
 group.append(summary,list);hub.append(group);old.remove();
 document.querySelector('[data-admin-tab="registrations"]')?.remove();
 group.addEventListener("toggle",()=>{if(group.open&&hasPermission("can_view_registrations"))void loadMemberApprovalList();});
 syncRegistrationsAccess();
}
document.addEventListener("click",event=>{
  if(event.target.closest('[data-admin-tab="registrations"]') && !hasPermission("can_view_registrations")){
    event.preventDefault();
    event.stopImmediatePropagation();
    syncRegistrationsAccess();
  }
},true);

function syncSettingsAccess() {
  syncRegistrationsAccess();
  const allowed = canOpenSettings();
  const tab = document.querySelector('[data-admin-tab="settings"]');
  const section = document.querySelector('[data-admin-section="settings"]');
  if (tab) {
    tab.hidden = !allowed;
    tab.disabled = !allowed;
  }
  if (!section) return;
  section.inert = !allowed;
  if (allowed) return;
  const wasOpen = !section.hidden;
  section.hidden = true;
  MOS_SITE_SETTINGS_CACHE = {};
  $("admin-settings-form")?.reset();
  $("settings-admin-status")?.replaceChildren();
  if (wasOpen) document.querySelector('[data-admin-tab="dashboard"]')?.click();
}

document.addEventListener("click", event => {
  if (event.target.closest('[data-admin-tab="settings"]') && !canOpenSettings()) {
    event.preventDefault();
    event.stopImmediatePropagation();
    syncSettingsAccess();
  }
}, true);

function hasPermission(name) {
  if(portal==="editor"){const page=restrictedEditorPage();return !!page&&restrictedEditorAllowed()&&MOS_PAGE_EDITORS[page].permission===name;}
  if(name==="can_view_audit_log")return portal==="admin"&&canAssignRoles();
  if(name==="can_view_registrations" && !canOpenSettings()) return false;
  return isFullAdmin() ||
    window.MOS_ACCESS.permissions?.[name] === true;
}

window.MOS_HAS_PERMISSION = hasPermission;

let credits = new Map();
function clearCredits() {
  credits.clear();
  document.querySelectorAll(".mos-credit").forEach(el => el.remove());
}
function creditLine(container, kind, id) {
  const key = kind + "/" + id;
  const line = document.createElement("small");
  line.className = "mos-credit";
  line.dataset.item = key;
  line.style.cssText = "font-size:12px;color:#51657a;display:block;margin:6px 0";
  container.append(line);
  renderCredit(line);
}
function renderCredit(line) {
  const item = credits.get(line.dataset.item);
  const parts = [];
  if (window.MOS_STATE.profile?.status === "approved" && item) {
    if (item.creator) parts.push("Автор: " + item.creator);
    if (item.editor) parts.push("Редакция: " + item.editor);
  }
  line.textContent = parts.join(" · ");
  line.style.display = parts.length ? "block" : "none";
}
async function refreshCredits() {
  const profile = window.MOS_STATE.profile;
  if (profile?.status !== "approved") return;
  try {
    const { data, error } = await supabaseClient.rpc("mos_content_credits");
    if (profile !== window.MOS_STATE.profile) return;
    if (error) throw error;
    credits = new Map(data.map(row => [row.kind + "/" + row.item_id, row]));
    document.querySelectorAll(".mos-credit").forEach(renderCredit);
  } catch (e) {
    console.warn("Имената не се заредиха.", e.message);
  }
}
// Shared live presence for approved users across permitted site, admin, mail and editor portals.
let sitePresenceController=null;
function stopSitePresence(){
 const old=sitePresenceController;sitePresenceController=null;old?.stop();
}
function startSitePresence(){
 const actor=window.MOS_STATE.user?.id,profile=window.MOS_STATE.profile;
 const portalAllowed=()=>portal==='site'||(portal==='admin'&&window.MOS_ACCESS.adminPanel)||(portal==='mail'&&window.MOS_ACCESS.staffMail)||(portal==='editor'&&restrictedEditorAllowed());
 if(!portalAllowed()||!actor||profile?.status!=='approved'||profile.id!==actor){stopSitePresence();return;}
 if(sitePresenceController?.actor===actor){sitePresenceController.refresh();return;}
 stopSitePresence();
 let sessionId;try{sessionId=crypto.randomUUID()}catch{return;}
 const menu=$("user-menu");
 if(!menu)return;
 if(!$("mos-site-presence-style")){
  const style=document.createElement("style");style.id="mos-site-presence-style";
  style.textContent=".mos-site-presence{position:relative;flex:0 0 auto;min-width:0}.mos-site-presence>summary{display:flex;align-items:center;gap:8px;list-style:none;cursor:pointer;background:#e6f4ed;color:#075b49;border:1px solid #c6e5d7;border-radius:12px;padding:10px 13px;font:600 13px/1.3 system-ui,sans-serif;white-space:nowrap}.mos-site-presence>summary::-webkit-details-marker{display:none}.mos-site-presence>summary:before{content:'';width:9px;height:9px;border-radius:50%;background:#198f61;box-shadow:0 0 0 3px #d1ecdf}.mos-site-presence>summary:focus-visible{outline:2px solid #08775f;outline-offset:2px}.mos-site-presence-card{position:absolute;top:calc(100% + 10px);right:0;width:300px;max-width:90vw;z-index:1000;border:1px solid #dce5ed;border-radius:14px;background:white;box-shadow:0 12px 30px #10274726;padding:16px;text-align:left;color:#102747;font:14px/1.4 system-ui,sans-serif}.mos-site-presence-card strong{display:block;font-size:15px}.mos-site-presence-card small{display:block;color:#52687a;font-size:12px}.mos-site-presence-list{display:grid;max-height:300px;overflow:auto;margin:10px 0}.mos-site-presence-person{display:grid;grid-template-columns:10px minmax(0,1fr);align-items:start;gap:10px;padding:9px 0;border-top:1px solid #edf2f6}.mos-site-presence-dot{width:9px;height:9px;margin-top:5px;border-radius:100%;background:#a7b3bd}.mos-site-presence-dot.online{background:#1b9b66}.mos-site-presence-person b{display:block;overflow-wrap:anywhere;font-size:13px}.mos-site-presence-person small.online{color:#08775f;font-weight:600}@media(max-width:720px){.mos-site-presence>summary{padding:9px 10px;font-size:12px}.mos-site-presence-card{position:fixed;top:85px;left:12px;right:12px;width:auto;max-width:none;max-height:70vh;overflow:auto}}";
  document.head.append(style);
 }
 const panel=document.createElement("details");panel.id="mos-site-presence";panel.className="mos-site-presence";panel.hidden=true;panel.style.display="none";
 const summary=document.createElement("summary");summary.textContent="Активност в сайта";
 const card=document.createElement("div");card.className="mos-site-presence-card";
 const title=document.createElement("strong");title.textContent="Активност в сайта";
 const count=document.createElement("small");
 const roster=document.createElement("div");roster.className="mos-site-presence-list";
 const note=document.createElement("small");note.textContent="Вижда се само приблизителният текущ раздел на вписаните одобрени профили. Не се показват адреси на кутии, писма или действия. Обновява се на около 25 секунди.";
 card.append(title,count,roster,note);panel.append(summary,card);
 const profileCard=$("mos-profile-card"),logout=$("logout-button");menu.insertBefore(panel,profileCard?.parentNode===menu?profileCard:logout?.parentNode===menu?logout:null);
 let busy=false,queued=false,stopped=false,suspended=false,announced=false,timer=null,lastSignature="",lastSection="";
 const sectionElements=portal==="admin"?[...document.querySelectorAll("[data-admin-section]")]:[...document.querySelectorAll(".page-view[id^='page-']")];
 function currentSection(){
  if(portal==="mail")return "mail:workspace";
  if(portal==="editor")return "editor:"+(restrictedEditorPage()||"");
  const active=sectionElements.find(e=>!e.hidden&&e.getClientRects().length>0);
  return portal==="admin"?"admin:"+(active?.dataset.adminSection||"dashboard"):"site:"+(active?.id.slice(5)||"начало");
 }
 function sectionChanged(){if(visible()&&currentSection()!==lastSection)void sync();}
 const sectionObserver=new MutationObserver(sectionChanged);
 const allowed=()=>portalAllowed()&&window.MOS_STATE.user?.id===actor&&window.MOS_STATE.profile?.id===actor&&window.MOS_STATE.profile?.status==="approved";
 const visible=()=>!stopped&&!suspended&&allowed()&&document.visibilityState==="visible";
 function conceal(){panel.hidden=true;panel.style.display="none";panel.open=false;roster.replaceChildren();lastSignature="";}
 function draw(data){
  if(data?.can_view!==true||!Array.isArray(data.users)){conceal();return;}
  const rows=data.users.slice().sort((a,b)=>Number(b.online===true)-Number(a.online===true)||String(a.name).localeCompare(String(b.name),"bg"));
  const online=rows.filter(x=>x.online===true).length;
  panel.hidden=false;panel.style.display="inline-block";
  summary.textContent="Активност в сайта · "+online;
  count.textContent=online+" на линия от "+rows.length+" одобрени потребители";
  summary.setAttribute("aria-label","Активност в сайта: "+online+" на линия");
  const sig=JSON.stringify(rows);
  if(sig===lastSignature)return;lastSignature=sig;
  roster.replaceChildren();
  for(const person of rows){
   const item=document.createElement("div");item.className="mos-site-presence-person";
   const dot=document.createElement("span");dot.className="mos-site-presence-dot"+(person.online===true?" online":"");dot.setAttribute("aria-hidden","true");
   const text=document.createElement("div");const name=document.createElement("b");name.textContent=(person.name||"Потребител")+(person.self===true?" (Ти)":"");
   const status=document.createElement("small");status.textContent=person.online===true?["На линия",person.role_label,person.section].filter(Boolean).join(" · "):"Извън линия";status.className=person.online===true?"online":"";
   text.append(name,status);item.append(dot,text);roster.append(item);
  }
 }
 async function sync(){
  if(busy){queued=true;return;}
  const on=visible();
  if(!on&&!announced)return;
  busy=true;if(on)announced=true;
  try{
   const section=on?currentSection():null;lastSection=section||"";
   const {data,error}=await supabaseClient.rpc("mos_site_presence_section",{p_session:sessionId,p_active:on,p_section:section});
   if(!on){announced=!!error;return;}
   if(!visible()){queued=true;return;}
   if(error)conceal();else draw(data);
  }catch{if(on&&visible())conceal();}
  finally{busy=false;if(queued){queued=false;void sync();}}
 }
 function onVisibility(){if(!visible())conceal();void sync();}
 function hide(){suspended=true;conceal();void sync();}
 function resume(){suspended=false;void sync();}
 function stop(){if(stopped)return;stopped=true;clearInterval(timer);sectionObserver.disconnect();window.removeEventListener("hashchange",sectionChanged);document.removeEventListener("visibilitychange",onVisibility);window.removeEventListener("pagehide",hide);window.removeEventListener("pageshow",resume);panel.remove();void sync();}
 for(const el of sectionElements)sectionObserver.observe(el,{attributes:true,attributeFilter:["hidden","class","style"]});
 window.addEventListener("hashchange",sectionChanged);
 document.addEventListener("visibilitychange",onVisibility);
 window.addEventListener("pagehide",hide);
 window.addEventListener("pageshow",resume);
 timer=setInterval(()=>{if(!allowed()){stop();return;}if(visible()||announced)void sync();},25000);
 sitePresenceController={actor,stop,refresh:()=>void sync()};
 void sync();
}

// Section editing on the public website. Server-side permissions protect every save.
const MOS_PAGE_EDITORS={
 home:{view:"начало",label:"Начало",admin:"settings",fields:[
 ["eyebrow","Надзаглавие",".hero-content .eyebrow"],["title","Заглавие (основна част)",".hero-content h1","firstText"],["highlight","Заглавие (акцент)",".hero-content h1 span"],["intro","Описание",".hero-description","long"],["primary","Първи бутон",".hero-actions a:nth-child(1)"],["secondary","Втори бутон",".hero-actions a:nth-child(2)"],["card_title","Декоративна карта – заглавие",".decoration-card strong"],["card_text","Декоративна карта – текст",".decoration-card span","long"]]},
 about:{view:"за-нас",label:"За нас",admin:"settings",fields:[
 ["eyebrow","Надзаглавие",".section-heading .eyebrow"],["heading","Заглавие",".section-heading h2"],["intro","Описание",".section-intro","long"],["feature1_title","Първа карта – заглавие",".feature-card:nth-child(1) h3"],["feature1_text","Първа карта – описание",".feature-card:nth-child(1) p","long"],["feature2_title","Втора карта – заглавие",".feature-card:nth-child(2) h3"],["feature2_text","Втора карта – описание",".feature-card:nth-child(2) p","long"],["feature3_title","Трета карта – заглавие",".feature-card:nth-child(3) h3"],["feature3_text","Трета карта – описание",".feature-card:nth-child(3) p","long"]]},
 contacts:{view:"контакти",label:"Контакти",admin:"settings",fields:[["eyebrow","Надзаглавие",".contact-section .eyebrow"],["heading","Заглавие",".contact-section h2"],["intro","Описание",".contact-section > p:not(.eyebrow)","long"],["button","Текст на бутона","#public-contact-link"]]},
 initiatives:{view:"инициативи",label:"Инициативи",admin:"initiatives",permission:"can_manage_initiatives"},
 news:{view:"новини",label:"Новини",admin:"news",permission:"can_manage_news"},
 events:{view:"събития",label:"Събития",admin:"events",permission:"can_manage_events"},
 team:{view:"екип",label:"Екип",admin:"team",permission:"can_manage_team"},
 gallery:{view:"галерия",label:"Галерия",admin:"gallery",permission:"can_manage_gallery"}
};
const MOS_CREATE_LABELS={news:"Създай новина",events:"Създай събитие",initiatives:"Създай инициатива",gallery:"Създай албум",team:"Добави в екипа"};
const MOS_CREATE_TITLES={news:"Нова новина",events:"Ново събитие",initiatives:"Нова инициатива",gallery:"Нов албум",team:"Добавяне в екипа"};
function makeSectionCreateLink(page){
 if(!Object.hasOwn(MOS_CREATE_LABELS,page)||!canEditPublicPage(page))return null;
 const link=document.createElement("a");
 link.className="mos-public-edit-btn mos-public-create-btn";
 link.href="/?portal=editor&section="+encodeURIComponent(page)+"&mode=create";
 link.target="_blank";link.rel="noopener noreferrer";
 link.textContent="＋ "+MOS_CREATE_LABELS[page];link.setAttribute("aria-label",MOS_CREATE_LABELS[page]);
 return link;
}
let sectionEditorGrants={};
let restrictedTeamPeople=[];
const PUBLIC_SECTION_PERMISSIONS=new Set(["can_manage_news","can_manage_events","can_manage_initiatives","can_manage_gallery","can_manage_team"]);
function restrictedEditorPage(){
 const key=new URLSearchParams(location.search).get("section");
 return key&&Object.hasOwn(MOS_PAGE_EDITORS,key)&&MOS_PAGE_EDITORS[key].permission?key:null;
}
function restrictedEditorAllowed(){const page=restrictedEditorPage();return portal==="editor"&&!!page&&canEditPublicPage(page);}
function renderRestrictedEditor(){
 const page=restrictedEditorPage(),c=page&&MOS_PAGE_EDITORS[page];
 if(!c||!restrictedEditorAllowed()){showPortalGate("Нямаш разрешение за редактиране на този раздел.");return;}
 const shell=document.getElementById("page-админ-панел");
 if(!shell)return;
 $("admin-panel-nav-link").hidden=true;
 $("staff-mail-nav-link").hidden=true;
 const heading=shell.querySelector(".admin-heading");
 heading.querySelector(".eyebrow").textContent="РЕДАКТИРАНЕ НА САЙТА";
 const creating=new URLSearchParams(location.search).get("mode")==="create"&&Object.hasOwn(MOS_CREATE_TITLES,page);
 heading.querySelector("h1").textContent=creating?MOS_CREATE_TITLES[page]:c.label;
 heading.querySelector("p:last-child").textContent=creating?(page==="team"?"Избери вече одобрен член и добави публичните му данни в екипа.":"Попълни формата, добави файлове при нужда и запази."):"Достъпът е ограничен до този раздел, без административен панел.";
 const sidebar=shell.querySelector(".admin-sidebar");if(sidebar)sidebar.hidden=true;
 const layout=shell.querySelector(".admin-layout");if(layout)layout.style.gridTemplateColumns="minmax(0,1fr)";
 for(const b of shell.querySelectorAll("[data-admin-tab]")){b.hidden=true;b.disabled=true;}
 for(const section of shell.querySelectorAll("[data-admin-section]")){
  const allowed=section.dataset.adminSection===c.admin;
  section.hidden=!allowed;section.inert=!allowed;
 }
 switchScreen("админ-панел");
}
async function loadRestrictedEditor(){
 if(!restrictedEditorAllowed())return;
 switch(restrictedEditorPage()){
  case "news":return loadAdminNews();
  case "events":return loadAdminEvents();
  case "initiatives":return loadInitiatives(true);
  case "gallery":return loadGallery(true);
  case "team":return loadTeamAdmin();
 }
}
document.addEventListener("click",event=>{
 if(portal==="editor"&&event.target.closest("[data-admin-tab]")){event.preventDefault();event.stopImmediatePropagation();}
},true);
async function loadRestrictedTeam(){
 if(!restrictedEditorAllowed()||restrictedEditorPage()!=="team")return;
 const actor=window.MOS_STATE.user?.id,team=$("team-user-select"),list=$("admin-team-list");
 const {data,error}=await supabaseClient.rpc("mos_section_team_people");
 if(window.MOS_STATE.user?.id!==actor||!restrictedEditorAllowed())return;
 if(error){if(list)list.textContent="Екипът не се зареди.";return;}
 restrictedTeamPeople=Array.isArray(data)?data:[];
 if(team){const old=team.value;team.replaceChildren(new Option("Избери член",""));
 for(const p of restrictedTeamPeople)team.add(new Option((p.full_name||"Без име")+" – "+roleLabel(p),p.id));
 if(restrictedTeamPeople.some(p=>p.id===old))team.value=old;
 }
 if(list){list.replaceChildren();for(const p of restrictedTeamPeople){const row=document.createElement("p");row.textContent=(p.full_name||"Без име")+" · "+(p.position||"Член")+" – "+(p.is_visible_on_website?"Показва се":"Скрит");list.append(row);}}
}

const MOS_SECTION_HEADINGS=[["eyebrow","Надзаглавие",".section-heading .eyebrow"],["heading","Заглавие",".section-heading h2"]];
function editorFields(page){return MOS_PAGE_EDITORS[page]?.fields||MOS_SECTION_HEADINGS;}
function canEditPublicPage(page){
 const c=MOS_PAGE_EDITORS[page],p=window.MOS_STATE.profile,u=window.MOS_STATE.user;
 if(!c||!u?.id||p?.id!==u.id||p.status!=="approved")return false;
 if(isFullAdmin())return true;
 return !!c.permission&&sectionEditorGrants[page]===true;
}
function getEditorElement(page,field){return document.getElementById("page-"+MOS_PAGE_EDITORS[page].view)?.querySelector(field[2]);}
function readEditorField(page,field){
 const el=getEditorElement(page,field);if(!el)return "";
 return String(field[3]==="firstText"?[...el.childNodes].find(n=>n.nodeType===3)?.nodeValue||"":el.textContent||"").trim();
}
function applyPublicPageCopy(page,copy){
 if(!MOS_PAGE_EDITORS[page]||!copy||typeof copy!=="object")return;
 for(const field of editorFields(page)){
  const el=getEditorElement(page,field),value=copy[field[0]];
  if(!el||typeof value!=="string")continue;
  if(field[3]==="firstText"){
   const node=[...el.childNodes].find(n=>n.nodeType===3);
   if(node)node.nodeValue=value+" ";else el.prepend(document.createTextNode(value+" "));
  }else el.textContent=value;
 }
}
let publicCopyRequest=null;
function loadPublicPageCopy(){
 if(!publicCopyRequest)publicCopyRequest=supabaseClient.rpc("mos_read_page_copy").then(({data,error})=>{
  if(error)throw error;
  for(const page of Object.keys(MOS_PAGE_EDITORS))if(data?.[page])applyPublicPageCopy(page,data[page]);
  return true;
 }).catch(()=>false);
 return publicCopyRequest;
}
function clearPublicEditButtons(){document.querySelectorAll(".mos-public-edit-bar").forEach(el=>el.remove());}
function ensurePublicEditStyles(){
 if(document.getElementById("mos-public-editor-style"))return;
 const style=document.createElement("style");style.id="mos-public-editor-style";
 style.textContent=".mos-public-edit-bar{display:flex;align-items:center;justify-content:flex-end;flex-wrap:wrap;gap:12px;padding:12px clamp(16px,5vw,72px) 0;margin:0 auto;width:100%;max-width:1450px;box-sizing:border-box}.mos-public-edit-btn{display:inline-flex;align-items:center;gap:7px;min-height:38px;border:1px solid #c8dce9;border-radius:10px;background:#f0f7ff;color:#185789;font:600 13px/1.3 system-ui,sans-serif;padding:9px 14px;cursor:pointer}.mos-public-edit-btn:hover{background:#dcecff}.mos-public-create-btn{background:#185789;color:#fff;border-color:#185789;text-decoration:none}.mos-public-create-btn:hover{background:#10436f;color:#fff}.mos-public-edit-btn:focus-visible,#mos-public-editor button:focus-visible,#mos-public-editor a:focus-visible,#mos-public-editor input:focus-visible,#mos-public-editor textarea:focus-visible{outline:2px solid #2878c7;outline-offset:2px}.mos-public-edit-note{font:13px system-ui,sans-serif;color:#167147}#mos-public-editor{box-sizing:border-box;width:min(680px,95vw);max-height:88vh;overflow:auto;border:1px solid #dce5ed;border-radius:18px;padding:24px;color:#102747;background:#fff;box-shadow:0 20px 70px #10274755;font:14px/1.5 system-ui,sans-serif}#mos-public-editor::backdrop{background:#10274777}#mos-public-editor h2{margin:0 0 8px;font-size:23px}#mos-public-editor p{margin:8px 0;color:#52687a}#mos-public-editor .mos-editor-toolbar{display:flex;gap:10px;justify-content:space-between;align-items:center;flex-wrap:wrap;margin:12px 0 16px}#mos-public-editor .mos-editor-form{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:13px;margin:12px 0}#mos-public-editor .mos-editor-field{display:flex;flex-direction:column;gap:5px;font-weight:600;min-width:0}#mos-public-editor .mos-editor-field.long{grid-column:1/-1}#mos-public-editor input,#mos-public-editor textarea{box-sizing:border-box;width:100%;padding:10px;border:1px solid #d5e0e9;border-radius:9px;font:inherit;color:#102747;background:#fff}#mos-public-editor textarea{resize:vertical;min-height:90px}#mos-public-editor .mos-editor-actions{display:flex;justify-content:flex-end;gap:9px;grid-column:1/-1;flex-wrap:wrap;margin-top:8px}#mos-public-editor button,#mos-public-editor a.mos-editor-link{border:1px solid #c8dce9;border-radius:9px;padding:10px 14px;background:#eef5fc;color:#185789;font:600 14px/1.4 system-ui,sans-serif;cursor:pointer;text-decoration:none}#mos-public-editor button[type=submit]{background:#145ba3;color:#fff;border-color:#145ba3}#mos-public-editor button:disabled{opacity:.55;cursor:default}#mos-public-editor .mos-editor-status{grid-column:1/-1;font-size:13px;overflow-wrap:anywhere}@media(max-width:600px){#mos-public-editor{padding:16px}#mos-public-editor .mos-editor-form{grid-template-columns:1fr}.mos-public-edit-bar{padding:9px 14px 0}}";
 document.head.append(style);
}
function syncPublicEditButtons(){
 clearPublicEditButtons();
 if(portal!=="site")return;
 ensurePublicEditStyles();
 for(const [page,c] of Object.entries(MOS_PAGE_EDITORS)){
  if(!canEditPublicPage(page))continue;
  const root=document.getElementById("page-"+c.view);if(!root)continue;
  const bar=document.createElement("div");bar.className="mos-public-edit-bar";
  const note=document.createElement("span");note.className="mos-public-edit-note";note.setAttribute("role","status");
  const button=document.createElement("button");button.type="button";button.className="mos-public-edit-btn";button.textContent="✎ Редактирай";
  button.setAttribute("aria-label","Редактирай: "+c.label);
  button.onclick=()=>void openPublicPageEditor(page,note);
  bar.append(note,button);
  const createLink=makeSectionCreateLink(page);if(createLink)bar.append(createLink);
  root.prepend(bar);
 }
}
async function openPublicPageEditor(page,note){
 if(!canEditPublicPage(page)||portal!=="site")return;
 const c=MOS_PAGE_EDITORS[page],actor=window.MOS_STATE.user.id;
 document.getElementById("mos-public-editor")?.remove();
 const dialog=document.createElement("dialog");dialog.id="mos-public-editor";dialog.setAttribute("aria-labelledby","mos-editor-heading");
 const title=document.createElement("h2");title.id="mos-editor-heading";title.textContent="Редактирай: "+c.label;
 const help=document.createElement("p");help.textContent="Промените се публикуват на сайта след запазване.";
 const toolbar=document.createElement("div");toolbar.className="mos-editor-toolbar";
 const adminLink=document.createElement("a");adminLink.className="mos-editor-link";adminLink.href=c.permission?"/?portal=editor&section="+encodeURIComponent(page):"/?portal=admin&edit_section="+encodeURIComponent(c.admin);adminLink.target="_blank";adminLink.rel="noopener noreferrer";adminLink.textContent=c.permission?"Управлявай съдържанието ↗":(page==="contacts"?"Имейл и социални мрежи ↗":"Настройки и лого ↗");
 const close=document.createElement("button");close.type="button";close.textContent="Затвори";close.onclick=()=>dialog.close();
 toolbar.append(adminLink);
 const createLink=makeSectionCreateLink(page);if(createLink)toolbar.append(createLink);
 toolbar.append(close);
 const form=document.createElement("form");form.className="mos-editor-form";
 const status=document.createElement("p");status.className="mos-editor-status";status.setAttribute("role","status");status.textContent="Зареждане…";
 form.append(status);dialog.append(title,help,toolbar,form);document.body.append(dialog);
 dialog.addEventListener("close",()=>dialog.remove(),{once:true});dialog.showModal();
 let ready=await loadPublicPageCopy();
 if(!ready){publicCopyRequest=null;ready=await loadPublicPageCopy();}
 if(!dialog.isConnected)return;
 if(!ready||window.MOS_STATE.user?.id!==actor||!canEditPublicPage(page)){status.textContent="Редакторът не се зареди или нямаш достъп. Опитай отново.";return;}
 const inputs={};
 for(const field of editorFields(page)){
  const label=document.createElement("label");label.className="mos-editor-field"+(field[3]==="long"?" long":"");
  label.append(document.createTextNode(field[1]));
  const input=document.createElement(field[3]==="long"?"textarea":"input");
  if(input.tagName==="INPUT")input.type="text";
  input.required=true;input.maxLength=field[3]==="long"?1500:180;input.value=readEditorField(page,field);
  label.append(input);form.insertBefore(label,status);inputs[field[0]]=input;
 }
 status.textContent="";
 const actions=document.createElement("div");actions.className="mos-editor-actions";
 const cancel=document.createElement("button");cancel.type="button";cancel.textContent="Отказ";cancel.onclick=()=>dialog.close();
 const save=document.createElement("button");save.type="submit";save.textContent="Запази промените";
 actions.append(cancel,save);form.append(actions);
 form.addEventListener("submit",async e=>{
  e.preventDefault();
  if(save.disabled||window.MOS_STATE.user?.id!==actor||!canEditPublicPage(page)){status.textContent="Нямаш права за редактиране.";return;}
  const values=Object.fromEntries(Object.entries(inputs).map(([k,input])=>[k,input.value.trim()]));
  if(Object.values(values).some(v=>!v)){status.textContent="Попълни всички полета.";return;}
  save.disabled=true;cancel.disabled=true;close.disabled=true;status.textContent="Запазване…";
  try{
   const {data,error}=await supabaseClient.rpc("mos_save_page_copy",{p_page:page,p_content:values});
   if(!dialog.isConnected||window.MOS_STATE.user?.id!==actor)return;
   if(error)throw error;
   if(!data||typeof data!=="object")throw Error("Няма потвърждение от сървъра.");
   applyPublicPageCopy(page,data);
   if(note?.isConnected){note.textContent="Запазено ✓";setTimeout(()=>{if(note.isConnected)note.textContent="";},5000);}
   dialog.close();
  }catch(error){if(dialog.isConnected)status.textContent=error.message||"Неуспешно запазване. Опитай отново.";}
  finally{save.disabled=false;cancel.disabled=false;close.disabled=false;}
 });
}
let requestedEditorOpened=false;
function openRequestedAdminEditor(){
 if(portal!=="admin"||requestedEditorOpened)return;
 requestedEditorOpened=true;
 const requested=new URLSearchParams(location.search).get("edit_section");
 if(!requested)return;
 const page=Object.keys(MOS_PAGE_EDITORS).find(k=>MOS_PAGE_EDITORS[k].admin===requested&&canEditPublicPage(k));
 if(!page)return;
 const button=[...document.querySelectorAll("[data-admin-tab]")].find(b=>b.dataset.adminTab===requested&&!b.hidden&&!b.disabled);
 if(button)button.click();
}

function resetAccess() {
  mosRoleCatalog.clear();mosRoleAssignments.clear();mosRoleReady=false;
  mosHideStorage();
  sectionEditorGrants={};restrictedTeamPeople=[];
  clearPublicEditButtons();
  stopSitePresence();
  removeVisitorStatistics();
  document.getElementById('mos-mailbox-manager')?.remove();
  document.getElementById('mos-admin-delegation')?.remove();
  ++docsRevision;
  $("docs-list")?.replaceChildren();
  $("docs-form")?.reset();
  $("admin-audit-list")?.replaceChildren();
  $("admin-notifications-list")?.replaceChildren();
  document.querySelectorAll("dialog[open]").forEach(d=>d.close());
  $("admin-initiative-list")?.replaceChildren();
  $("initiative-form")?.reset();
  clearCredits();
  window.MOS_ACCESS = {
    adminPanel: false,
    staffMail: false,
    permissions: { ...defaultPermissions },
    mailboxes: []
  };

  window.MOS_STATE = {
    user: null,
    profile: null,
    loading: false,
    members: []
  };
}

function showLoggedOutMenu() {
  if ($("login-nav-link")) $("login-nav-link").hidden = false;
  if ($("user-menu")) $("user-menu").hidden = true;
  if ($("admin-panel-nav-link")) $("admin-panel-nav-link").hidden = true;
  if ($("staff-mail-nav-link")) $("staff-mail-nav-link").hidden = true;
  if($("mos-integrated-mail-link")){$("mos-integrated-mail-link").hidden=true;$("mos-integrated-mail-link").style.display="none";}
  if($("mos-profile-staff-address")){$("mos-profile-staff-address").hidden=true;$("mos-profile-staff-address").textContent="";}
  resetAccess();
  syncMemberAccess();
  syncSettingsAccess();
}


// Единен аватар за профила, пощата и администраторския преглед.
let mosOwnAvatar={id:null,src:null,external:false}, mosAvatarRefreshBusy=false,mosAvatarDialogPending=false;
let mosStorageInfo=null,mosStorageActor=null,mosStorageEpoch=0,mosStoragePending=null;
const mosStorageMeters=new Set();
function mosSafeAvatar(src){
 if(typeof src!=="string")return null;
 if(src.length<=70000&&/^data:image\/jpeg;base64,\/9j\/[A-Za-z0-9+/]+={0,2}$/.test(src))return src;
 try{const u=new URL(src);if(src.length<=2048&&u.protocol==="https:"&&/^lh[3-6]\.googleusercontent\.com$/.test(u.hostname)&&!u.username&&!u.password&&!u.port)return u.href}catch{}
 return null;
}
function mosAvatarPaint(node,src,initials="МОС"){
 if(!node)return;
 node.replaceChildren(document.createTextNode(initials||"МОС"));
 const safe=mosSafeAvatar(src);if(!safe)return;
 const img=document.createElement("img");img.alt="";img.referrerPolicy="no-referrer";img.decoding="async";img.style.cssText="display:block;width:100%;height:100%;object-fit:cover;border-radius:50%;";
 img.onerror=()=>{if(img.parentNode===node)node.replaceChildren(document.createTextNode(initials||"МОС"));};
 node.style.overflow="hidden";node.replaceChildren(img);img.src=safe;
}
function mosInitials(name){return String(name||"МОС").trim().split(/\s+/).slice(0,2).map(s=>Array.from(s)[0]||"").join("").toLocaleUpperCase("bg-BG")||"МОС";}
async function refreshMosOwnAvatar(){
 const actor=window.MOS_STATE?.user?.id;if(!actor||window.MOS_STATE?.profile?.status!=="approved"){mosOwnAvatar={id:null,src:null,external:false};return;}
 if(mosAvatarRefreshBusy)return;mosAvatarRefreshBusy=true;
 try{
  const {data,error}=await supabaseClient.rpc("mos_avatar_get",{p_target:actor});
  if(error||!data||window.MOS_STATE?.user?.id!==actor)return;
  mosOwnAvatar={id:actor,src:data.src,external:data.external===true};
  const name=window.MOS_STATE.profile?.full_name||window.MOS_STATE.user?.user_metadata?.name;
  mosAvatarPaint($("mos-profile-avatar"),data.src,mosInitials(name));
  const mailRoot=document.querySelector('[data-mos-own-mail-avatar]');
  if(mailRoot)mosAvatarPaint(mailRoot,data.src,mosInitials(name));
 }catch{}finally{mosAvatarRefreshBusy=false;}
}
async function mosAvatarFile(file){
 if(!file||!/^image\/(jpeg|png|webp|gif|avif)$/.test(file.type)||file.size>10*1024*1024)throw Error("Избери снимка JPG, PNG, WEBP, GIF или AVIF до 10 MB.");
 const objectUrl=URL.createObjectURL(file);
 try{
  const img=new Image();img.src=objectUrl;await img.decode();
  if(!img.naturalWidth||!img.naturalHeight)throw Error("Невалидна снимка.");
  const canvas=document.createElement("canvas");canvas.width=canvas.height=192;
  const ctx=canvas.getContext("2d");ctx.fillStyle="#ffffff";ctx.fillRect(0,0,192,192);
  const size=Math.min(img.naturalWidth,img.naturalHeight);
  ctx.drawImage(img,(img.naturalWidth-size)/2,(img.naturalHeight-size)/2,size,size,0,0,192,192);
  for(const q of [.9,.78,.62,.48,.32]){const data=canvas.toDataURL("image/jpeg",q);if(data.length<=70000&&mosSafeAvatar(data))return data;}
  throw Error("Снимката не можа да се намали.");
 }finally{URL.revokeObjectURL(objectUrl);}
}
function mosChooseAvatarFile(cb){
 const input=document.createElement("input");input.type="file";input.accept="image/jpeg,image/png,image/webp,image/gif,image/avif";input.style.display="none";document.body.append(input);
 input.onchange=async()=>{try{if(input.files?.[0])await cb(await mosAvatarFile(input.files[0]));}catch(e){alert(e.message||"Снимката не можа да бъде записана.");}finally{input.remove();}};
 input.addEventListener("cancel",()=>input.remove(),{once:true});input.click();
}
function mosCanManageAvatar(){const p=window.MOS_STATE?.profile;return p?.status==="approved"&&roleKey(p)==="super_admin";}
async function mosAvatarDialog(target,name){
 const actor=window.MOS_STATE?.user?.id;const self=actor===target;if(!actor||(!self&&!mosCanManageAvatar())||mosAvatarDialogPending||document.querySelector(".mos-avatar-dialog[open]"))return;
 mosAvatarDialogPending=true;let data,error;try{const result=await supabaseClient.rpc("mos_avatar_get",{p_target:target});data=result.data;error=result.error;}catch(e){error=e;}finally{mosAvatarDialogPending=false;}
 if(document.querySelector(".mos-avatar-dialog[open]"))return;
 const canEdit=mosCanManageAvatar()&&data?.can_edit===true;
 if(error||!data||(!self&&!canEdit)||window.MOS_STATE?.user?.id!==actor){alert("Нямаш разрешение за достъп до тази снимка.");return;}
 const d=document.createElement("dialog");d.className="mos-avatar-dialog";d.style.cssText="margin:auto;width:min(440px,93vw);max-height:85vh;overflow:auto;padding:20px;border:1px solid #dfe7ed;border-radius:16px;background:white;color:#102747;box-sizing:border-box";document.body.append(d);
 const heading=mediaNode("h3",self?"Моята профилна снимка":"Профилна снимка · "+(name||"Потребител"));
 const portrait=mediaNode("span",mosInitials(name));portrait.style.cssText="display:grid;place-items:center;width:84px;height:84px;border-radius:50%;background:#102747;color:white;font-size:26px;font-weight:700;margin:12px auto;overflow:hidden";
 mosAvatarPaint(portrait,data.src,mosInitials(name));
 const status=mediaNode("p",canEdit?"Снимката се показва само на одобрени членове на МОС.":"Само Супер администраторът може да определя профилната снимка.");status.setAttribute("role","status");
 const group=mediaNode("div");group.style.cssText="display:flex;flex-wrap:wrap;gap:8px;margin:12px 0";
 let busy=false;
 async function save(mode,photo=null){
  if(busy||!canEdit||!mosCanManageAvatar()||window.MOS_STATE?.user?.id!==actor)return;busy=true;status.textContent="Записване…";
  try{
   const r=await supabaseClient.rpc("mos_avatar_save",{p_target:target,p_mode:mode,p_photo:photo});if(r.error||!r.data)throw Error(r.error?.message||"Снимката не е записана.");
   const fresh=await supabaseClient.rpc("mos_avatar_get",{p_target:target});if(fresh.error||!fresh.data)throw Error("Обнови профила.");
   mosAvatarPaint(portrait,fresh.data.src,mosInitials(name));if(self&&d.open){external.checked=false;external.disabled=!fresh.data.src;}
   if(self)void refreshMosOwnAvatar();
   status.textContent="Снимката е записана. Разрешението за външен подпис е изключено, докато собственикът не го включи отново.";
  }catch(e){status.textContent=e.message;}finally{busy=false;}
 }
 if(canEdit)group.append(mediaButton("Качи снимка",()=>mosChooseAvatarFile(photo=>save("custom",photo))),mediaButton("Използвай Google",()=>save("google")),mediaButton("Само инициали",()=>save("initials")));
 const external=document.createElement("input");external.type="checkbox";external.checked=data.external===true;external.disabled=!data.src;
 if(self){
  const label=mediaNode("label");label.style.cssText="display:flex;gap:8px;align-items:flex-start;padding:12px;background:#edf6ff;border-radius:8px";label.append(external,mediaNode("span","Разрешавам моята снимка да се вгражда в подписа при изпращане към външни имейли."));
  external.onchange=async()=>{const wanted=external.checked;external.disabled=true;const r=await supabaseClient.rpc("mos_avatar_opt_in",{p_allowed:wanted});if(r.error||!r.data){external.checked=!wanted;status.textContent=r.error?.message||"Разрешението не е записано.";}else{status.textContent=wanted?"Разрешението е включено.":"Разрешението е изключено.";void refreshMosOwnAvatar();}external.disabled=false;};
  d.append(heading,portrait,group,label,mediaNode("small","Външните получатели могат да запазят снимката от подписа. Дали ще се покаже зависи от тяхната поща."),status);
 }else d.append(heading,portrait,group,status);
 d.append(mediaButton("Затвори",()=>d.close()));d.onclose=()=>{d.remove();if(self)void refreshMosOwnAvatar();else if($("admin-profile-view")?.open&&$("admin-profile-select")?.value===target)void loadAdminProfileDetails(target);};d.showModal();
}
function mosBytes(n){n=Number(n)||0;return n>=1000000000?(n/1000000000).toLocaleString("bg-BG",{maximumFractionDigits:2})+" GB":n>=1000000?(n/1000000).toLocaleString("bg-BG",{maximumFractionDigits:2})+" MB":n>0?(n/1000).toLocaleString("bg-BG",{maximumFractionDigits:1})+" KB":"0 B";}
function mosDrawStorage(target){
 if(!target)return;mosStorageMeters.add(target);target.replaceChildren();
 const info=mosStorageActor===window.MOS_STATE?.user?.id&&window.MOS_STATE?.profile?.status==="approved"?mosStorageInfo:null;
 if(!info){target.hidden=true;target.style.display="none";return;}
 target.hidden=false;target.style.display=target.id==="mos-storage-meter"?"flex":"grid";
 const caption=mediaNode("span","Файлове: "+mosBytes(info.used_bytes)+" / "+mosBytes(info.limit_bytes)+" · свободни "+mosBytes(Math.max(0,info.limit_bytes-info.used_bytes)));
 caption.style.cssText="font-weight:600;overflow-wrap:anywhere";
 const progress=mediaNode("progress");progress.max=info.limit_bytes;progress.value=info.used_bytes;progress.setAttribute("aria-label","Използвана памет за снимки и видеоклипове");progress.style.cssText="width:clamp(75px,18vw,180px);height:9px;accent-color:#07866b;max-width:100%";
 const limit=mediaNode("small",mosBytes(info.free_tier_bytes)+" безплатна квота; "+mosBytes(info.limit_bytes)+" лимит на сайта");limit.style.cssText="color:inherit;opacity:.8";
 target.append(caption,progress,limit);
}
function mosRedrawStorage(){
 for(const target of mosStorageMeters){if(!target.isConnected)mosStorageMeters.delete(target);else mosDrawStorage(target);}
}
function mosHideStorage(){mosStorageEpoch++;mosStorageInfo=null;mosStorageActor=null;mosRedrawStorage();}
async function mosRefreshStorage(){
 const actor=window.MOS_STATE?.user?.id;
 if(!actor||window.MOS_STATE?.profile?.status!=="approved"){mosHideStorage();return;}
 if(mosStoragePending?.actor===actor&&mosStoragePending.epoch===mosStorageEpoch)return mosStoragePending.promise;
 if(mosStorageActor!==actor)mosHideStorage();
 const epoch=mosStorageEpoch,request={actor,epoch,promise:null};mosStoragePending=request;
 request.promise=(async()=>{
  let info=null;
  try{const {data,error}=await supabaseClient.rpc("mos_site_storage_usage"); if(!error&&data&&Number(data.limit_bytes)>0)info=data;}catch{}
  if(epoch!==mosStorageEpoch||window.MOS_STATE?.user?.id!==actor||window.MOS_STATE?.profile?.status!=="approved")return;
  mosStorageActor=actor;mosStorageInfo=info;mosRedrawStorage();
 })().finally(()=>{if(mosStoragePending===request)mosStoragePending=null;});
 return request.promise;
}
function mosSetupStorage(){
 if($("mos-storage-meter"))return;const header=document.querySelector("header.header");if(!header)return;
 const meter=mediaNode("div");meter.id="mos-storage-meter";meter.hidden=true;meter.setAttribute("aria-label","Обща памет на сайта");meter.style.cssText="display:none;align-items:center;justify-content:center;flex-wrap:wrap;gap:6px 12px;padding:8px 14px;background:#edf6f5;color:#103d40;border-bottom:1px solid #d4e5e3;font:12px/1.35 system-ui,sans-serif;text-align:center";
 header.after(meter);mosDrawStorage(meter);void mosRefreshStorage();
}
document.addEventListener("DOMContentLoaded",mosSetupStorage);
if(document.readyState!=="loading")setTimeout(mosSetupStorage,0);
setInterval(()=>{if(document.visibilityState==="visible"){void mosRefreshStorage();void refreshMosOwnAvatar();}},45000);
window.addEventListener("focus",()=>{void mosRefreshStorage();void refreshMosOwnAvatar();});

function mosRenderProfileCard(user,profile){
 const menu=$("user-menu"),name=$("logged-user-name"),logout=$("logout-button");
 if(!menu||!name||!logout)return;
 const display=String(profile.full_name||user.user_metadata?.full_name||user.user_metadata?.name||user.email||"Потребител").trim()||"Потребител";
 const role=roleKey(profile)==="super_admin"?"Главен админ":roleLabel(profile);
 let card=$("mos-profile-card");
 if(!card){
  const style=document.createElement("style");style.id="mos-profile-card-style";style.textContent="\n#user-menu:not([hidden]){display:flex;align-items:center;justify-content:flex-end;gap:8px;flex-wrap:wrap;max-width:100%;min-width:0}\n#mos-profile-card{display:grid;grid-template-columns:38px minmax(0,1fr) auto;align-items:center;gap:10px;padding:8px 10px;background:#f3f6f9;border:1px solid #e4e9ef;border-radius:16px;max-width:100%;min-width:0;color:#15324c;box-sizing:border-box}\n#mos-profile-avatar{height:38px;width:38px;display:grid;place-items:center;background:linear-gradient(145deg,#124263,#0b2f4d);color:white;border-radius:50%;font:700 13px/1 system-ui,sans-serif;letter-spacing:.3px}\n#mos-profile-text{min-width:0;display:flex;flex-direction:column;gap:3px;text-align:left;line-height:1.2}\n#mos-profile-card #logged-user-name{display:block;color:#17324b;font:700 13px/1.3 system-ui,sans-serif;max-width:235px;overflow-wrap:anywhere;white-space:normal;margin:0;padding:0}\n#mos-profile-role{display:block;color:#687b8f;font:500 11px/1.3 system-ui,sans-serif;max-width:235px;overflow-wrap:anywhere}\n#mos-profile-links{display:flex;align-items:center;gap:5px;flex-wrap:wrap;margin-top:3px}\n#mos-profile-links:has(>a:not([hidden]),>button:not([hidden])){margin-top:5px}\n#mos-profile-links:not(:has(>a:not([hidden]),>button:not([hidden]))){display:none}\n#mos-profile-links .login-button{display:inline-flex;align-items:center;justify-content:center;border:1px solid #d5e0e9;background:#fff;color:#185789;box-shadow:none;padding:6px 9px;border-radius:8px;min-height:30px;font:700 11px/1.25 system-ui,sans-serif;white-space:nowrap;margin:0;text-decoration:none}\n#mos-profile-links .login-button:hover{background:#e5eff8;transform:none}\n#mos-profile-card #logout-button{color:#17324b;background:#e6ebf0;border:1px solid #dfe5ec;box-shadow:none;padding:8px 10px;font:700 12px/1.25 system-ui,sans-serif;border-radius:10px;min-height:36px;margin:0;white-space:nowrap;transform:none}\n#mos-profile-card #logout-button:hover{background:#dae4ee}\n#mos-profile-card :is(a,button):focus-visible{outline:2px solid #2878c7;outline-offset:2px}\n@media(max-width:900px){#user-menu:not([hidden]){width:100%;justify-content:space-between;gap:8px}#mos-profile-card{width:100%;grid-template-columns:38px minmax(0,1fr) auto;gap:9px;padding:10px;border-radius:14px;order:-1}#mos-profile-card #logged-user-name,#mos-profile-role{width:auto;max-width:none}#mos-profile-links .login-button,#mos-profile-card #logout-button{min-height:42px;font-size:12px}#mos-profile-card #logout-button{align-self:start}}\n@media(max-width:360px){#mos-profile-card{grid-template-columns:32px minmax(0,1fr) auto;gap:6px;padding:8px}#mos-profile-avatar{width:32px;height:32px}#mos-profile-links .login-button{padding:6px 7px}}\n";
  if(!$("mos-profile-card-style"))document.head.append(style);
  card=document.createElement("div");card.id="mos-profile-card";
  const avatar=document.createElement("span");avatar.id="mos-profile-avatar";avatar.setAttribute("aria-hidden","true");
  const textBox=document.createElement("div");textBox.id="mos-profile-text";
  const roleNode=document.createElement("small");roleNode.id="mos-profile-role";
  const staffLine=document.createElement("small");staffLine.id="mos-profile-staff-address";staffLine.hidden=true;staffLine.style.cssText="font-size:11px;color:#0f4c81;overflow-wrap:anywhere;max-width:235px";
  const shortcuts=document.createElement("div");shortcuts.id="mos-profile-links";
  const integratedMail=document.createElement("a");integratedMail.id="mos-integrated-mail-link";integratedMail.href="/mail/";integratedMail.className="login-button";integratedMail.textContent="Служебна поща";integratedMail.hidden=true;integratedMail.style.display="none";shortcuts.append(integratedMail);
  for(const id of ["admin-panel-nav-link","staff-mail-nav-link"]){const link=$(id);if(link)shortcuts.append(link);}
  const photoButton=document.createElement("button");photoButton.type="button";photoButton.className="login-button";photoButton.id="mos-my-photo";photoButton.textContent="Профилна снимка";photoButton.onclick=()=>{const current=window.MOS_STATE?.user;if(current)void mosAvatarDialog(current.id,window.MOS_STATE.profile?.full_name||current.user_metadata?.name);};shortcuts.append(photoButton);
  textBox.append(name,roleNode,staffLine,shortcuts);card.append(avatar,textBox,logout);menu.append(card);
 }
 const initials=display.split(/\s+/).slice(0,2).map(s=>Array.from(s)[0]||"").join("").toLocaleUpperCase("bg-BG");
 mosAvatarPaint($("mos-profile-avatar"),mosOwnAvatar.id===user.id?mosOwnAvatar.src:null,initials||"МОС");
 const photoButton=$("mos-my-photo");if(photoButton)photoButton.textContent=profile.status==="approved"&&roleKey(profile)==="super_admin"?"Профилна снимка":"Видимост на снимката";
 name.textContent=display+" (Ти)";name.title=display+" (Ти)";
 $("mos-profile-role").textContent=role;$("mos-profile-role").title=role;
 const presence=$("mos-site-presence");if(presence&&presence.parentNode===menu)menu.insertBefore(presence,card);
}

function showLoggedInMenu(user, profile, permissions, mailboxes) {
  if ($("login-nav-link")) $("login-nav-link").hidden = true;
  if ($("user-menu")) $("user-menu").hidden = false;

  mosRenderProfileCard(user,profile);

  window.MOS_ACCESS = {
    adminPanel: permissions.admin_panel_access === true,
    staffMail: permissions.staff_mail_access === true,
    permissions,
    mailboxes
  };

  window.MOS_STATE.user = user;
  window.MOS_STATE.profile = profile;
  window.MOS_STATE.loading = false;
  void mosRefreshStaffAddressLabel(user.id);
  void refreshMosOwnAvatar();
  void mosRefreshStorage();

  if ($("admin-panel-nav-link")) {
    $("admin-panel-nav-link").hidden =
      !permissions.admin_panel_access;
  }

  if ($("staff-mail-nav-link")) {
    $("staff-mail-nav-link").hidden = true;
  }

  updateAdminNavigation();
  syncMemberAccess();
  syncSettingsAccess();
  syncPublicEditButtons();
  startSitePresence();
}

async function getMembershipProfile(user) {
  const { data, error } = await supabaseClient
    .from("profiles")
    .select("id, full_name, role, admin_unit, status")
    .eq("id", user.id)
    .maybeSingle();

  if (error) throw new Error("Грешка при проверка на профила.");
  if (!data) throw new Error("Не е намерен профилът ти.");

  if (data.status !== "approved" && data.status !== "pending" && data.status !== "rejected") {
    throw new Error("Профилът няма активен достъп.");
  }

  return data;
}

async function getUserPermissions(profile) {
  if (profile.role === "super_admin" || isAdminMos(profile)) {
    return Object.fromEntries(PERMISSION_KEYS.map(key => [key, true]));
  }
  if(profile.role!=="admin" || !["mos","youth"].includes(profile.admin_unit)) return {...defaultPermissions};

  const { data, error } = await supabaseClient
    .from("mos_user_permissions")
    .select(PERMISSION_KEYS.join(","))
    .eq("user_id", profile.id)
    .maybeSingle();

  if (error) {
    console.error(error);
    return { ...defaultPermissions };
  }

  return {
    ...defaultPermissions,
    ...(data || {})
  };
}

// Отделни раздели с обща сесия на един адрес.
if(location.origin==="https://www.mossliven.com" && !location.hash.includes("=")){
  location.replace(MOS_CONFIG.siteUrl+"/"+location.search+location.hash);
}
const portalParam = new URLSearchParams(location.search).get("portal");
const portal = ["admin","google","editor"].includes(portalParam) ? portalParam : "site";
const portalHref = name => name === "site" ? "/" : "/?portal=" + name;
const privateTab = portal === "admin" || portal === "editor";
const returnKey = "mos-google-tab";
function takeGoogleReturn() {
  try {
    const started = Number(sessionStorage.getItem(returnKey));
    sessionStorage.removeItem(returnKey);
    return portal === "site" && started > 0 && Date.now() - started < 900000;
  } catch { return false; }
}
let returningFromGoogle = takeGoogleReturn();
const oauthFailure = new URLSearchParams(location.hash.slice(1)).has("error") ||
  new URLSearchParams(location.search).has("error");
function destination(access) {
  return access.adminPanel ? "admin" : "site";
}
function separateLink(link, name) {
  link.removeAttribute("data-page");
  link.href = name==="google"?googleCallback:portalHref(name);
  link.target = "_blank";
  link.rel = "noopener";
}
function switchScreen(key) {
  document.querySelectorAll("[data-view]").forEach(el => el.hidden = el.dataset.view !== key);
}
function showPortalGate(message, login = false) {
  switchScreen("вход");
  $("google-login").hidden = !login;
  $("login-message").textContent = message;
  $("staff-mailbox-list").replaceChildren();
  if (privateTab) $("login-nav-link").hidden = true;
}
function renderPortal() {
  if (!privateTab) return;
  if(portal==="editor"){renderRestrictedEditor();return;}
  const admin = portal === "admin";
  const allowed = admin ? window.MOS_ACCESS.adminPanel : window.MOS_ACCESS.staffMail;
  $("admin-panel-nav-link").hidden = admin || !window.MOS_ACCESS.adminPanel;
  $("staff-mail-nav-link").hidden = true;
  if (!allowed) {
    showPortalGate("Профилът ти няма достъп до тази страница.");
    return;
  }
  switchScreen(admin ? "админ-панел" : "служебна-поща");
  if(admin)openRequestedAdminEditor();
}
function mosStaffAddress(value){
 const s=String(value||'').trim().toLowerCase(),a=s.includes('@')?s:s+'@mossliven.com';
 if(a.length>77||!(/^[a-z0-9][a-z0-9_-]*(?:\.[a-z0-9_-]+)*@mossliven\.com$/).test(a))throw Error('Служебният адрес трябва да е валиден и да завършва на @mossliven.com.');
 return a;
}
// The former internal mailbox UI has been retired. Archived data is not deleted.
async function mosLoadMailboxManager(){}
async function loadAdminDelegationCard(){}
async function renderMail(){}
function mosSetupResponsiveHeader(){
 const header=document.querySelector("header.header"),nav=header?.querySelector(".navigation");
 if(!header||!nav)return;
 header.dataset.mosPortal=portal;
 if(portal==="site"){
  nav.id="mos-main-navigation";
  const toggle=document.createElement("button");toggle.type="button";toggle.id="mos-mobile-nav-toggle";toggle.textContent="☰ Меню";toggle.setAttribute("aria-controls",nav.id);
  const setOpen=open=>{header.dataset.menuOpen=String(open);toggle.setAttribute("aria-expanded",String(open));toggle.textContent=open?"✕ Затвори":"☰ Меню";};
  setOpen(false);header.querySelector(".brand").after(toggle);
  toggle.addEventListener("click",()=>setOpen(header.dataset.menuOpen!=="true"));
  nav.addEventListener("click",event=>{if(event.target.closest("a"))setOpen(false)});
  header.addEventListener("keydown",event=>{if(event.key==="Escape"&&header.dataset.menuOpen==="true"){setOpen(false);toggle.focus()}});
  const compact=window.matchMedia("(max-width:900px)");compact.addEventListener("change",()=>setOpen(false));
 }
 const responsive=document.createElement("style");responsive.id="mos-responsive-layout";responsive.textContent="\nheader.header[data-mos-portal]{gap:12px 18px;padding:12px clamp(14px,3vw,48px)}\n.header[data-mos-portal] .brand{flex:0 0 auto}\n.header[data-mos-portal] .navigation{min-width:0;gap:12px 17px}\n#mos-mobile-nav-toggle{display:none;align-items:center;justify-content:center;gap:8px;min-height:44px;padding:8px 14px;border:1px solid #d5e0e9;background:#f4f7fa;color:#102747;font:700 14px/1.2 system-ui,sans-serif;border-radius:10px;cursor:pointer}\n#mos-mobile-nav-toggle:focus-visible{outline:2px solid #2878c7;outline-offset:3px}\n@media(min-width:1101px){.header[data-mos-portal=\"site\"] .navigation{flex:1 1 auto}.header[data-mos-portal=\"site\"] #user-menu{flex:0 1 auto}.header[data-mos-portal]:not([data-mos-portal=\"site\"]){justify-content:space-between}}\n@media(max-width:1100px){header.header[data-mos-portal]{flex-wrap:wrap;justify-content:space-between}.header[data-mos-portal=\"site\"] .navigation{flex:1 0 100%;order:5;width:100%;padding:8px 0}.header[data-mos-portal] #user-menu{margin-left:auto}}\n@media(max-width:900px){\n header.header[data-mos-portal]{display:flex;position:relative;min-height:0;gap:10px;padding:12px 14px;justify-content:space-between}\n #mos-mobile-nav-toggle{display:inline-flex;margin-left:auto}\n .header[data-mos-portal=\"site\"] .navigation:not([hidden]){display:none;order:5;width:100%;flex:1 0 100%;max-width:100%;overflow:visible;padding:10px 0 0;gap:5px;grid-template-columns:repeat(2,minmax(0,1fr));border-top:1px solid #e5eaf0}\n .header[data-mos-portal=\"site\"][data-menu-open=\"true\"] .navigation:not([hidden]){display:grid}\n .header[data-mos-portal=\"site\"] .navigation a{white-space:normal;display:flex;align-items:center;justify-content:flex-start;min-width:0;min-height:44px;padding:9px 12px;border-radius:8px;background:#f4f7fa;font-size:14px}\n .header[data-mos-portal=\"site\"] .navigation a:hover,.header[data-mos-portal=\"site\"] .navigation a.active{background:#eaf4ff;color:#185789}\n .header[data-mos-portal] #login-nav-link:not([hidden]){min-height:44px;display:inline-flex;align-items:center;justify-content:center}\n .header[data-mos-portal] #user-menu:not([hidden]){order:4;flex:1 0 100%;width:100%;margin-left:0!important}\n .header[data-mos-portal] .mos-site-presence{max-width:100%}\n .header[data-mos-portal] .mos-site-presence>summary{min-height:40px}\n .hero{min-height:0;gap:24px;padding:38px 6%;flex-direction:column;text-align:center}\n .hero-content{min-width:0;width:100%;max-width:650px}\n .hero h1{font-size:clamp(32px,8.5vw,47px);line-height:1.12;letter-spacing:-.7px;overflow-wrap:anywhere;margin-bottom:16px}\n .hero .eyebrow{font-size:11px;letter-spacing:1.5px}\n .hero-description{font-size:15px;line-height:1.65;margin:0 auto 22px}\n .hero-actions{justify-content:center;gap:9px}\n .hero-actions .button{min-height:44px;padding:12px 18px;max-width:100%;white-space:normal;text-align:center}\n .hero-decoration{width:min(250px,100%);height:185px}\n .decoration-circle{width:170px;height:170px}.decoration-card{width:min(210px,95%);min-height:110px;padding:19px 12px}\n .section,.contact-section,.login-section{padding:38px 5%}\n .section-heading{margin-bottom:20px}.section-heading h2{font-size:clamp(26px,7vw,34px);overflow-wrap:anywhere}\n .section-intro{font-size:15px;margin-bottom:24px;line-height:1.65}\n .feature-grid{grid-template-columns:repeat(2,minmax(0,1fr));gap:12px}.feature-card{padding:20px;min-width:0}\n .empty-state{padding:24px 15px;overflow-wrap:anywhere}\n .access-page{padding:14px 10px;max-width:100%}\n .access-card{padding:15px 12px;border-radius:13px;min-width:0;overflow-wrap:anywhere}\n .admin-layout{margin-top:14px;gap:12px}\n .admin-content{padding:12px;min-width:0;max-width:100%}\n .admin-section{padding:4px;min-width:0}.admin-layout>aside{padding:9px}\n .admin-table-wrap{max-width:100%;overflow-x:auto}\n .admin-form input,.admin-form select,.admin-form textarea{font-size:16px;min-width:0}\n #staff-mailbox-list{min-width:0;max-width:100%;margin-top:12px}\n #mos-mailbox-manager{padding:12px!important}.mm-create input{width:100%}.mm-actions button{min-height:42px}\n .footer{padding:24px 5%;gap:12px;justify-content:center;text-align:center;overflow-wrap:anywhere}\n}\n@media(max-width:600px){.feature-grid{grid-template-columns:minmax(0,1fr)}.hero-actions .button{width:100%;max-width:360px}.public-media-grid{grid-template-columns:repeat(auto-fit,minmax(min(130px,100%),1fr))}}\n@media(max-width:360px){header.header[data-mos-portal]{padding:10px}.header[data-mos-portal] .brand{gap:7px}.header[data-mos-portal] .brand img{width:35px;height:35px}.header[data-mos-portal] .brand{font-size:17px}#mos-mobile-nav-toggle{padding:8px 10px}}\n";document.head.append(responsive);
}
function setupPortals() {
  const panel = $("admin-panel-nav-link"), mail = $("staff-mail-nav-link");
  separateLink(panel, "admin");
  if(mail){mail.hidden=true;mail.removeAttribute("href");mail.removeAttribute("target");mail.removeAttribute("data-page");mail.setAttribute("aria-hidden","true");mail.style.setProperty("display","none","important");}
  const google = $("google-login");
  google.addEventListener("click", () => {
    if (portal === "site") {
      const link = document.createElement("a");
      separateLink(link,"google");
      link.click();
      showMessage($("login-message"), "Входът продължава в нов раздел.", true);
    } else {
      location.assign(googleCallback);
    }
  });
  if (portal === "site") {
    const oldPage = () => {
      const key = location.hash.slice(1);
      if (key === encodeURIComponent("админ-панел")) location.replace(portalHref("admin"));
      if (key === encodeURIComponent("служебна-поща")) history.replaceState(null,"","/");
    };
    oldPage();
    window.addEventListener("hashchange",oldPage);
    if (returningFromGoogle) showPortalGate("Завършваме входа…");
    return;
  }
  const header = document.querySelector("header.header");
  const brand = header.querySelector(".brand");
  separateLink(brand,"site");
  header.querySelector(".navigation").hidden = true;
  $("login-nav-link").hidden = true;
  document.title = ({admin:"Панел",mail:"Имейл",google:"Вход с Google",editor:"Редактор на раздел"})[portal] + " | МОС – Сливен";
  showPortalGate("Проверяваме достъпа…");
  const restore = () => {
    if (privateTab && window.MOS_STATE.profile) renderPortal();
    else showPortalGate("Влез с Google, за да продължиш.",true);
  };
  window.addEventListener("hashchange",restore);
  window.addEventListener("popstate",restore);
}
let authRevision = 0;
let publicVisitorEligible = false;
async function handleAuthenticatedUser(user) {
  publicVisitorEligible = false;
  const revision = ++authRevision;
  if (!user) { showLoggedOutMenu(); return; }
  window.MOS_STATE.loading = true;
  try {
    const profile = await getMembershipProfile(user);
    if (revision !== authRevision) return;
    if (profile.status !== "approved") {
      publicVisitorEligible = true;
      void recordPublicVisitor(false);
      returningFromGoogle = false;
      showMembershipRequest(profile);
      return;
    }
    await recordPublicVisitor(true);
    if (revision !== authRevision) return;
    $("membership-request")?.remove();
    await mosRefreshRoleCatalog(revision);
    if(revision!==authRevision)return;
    const permissions = await getUserPermissions(profile);
    const grants=await supabaseClient.rpc("mos_editor_grants");
    // Mailbox login is separate. This website never opens the provider.
    permissions.staff_mail_access=false;
    if (revision !== authRevision) return;
    sectionEditorGrants=grants.error?{}:(grants.data||{});
    showLoggedInMenu(user,profile,permissions,[]);
  } catch (error) {
    if (revision !== authRevision) return;
    returningFromGoogle = false;
    showLoggedOutMenu();
    await supabaseClient.auth.signOut();
    showPortalGate(error.message,true);
    return;
  }
  if (returningFromGoogle || portal === "google") {
    returningFromGoogle = false;
    const target = destination(window.MOS_ACCESS);
    if (target !== "site" || portal === "google") {
      location.replace(portalHref(target));
      return;
    }
    switchScreen("начало");
  }
  if (privateTab) {
    renderPortal();
    if(portal==="editor"){if(restrictedEditorAllowed()){await refreshCredits();if(revision===authRevision)await loadRestrictedEditor();}return;}
    if (portal === "mail") {
      if (window.MOS_ACCESS.staffMail) await renderMail();
      return;
    }
    if (!window.MOS_ACCESS.adminPanel) return;
    await refreshCredits();
    if (revision === authRevision) await loadDashboard();
    return;
  }
  if (!$("page-вход").hidden) document.querySelector('[data-page="начало"]')?.click();
  await refreshCredits();
  if (revision === authRevision) await Promise.all([loadNews(),loadEvents(),loadGallery()]);
}

function showMembershipRequest(profile) {
  showLoggedOutMenu();
  $("membership-request")?.remove();
  $("login-nav-link").hidden = portal !== "site";
  const waiting = profile.status === "pending";
  showPortalGate(waiting ? "Заявката ти чака одобрение от главния администратор." :
    "Нямаш активно членство. Можеш да подадеш нова заявка за одобрение.");
  const actions = mediaNode("div");
  actions.id = "membership-request";
  actions.style.cssText = "display:flex;flex-wrap:wrap;justify-content:center;gap:12px;margin:20px auto";
  $("login-message").after(actions);
  const leave = mediaButton("Изход", () => $("logout-button").click());
  if (!waiting && profile.role === "member") {
    const send = mediaButton("Подай нова заявка", async () => {
      if (send.disabled) return;
      send.disabled = leave.disabled = true;
      try {
        const {data,error} = await supabaseClient.rpc("mos_request_membership_again");
        if (error) throw error;
        if (!actions.isConnected) return;
        if (data) {
          send.remove();
          showMessage($("login-message"), "Заявката е изпратена. След одобрение влез отново с Google.", true);
        } else {
          const {data:sessionInfo} = await supabaseClient.auth.getSession();
          if (sessionInfo.session) await handleAuthenticatedUser(sessionInfo.session.user);
          else endLogin();
        }
      } catch {
        showMessage($("login-message"), "Заявката не беше изпратена. Опитай отново.");
        send.disabled = false;
      } finally { leave.disabled = false; }
    });
    actions.append(send);
  }
  actions.append(leave);
}
function endLogin() {
  publicVisitorEligible = false;
  $("membership-request")?.remove();
  ++authRevision;
  returningFromGoogle = false;
  showLoggedOutMenu();
  document.querySelectorAll("dialog[open]").forEach(dialog=>dialog.close());
  if (privateTab || portal === "google") showPortalGate("Влез с Google, за да продължиш.",true);
  else $("google-login").hidden = false;
}
$("logout-button").addEventListener("click", async () => {
  stopSitePresence();
  const {error} = await supabaseClient.auth.signOut();
  if (error) { startSitePresence(); alert("Неуспешно излизане."); return; }
  endLogin();
  location.replace("/");
});
let sessionReady = false;
supabaseClient.auth.onAuthStateChange((event, session) => {
  if (event === "SIGNED_OUT") endLogin();
  else if (sessionReady && session?.user && (event === "SIGNED_IN" || event === "TOKEN_REFRESHED")) {
    if (event === "SIGNED_IN" && window.MOS_STATE.user?.id === session.user.id) return;
    const revision = authRevision;
    setTimeout(() => {
      if (revision === authRevision) handleAuthenticatedUser(session.user);
    },0);
  }
});

/* =====================================================
   НАВИГАЦИЯ В АДМИНИСТРАТИВНИЯ ПАНЕЛ
===================================================== */

function updateAdminNavigation() {
  if(!hasPermission("can_view_audit_log"))$("admin-audit-list")?.replaceChildren();
  document.querySelectorAll("[data-admin-section]").forEach(section => {
    const name = section.dataset.adminSection;
    const permissionMap = {
      members: "can_manage_members",
      news: "can_manage_news",
      events: "can_manage_events",
      initiatives: "can_manage_initiatives",
      gallery: "can_manage_gallery",
      team: "can_manage_team",
      documents: "can_manage_documents",
      registrations: "can_view_registrations",
      notifications: "can_view_notifications",
      audit: "can_view_audit_log"
    };

    const allowed = name==="members" ? canAssignRoles() : !permissionMap[name] || hasPermission(permissionMap[name]);

    if (!allowed) {
      section.hidden = true;
    }
  });

  document.querySelectorAll("[data-admin-tab]").forEach(tab => {
    const name = tab.dataset.adminTab;
    const permissionMap = {
      members: "can_manage_members",
      news: "can_manage_news",
      events: "can_manage_events",
      initiatives: "can_manage_initiatives",
      gallery: "can_manage_gallery",
      team: "can_manage_team",
      documents: "can_manage_documents",
      registrations: "can_view_registrations",
      notifications: "can_view_notifications",
      audit: "can_view_audit_log"
    };

    if (permissionMap[name]) {
      tab.hidden = name==="members" ? !canAssignRoles() : !hasPermission(permissionMap[name]);
    }
  });
}

/* =====================================================
   НОВИНИ
===================================================== */

async function loadNews() {
  const container = $("news-list");
  if (!container) return;

  const { data, error } = await supabaseClient
    .from("mos_posts")
    .select("id, title, summary, content, image_url, media_urls, created_at")
    .eq("published", true)
    .order("created_at", { ascending: false });

  if (error) {
    console.error(error);
    return;
  }

  container.replaceChildren();

  if (!data?.length) {
    container.textContent = "Все още няма публикувани новини.";
    return;
  }

  data.forEach(post => {
    const article = document.createElement("article");
    const title = document.createElement("h3");
    const summary = document.createElement("p");

    title.textContent = post.title;
    summary.textContent = post.summary || post.content || "";

    article.append(title, summary);
    if(post.content&&post.summary&&post.content!==post.summary){
      const more=mediaNode("details");more.append(mediaNode("summary","Прочети още"),mediaNode("p",post.content));article.append(more);
    }

    showArticleFiles(article, post);
    creditLine(article, "mos_posts", post.id);
    container.append(article);
  });
}

async function loadAdminNews() {
  if (!hasPermission("can_manage_news")) return;

  const container = $("admin-news-list");
  if (!container) return;

  const { data, error } = await supabaseClient
    .from("mos_posts")
    .select("*")
    .order("created_at", { ascending: false });

  if (error) {
    container.textContent = "Неуспешно зареждане на новините.";
    return;
  }

  container.replaceChildren();

  (data || []).forEach(post => {
    const item = document.createElement("div");
    item.className = "admin-list-item";

    const title = document.createElement("strong");
    title.textContent = post.title;

    const status = document.createElement("span");
    status.textContent = post.published ? "Публикувана" : "Чернова";

    const edit = document.createElement("button");
    edit.textContent = "Редактирай";
    edit.addEventListener("click", () => {
      selections.get("news").set(post.media_urls);
      $("news-title").value = post.title || "";
      $("news-summary").value = post.summary || "";
      $("news-content").value = post.content || "";
      $("news-image").value = post.image_url || "";
      $("news-published").checked = post.published === true;
      $("admin-news-form").dataset.editId = post.id;
    });

    const remove = document.createElement("button");
    remove.textContent = "Изтрий";
    remove.addEventListener("click", async () => {
      if (!confirm("Сигурен ли си, че искаш да изтриеш тази новина?")) return;

      const { error } = await supabaseClient
        .from("mos_posts")
        .delete()
        .eq("id", post.id);

      if (error) {
        showMessage($("news-admin-status"), error.message);
      } else {
        await loadAdminNews();
        await loadNews();
        showMessage($("news-admin-status"), "Новината е изтрита.", true);
      }
    });

    item.append(title, status, edit, remove);
    creditLine(item, "mos_posts", post.id);
    container.append(item);
  });
}

if ($("admin-news-form")) {
  $("admin-news-form").addEventListener("submit", async event => {
    event.preventDefault();

    if (!hasPermission("can_manage_news")) {
      showMessage($("news-admin-status"), "Нямаш право да управляваш новини.");
      return;
    }

    const form = event.currentTarget;
    const record = {
      title: $("news-title").value.trim(),
      summary: $("news-summary").value.trim(),
      content: $("news-content").value.trim(),
      image_url: $("news-image").value.trim() || null,
      media_urls: selections.get("news").get(),
      published: $("news-published").checked
    };

    if (!record.title || !record.content) {
      showMessage($("news-admin-status"), "Попълни заглавие и съдържание.");
      return;
    }

    const editId = form.dataset.editId;
    const query = editId
      ? supabaseClient.from("mos_posts").update(record).eq("id", editId)
      : supabaseClient.from("mos_posts").insert({
          ...record,
          author_id: window.MOS_STATE.user.id
        });

    const { error } = await query.select("id").single();

    if (error) {
      showMessage($("news-admin-status"), error.message);
      return;
    }

    await refreshCredits();
    form.reset();
    delete form.dataset.editId;

    showMessage($("news-admin-status"), "Новината е запазена успешно.", true);
    await loadAdminNews();
    await loadNews();
  });
}

/* =====================================================
   СЪБИТИЯ
===================================================== */

const sofiaClock=new Intl.DateTimeFormat("sv-SE",{timeZone:"Europe/Sofia",year:"numeric",month:"2-digit",day:"2-digit",hour:"2-digit",minute:"2-digit",hourCycle:"h23"});
function sofiaInput(utc){
  return utc?sofiaClock.format(new Date(utc)).replace(" ","T"):"";
}
function sofiaUTC(value,previous){
  if(!value)return null;
  if(previous && sofiaInput(previous)===value)return previous;
  const wall=Date.parse(value+"Z");
  for(const hours of [3,2]){
    const utc=new Date(wall-hours*3600000);
    if(Number.isFinite(utc.getTime())&&sofiaInput(utc)===value)return utc.toISOString();
  }
  return null;
}
async function loadEvents() {
  const container = $("events-list");
  if (!container) return;

  const { data, error } = await supabaseClient
    .from("mos_events")
    .select("id, title, description, location, event_date, end_date, media_urls")
    .eq("published", true)
    .order("event_date", { ascending: true });

  if (error) {
    console.error(error);
    return;
  }

  container.replaceChildren();

  if (!data?.length) {
    container.textContent = "Все още няма публикувани събития.";
    return;
  }

  data.forEach(item => {
    const article = document.createElement("article");
    const title = document.createElement("h3");
    const description = document.createElement("p");
    const details = document.createElement("p");

    title.textContent = item.title;
    description.textContent = item.description || "";

    details.textContent = [
      item.event_date
        ? new Date(item.event_date).toLocaleString("bg-BG",{timeZone:"Europe/Sofia",dateStyle:"medium",timeStyle:"short"})+" ч."
        : "",
      item.location || ""
    ].filter(Boolean).join(" • ");

    article.append(title, description, details);
    showArticleFiles(article, item);
    creditLine(article, "mos_events", item.id);
    container.append(article);
  });
}

async function loadAdminEvents() {
  if (!hasPermission("can_manage_events")) return;

  const container = $("admin-events-list");
  if (!container) return;

  const { data, error } = await supabaseClient
    .from("mos_events")
    .select("*")
    .order("event_date", { ascending: true });

  if (error) {
    container.textContent = "Неуспешно зареждане на събитията.";
    return;
  }

  container.replaceChildren();

  (data || []).forEach(item => {
    const row = document.createElement("div");
    row.className = "admin-list-item";

    const title = document.createElement("strong");
    title.textContent = item.title;

    const edit = document.createElement("button");
    edit.textContent = "Редактирай";
    edit.addEventListener("click", () => {
      selections.get("event").set(item.media_urls);
      $("event-title").value = item.title || "";
      $("event-description").value = item.description || "";
      $("event-location").value = item.location || "";
      $("event-date").value=sofiaInput(item.event_date);
      $("event-end-date").value=sofiaInput(item.end_date);
      $("event-date").dataset.original=item.event_date||"";
      $("event-end-date").dataset.original=item.end_date||"";
      $("event-published").checked = item.published === true;
      $("admin-event-form").dataset.editId = item.id;
    });

    const remove = document.createElement("button");
    remove.textContent = "Изтрий";
    remove.addEventListener("click", async () => {
      if (!confirm("Да изтрия ли събитието?")) return;

      const { error } = await supabaseClient
        .from("mos_events")
        .delete()
        .eq("id", item.id);

      if (error) {
        showMessage($("events-admin-status"), error.message);
      } else {
        await loadAdminEvents();
        await loadEvents();
        showMessage($("events-admin-status"), "Събитието е изтрито.", true);
      }
    });

    row.append(title,mediaNode("span",item.published?"Публикувано":"Чернова"), edit, remove);
    creditLine(row, "mos_events", item.id);
    container.append(row);
  });
}

if ($("admin-event-form")) {
  $("admin-event-form").addEventListener("submit", async event => {
    event.preventDefault();

    if (!hasPermission("can_manage_events")) {
      showMessage($("events-admin-status"), "Нямаш право да управляваш събития.");
      return;
    }

    const form = event.currentTarget;

    const record = {
      title: $("event-title").value.trim(),
      description: $("event-description").value.trim(),
      location: $("event-location").value.trim(),
      event_date: sofiaUTC($("event-date").value,$("event-date").dataset.original),
      end_date: sofiaUTC($("event-end-date").value,$("event-end-date").dataset.original),
      media_urls: selections.get("event").get(),
      published: $("event-published").checked
    };

    if(($("event-date").value&&!record.event_date)||($("event-end-date").value&&!record.end_date)){
      showMessage($("events-admin-status"),"Невалиден час в България. Провери смяната на часовото време.");return;
    }
    if(record.end_date && Date.parse(record.end_date)<=Date.parse(record.event_date)){
      showMessage($("events-admin-status"),"Краят трябва да бъде след началото.");return;
    }
    if (!record.title || !record.event_date) {
      showMessage($("events-admin-status"), "Попълни заглавие и дата.");
      return;
    }

    const editId = form.dataset.editId;
    const query = editId
      ? supabaseClient.from("mos_events").update(record).eq("id", editId)
      : supabaseClient.from("mos_events").insert(record);

    const { error } = await query.select("id").single();

    if (error) {
      showMessage($("events-admin-status"), error.message);
      return;
    }

    await refreshCredits();
    form.reset();
    delete form.dataset.editId;

    showMessage($("events-admin-status"), "Събитието е запазено.", true);
    await loadAdminEvents();
    await loadEvents();
  });
}

/* =====================================================
   ЧЛЕНОВЕ И ПРАВА
===================================================== */

async function loadMembers() {
  if (!canAssignRoles()) return;
  const roleRevision=authRevision;
  await mosRefreshRoleCatalog(roleRevision);
  if(roleRevision!==authRevision||!canAssignRoles())return;

  const { data, error } = await supabaseClient
    .from("profiles")
    .select("id, full_name, role, admin_unit, status, created_at")
    .eq("status", "approved")
    .order("created_at", { ascending: false });

  if (error) {
    console.error(error);
    return;
  }

  if(!canAssignRoles())return;
  data.sort((a,b)=>roleLevel(b)-roleLevel(a) || (a.full_name||"").localeCompare(b.full_name||"","bg"));
  window.MOS_STATE.members = data || [];

  const select = $("permission-user-select");
  const teamSelect = $("team-user-select");

  [select, teamSelect].forEach(element => {
    if (!element) return;

    const previous = element.value;
    element.replaceChildren();

    const placeholder = document.createElement("option");
    placeholder.value = "";
    placeholder.textContent = "Избери член";
    element.append(placeholder);

    (data || []).forEach(member => {
      if (element===select && !editablePerson(member)) return;
      const option = document.createElement("option");
      option.value = member.id;
      option.textContent =
        (member.full_name || "Без име") +
        " – " + roleLabel(member);
      element.append(option);
    });

    if (previous && Array.from(element.options).some(o=>o.value===previous)) element.value = previous;
    else if (previous && element === teamSelect) {
      $("admin-member-details-form")?.reset();
      selections.get("team-avatar")?.set([]);
    }
  });

  updateMembershipControl();
  await loadMemberPermissions(select?.value);
  const details = $("selected-member-details");
  if (details) {
    details.replaceChildren();

    (data || []).forEach(member => {
      const line = document.createElement("p");
      line.textContent =
        `${member.full_name || "Без име"} – ${roleLabel(member)}`;
      details.append(line);
    });
  }


  if ($("stat-members")) $("stat-members").textContent = data.length;
  if(roleRevision===authRevision&&canAssignRoles())await loadAdminProfileList();
}

const roleNames = {super_admin:"Супер администратор",youth:"Админ Младежки дом",mos:"Координатор МОС",member:"Член"};
let mosRoleCatalog=new Map(),mosRoleAssignments=new Map(),mosRoleReady=false;
function mosRoleName(key){return mosRoleCatalog.get(key)?.label||roleNames[key]||"Неустановена роля";}
function roleBase(key){return mosRoleCatalog.get(key)?.base||key;}
function assignedRoleKey(person){if(!person)return "";const base=roleKey(person),key=mosRoleAssignments.get(person.id);return key&&roleBase(key)===base?key:base;}
function roleLabel(person){return mosRoleName(assignedRoleKey(person));}
async function mosRefreshRoleCatalog(revision=authRevision){
 const {data,error}=await supabaseClient.rpc("mos_roles_get");
 if(revision!==authRevision)return false;
 if(error||!Array.isArray(data?.roles)){mosRoleReady=false;return false;}
 mosRoleCatalog=new Map(data.roles.map(r=>[r.key,r]));
 mosRoleAssignments=new Map((data.assignments||[]).map(r=>[r.user_id,r.key]));
 mosRoleReady=true;return true;
}
function mosDrawRolePicker(picker){
 const options=[["","Избери роля"],["super_admin",roleNames.super_admin],["youth",roleNames.youth]];
 if(mosRoleReady){for(const [key,r] of mosRoleCatalog)options.push([key,r.label]);}
 else options.push(["mos",roleNames.mos],["member",roleNames.member]);
 picker.replaceChildren(...options.map(([key,label])=>new Option(label,key)));
 for(const opt of picker.options){const protectedRole=opt.value==="admin_mos"&&!isSuperAdmin()&&mosRoleAssignments.get($("permission-user-select")?.value)!=="admin_mos";opt.disabled=!allowedRank(opt.value)||protectedRole;if(protectedRole)opt.title="Само Супер админ назначава Админ МОС, тъй като ролята има пълен управленски достъп.";}
}
const MOS_ROLE_TEMPLATE_FIELDS=["admin_panel_access","can_manage_news","can_manage_events","can_manage_initiatives","can_manage_gallery","can_manage_team","can_manage_documents","can_view_notifications"];
function setupRoleCatalogManager(){
 const anchor=$("mos-member-workspace")||$("admin-profile-view")||$("selected-member-details");if(!anchor||$("mos-role-catalog-editor"))return;
 const panel=mediaNode("details");panel.id="mos-role-catalog-editor";panel.className="admin-note";panel.hidden=true;
 const heading=mediaNode("summary","Създаване и редактиране на роли");heading.style.cssText="cursor:pointer;font-weight:700;color:#102747;font-size:17px";
 panel.append(heading,mediaNode("p","Супер администратор и Админ МОС управляват имената и стандартните права. Админ Младежки дом назначава по-ниски роли. Главните роли са защитени."));
 const form=mediaNode("div");form.style.cssText="display:grid;gap:12px;margin:12px 0";
 const field=(label,control)=>{const l=mediaNode("label",label);l.style.cssText="display:grid;gap:6px;min-width:0;font-weight:600";control.style.cssText="width:100%;padding:10px;border:1px solid #cbd6e1;border-radius:8px;background:#fff;color:#102747;font:inherit";l.append(control);return l;};
 const pick=mediaNode("select"),name=mediaNode("input"),base=mediaNode("select");
 pick.id="mos-role-template-pick";name.id="mos-role-template-name";name.type="text";name.maxLength=60;name.placeholder="Например: Отговорник по проекти";
 base.id="mos-role-template-base";base.add(new Option("Работна роля (може да има панел)","mos"));base.add(new Option("Членска роля (без панел)","member"));
 const rights=mediaNode("div");rights.style.cssText="display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,210px),1fr));gap:8px";
 const checks=new Map();
 for(const key of MOS_ROLE_TEMPLATE_FIELDS){const l=mediaNode("label");l.style.cssText="display:flex;align-items:center;gap:8px;padding:10px;border:1px solid #dce5ed;border-radius:8px;background:white";const check=mediaNode("input");check.type="checkbox";check.dataset.templatePermission=key;l.append(check,document.createTextNode(MOS_ACTIVITY_PERMISSIONS[key]||key));rights.append(l);checks.set(key,check);}
 const status=mediaNode("p");status.setAttribute("role","status");status.id="mos-role-template-status";
 const selectTemplate=()=>{const r=mosRoleCatalog.get(pick.value);name.value=r?.label||"";base.value=r?.base||"mos";base.disabled=!!r;for(const [key,box] of checks){box.disabled=base.value==="member"&&!PUBLIC_SECTION_PERMISSIONS.has(key);box.checked=!box.disabled&&r?.defaults?.[key]===true;}status.textContent="";};
 const refresh=(selected="")=>{pick.replaceChildren(new Option("＋ Създай нова роля",""));for(const [key,r] of mosRoleCatalog)if(key!=="admin_mos")pick.add(new Option(r.label,key));if(mosRoleCatalog.has(selected)&&selected!=="admin_mos")pick.value=selected;selectTemplate();save.disabled=!mosRoleReady||!isFullAdmin();};
 const save=mediaButton("Запази роля",async()=>{
  if(!isFullAdmin()||!mosRoleReady||save.disabled)return;
  const label=name.value.trim();if(label.length<2){status.textContent="Въведи име на роля.";return;}
  const defaults={};for(const [key,box] of checks)if(!box.disabled)defaults[key]=box.checked;
  if(!confirm("Запазване на роля „"+label+"“. Стандартните права ще се предлагат при назначаване; сегашните индивидуални права няма да се променят. Продължи?"))return;
  save.disabled=true;const revision=authRevision;
  try{const {data,error}=await supabaseClient.rpc("mos_role_save",{p_key:pick.value||null,p_label:label,p_base:base.value,p_defaults:defaults});if(error)throw error;
   if(revision!==authRevision||!isFullAdmin())return;await loadMembers();if(revision!==authRevision)return;refresh(data);showMessage(status,"Ролята е запазена.",true);
  }catch(e){if(revision===authRevision)showMessage(status,e.message||"Неуспешен запис.");}finally{if(revision===authRevision)save.disabled=!mosRoleReady||!isFullAdmin();}
 });
 pick.addEventListener("change",selectTemplate);base.addEventListener("change",()=>{for(const [key,box] of checks){box.disabled=base.value==="member"&&!PUBLIC_SECTION_PERMISSIONS.has(key);if(box.disabled)box.checked=false;}});
 form.append(field("Избери роля",pick),field("Име на ролята",name),field("Ниво на достъп",base),mediaNode("strong","Стандартни права"),rights,mediaNode("small","Регистрациите и управлението на членове остават отделно защитени. При промяна на шаблон текущите индивидуални права не се променят."),save,status);
 panel.append(form);anchor.after(panel);
 panel.addEventListener("toggle",async()=>{if(panel.open&&isFullAdmin()){const revision=authRevision;save.disabled=true;await mosRefreshRoleCatalog(revision);if(revision===authRevision&&isFullAdmin())refresh(pick.value);}});
 panel.mosRefresh=refresh;
}
function syncRoleCatalogEditor(){const panel=$("mos-role-catalog-editor");if(!panel)return;panel.hidden=!isFullAdmin();if(panel.hidden){panel.open=false;panel.querySelectorAll("input").forEach(i=>{if(i.type==="checkbox")i.checked=false;else i.value="";});$("mos-role-template-pick")?.replaceChildren();}}

// Read-only administrator directory; the database independently checks both allowed roles.
let adminProfileRevision=0;
function clearAdminProfileView(){
  ++adminProfileRevision;++adminProfileListRevision;adminProfileListBusy=false;
  const panel=$("admin-profile-view");
  if(panel){panel.open=false;panel.hidden=true;}
  const unified=$("mos-member-workspace");if(unified)unified.dataset.mode="empty";
  const editor=$("mos-member-rights-editor");if(editor)editor.hidden=true;
  $("admin-profile-select")?.replaceChildren(new Option("Избери потребител",""));
  syncUnifiedPickerDisabled();
  $("admin-profile-result")?.replaceChildren();
}
function adminProfileDate(value){
  if(!value)return "Няма данни";
  const dt=new Date(value);
  return Number.isNaN(dt.getTime()) ? "Няма данни" : dt.toLocaleString("bg-BG",{timeZone:"Europe/Sofia"});
}
function adminProfileStatus(value){
  return ({approved:"Одобрен",pending:"Чака одобрение",rejected:"Отхвърлен",removed:"Премахнат",disabled:"Деактивиран"})[value] || value || "Няма данни";
}
function adminProfileSection(parent,title,entries){
  const group=mediaNode("section");
  group.style.cssText="margin:14px 0;padding:16px;border:1px solid #dce5ed;border-radius:12px;background:#fff";
  group.append(mediaNode("h3",title));
  const grid=mediaNode("dl");
  grid.style.cssText="display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,230px),1fr));gap:12px 20px;margin:12px 0 0";
  for(const [key,value] of entries){
    const item=mediaNode("div");
    item.style.cssText="min-width:0;overflow-wrap:anywhere";
    const term=mediaNode("dt",key);
    term.style.cssText="font-size:13px;font-weight:600;color:#526577";
    const val=mediaNode("dd",value===true?"Да":value===false?"Не":value==null||value===""?"Няма данни":String(value));
    val.style.cssText="margin:3px 0 0;color:#102747;white-space:pre-wrap";
    item.append(term,val);grid.append(item);
  }
  group.append(grid);parent.append(group);
}
function drawAdminProfile(data){
  const result=$("admin-profile-result");
  result.replaceChildren();
  const p=data.profile||{},a=data.account||{},m=data.member,u=data.permissions;
  const photo=mediaNode("span",mosInitials(p.full_name));photo.style.cssText="display:grid;place-items:center;width:64px;height:64px;border-radius:50%;background:#102747;color:white;font-weight:700;margin:8px 0;overflow:hidden";result.append(photo);
  supabaseClient.rpc("mos_avatar_get",{p_target:p.id}).then(({data:av,error})=>{if(error||!av||!photo.isConnected)return;mosAvatarPaint(photo,av.src,mosInitials(p.full_name));if(av.can_edit&&mosCanManageAvatar()){const edit=mediaButton("Промени профилната снимка",()=>mosAvatarDialog(p.id,p.full_name));photo.after(edit);}}).catch(()=>{});
  adminProfileSection(result,"Профил",[
    ["Име",p.full_name],["Имейл за вход",a.email],["Роля",roleLabel(p)||p.role],["Статус",adminProfileStatus(p.status)],
    ["Идентификатор на потребителя",p.id],["Дата на профила",adminProfileDate(p.created_at)],["Телефон за вход",a.phone],
    ["Регистрация на акаунта",adminProfileDate(a.created_at)],["Последно влизане",adminProfileDate(a.last_sign_in_at)],
    ["Потвърден имейл на",adminProfileDate(a.email_confirmed_at)],["Потвърден телефон на",adminProfileDate(a.phone_confirmed_at)],
    ["Метод на вход",a.provider==="google"?"Google":a.provider],["Профилна снимка (адрес)",a.avatar_url]
  ]);
  if(m){
    adminProfileSection(result,"Данни за екипа",[
      ["Длъжност",m.position],["Телефон",m.phone],["Биография",m.bio],["Снимка (адрес)",m.avatar_url],
      ["Видим на публичния сайт",m.is_visible_on_website],["Ред на показване",m.display_order],["Последна промяна",adminProfileDate(m.updated_at)]
    ]);
  }else result.append(mediaNode("p","Няма допълнителни данни за екипа."));
  // Staff addresses are managed separately by the super administrator.
  const labels=["Административен панел","Служебна поща","Новини","Събития","Инициативи","Галерия","Екип","Документи","Регистрации","Управление на членове","Известия","Дневник на действията"];
  if(u){
    adminProfileSection(result,"Записани индивидуални права",PERMISSION_KEYS.map((key,i)=>[labels[i]||key,u[key]===true]).filter((_,i)=>PERMISSION_KEYS[i]!=="staff_mail_access").concat([["Създадени",adminProfileDate(u.created_at)],["Последна промяна",adminProfileDate(u.updated_at)]]));
  }else result.append(mediaNode("p","Няма отделно записани индивидуални права."));
  if(p.role==="super_admin")result.append(mediaNode("p","Супер администраторът има системни права по роля, независимо от индивидуалния запис."));
  result.append(mediaNode("p","Промяна на роли и разрешения се извършва отделно според йерархията."));
}

let adminProfileListRevision=0,adminProfileListBusy=false;
function syncUnifiedPickerDisabled(){
 const picker=$("admin-profile-select"),original=$("permission-user-select"),refresh=$("mos-member-refresh");
 if(picker)picker.disabled=adminProfileListBusy||!canAssignRoles()||!!original?.disabled;
 if(refresh)refresh.disabled=adminProfileListBusy||!canAssignRoles()||!!original?.disabled;
}
function showUnifiedMember(target){
 const workspace=$("mos-member-workspace"),panel=$("admin-profile-view"),picker=$("admin-profile-select"),original=$("permission-user-select"),editor=$("mos-member-rights-editor"),hint=$("mos-member-hint");
 if(!workspace||!panel||!picker||!original||!editor||!hint||!canAssignRoles())return;
 const person=window.MOS_STATE.members.find(m=>m.id===target);
 const editable=!!target&&editablePerson(person)&&Array.from(original.options).some(o=>o.value===target);
 const next=editable?target:"";
 if(original.value!==next){original.value=next;original.dispatchEvent(new Event("change",{bubbles:true}));}
 editor.hidden=!editable;
 panel.hidden=!target;
 workspace.dataset.mode=editable?"edit":target?"read":"empty";
 hint.hidden=!!target&&editable;
 hint.textContent=target?"Този профил е достъпен за преглед. Ролята и правата му са защитени.":"Избери потребител, за да видиш данните и правата му.";
 if(target){panel.open=true;void loadAdminProfileDetails(target);}
 else{++adminProfileRevision;panel.open=false;$("admin-profile-result")?.replaceChildren();}
}
async function loadAdminProfileList(){
 const panel=$("admin-profile-view"),picker=$("admin-profile-select"),result=$("admin-profile-result"),original=$("permission-user-select"),section=document.querySelector('[data-admin-section="members"]');
 if(!panel||!picker||!original||!section||section.hidden||!canAssignRoles())return;
 const actor=window.MOS_STATE.user.id,ticket=++adminProfileListRevision;
 ++adminProfileRevision;
 const previous=picker.value;
 adminProfileListBusy=true;syncUnifiedPickerDisabled();
 try{
  const {data,error}=await supabaseClient.from("profiles").select("id,full_name,role,admin_unit,status").order("full_name",{ascending:true});
  if(ticket!==adminProfileListRevision||section.hidden||!canAssignRoles()||window.MOS_STATE.user?.id!==actor)return;
  if(error)throw error;
  picker.replaceChildren(new Option("Избери потребител",""));
  const people=(data||[]).sort((a,b)=>roleLevel(b)-roleLevel(a)||(a.full_name||"").localeCompare(b.full_name||"","bg"));
  for(const person of people)picker.add(new Option((person.full_name||"Без име")+" — "+(roleLabel(person)||person.role)+" · "+adminProfileStatus(person.status),person.id));
  const selected=original.value||previous;
  picker.value=Array.from(picker.options).some(o=>o.value===selected)?selected:"";
  showUnifiedMember(picker.value);
 }catch(err){
  if(ticket===adminProfileListRevision&&canAssignRoles()){
   const hint=$("mos-member-hint");if(hint){hint.hidden=false;hint.textContent="Списъкът не можа да се зареди. Натисни „Обнови“.";}
  }
 }finally{if(ticket===adminProfileListRevision){adminProfileListBusy=false;syncUnifiedPickerDisabled();}}
}

async function loadAdminProfileDetails(target){
  const panel=$("admin-profile-view"),result=$("admin-profile-result"),picker=$("admin-profile-select");
  const ticket=++adminProfileRevision;
  result.replaceChildren();
  if(!target||!panel?.open||!canAssignRoles())return;
  const actor=window.MOS_STATE.user.id;
  result.textContent="Зареждане на профила…";
  try{
    const {data,error}=await supabaseClient.rpc("mos_admin_profile_details",{target});
    if(ticket!==adminProfileRevision||!panel.open||!canAssignRoles()||window.MOS_STATE.user?.id!==actor||picker.value!==target)return;
    if(error||!data)throw error||Error("Missing profile");
    drawAdminProfile(data);
  }catch(err){
    if(ticket===adminProfileRevision&&panel.open&&canAssignRoles()&&window.MOS_STATE.user?.id===actor)result.textContent="Данните не могат да бъдат заредени.";
  }
}

function setupAdminProfileView(){
 const anchor=$("selected-member-details"),original=$("permission-user-select"),form=original?.closest(".admin-form"),hub=anchor?.parentElement;
 if(!anchor||!original||!form||!hub||$("admin-profile-view"))return;
 const following=[];for(let e=anchor.nextElementSibling;e;e=e.nextElementSibling)following.push(e);
 const workspace=mediaNode("div");workspace.id="mos-member-workspace";workspace.dataset.mode="empty";
 const controls=mediaNode("div");controls.className="mos-member-selector";
 const label=mediaNode("label","Избери потребител");
 const picker=mediaNode("select");picker.id="admin-profile-select";picker.disabled=true;picker.add(new Option("Избери потребител",""));
 label.append(picker);
 const refresh=mediaButton("Обнови",()=>{if(canAssignRoles()&&!original.disabled)void loadMembers();});refresh.id="mos-member-refresh";
 controls.append(label,refresh);
 const hint=mediaNode("p","Избери потребител, за да видиш данните и правата му.");hint.id="mos-member-hint";hint.setAttribute("role","status");
 const layout=mediaNode("div");layout.className="mos-member-layout";
 const edit=mediaNode("section");edit.id="mos-member-rights-editor";edit.hidden=true;
 const editHeading=mediaNode("h3","Роля и права");
 const panel=mediaNode("details");panel.id="admin-profile-view";panel.className="admin-note";panel.hidden=true;
 const summary=mediaNode("summary","Данни за избрания профил");
 const result=mediaNode("div");result.id="admin-profile-result";result.setAttribute("role","status");
 panel.append(summary,result);
 const oldLabel=original.closest("label");if(oldLabel){oldLabel.hidden=true;oldLabel.style.display="none";}
 anchor.hidden=true;anchor.style.display="none";
 form.before(workspace);edit.append(editHeading,form,...following);
 layout.append(edit,panel);workspace.append(controls,hint,layout);
 const styling=mediaNode("style");styling.textContent=`
 #mos-member-workspace{border:1px solid #e2e8f0;border-radius:14px;padding:18px;background:#fff;margin:14px 0 18px;min-width:0}
 #mos-member-workspace .mos-member-selector{display:flex;gap:12px;align-items:end;flex-wrap:wrap;padding-bottom:14px}
 #mos-member-workspace .mos-member-selector label{display:grid;gap:7px;min-width:min(100%,240px);flex:1;font-size:13px;font-weight:650;color:#334155}
 #mos-member-workspace .mos-member-selector select{width:100%;padding:12px;background:#fff;border:1px solid #cbd9e7;border-radius:9px;color:#0f4c81;font:inherit;min-height:44px}
 #mos-member-refresh{min-height:44px;white-space:nowrap;margin:0!important;background:#0f4c81!important;color:#fff!important}
 #mos-member-hint{margin:0 0 10px;color:#64748b;font-size:13px}
 #mos-member-workspace .mos-member-layout{display:grid;grid-template-columns:minmax(0,1fr);gap:16px;align-items:start}
 #mos-member-workspace[data-mode=edit] .mos-member-layout{grid-template-columns:minmax(0,1fr) minmax(0,1.08fr)}
 #mos-member-rights-editor{min-width:0;background:#f8fafc;border:1px solid #e2e8f0;border-radius:12px;padding:16px;overflow-wrap:anywhere}
 #mos-member-rights-editor h3{margin:8px 0;color:#0f4c81;font-size:16px}
 #mos-member-rights-editor>.admin-form{max-width:none!important;width:100%!important;padding:13px!important;margin:10px 0!important;background:white!important}
 #mos-member-rights-editor .permission-list{display:grid;grid-template-columns:minmax(0,1fr);gap:8px}
 #mos-member-rights-editor .permission-item{min-width:0}
 #mos-member-workspace #admin-profile-view{margin:0!important;border:1px solid #e2e8f0;border-radius:12px;padding:16px;background:#f8fafc;min-width:0;overflow-wrap:anywhere}
 #mos-member-workspace #admin-profile-view summary{font-weight:700;color:#0f4c81;cursor:pointer;font-size:16px}
 #mos-member-workspace[data-mode=empty] .mos-member-layout{display:none}
 @media(max-width:1180px){#mos-member-workspace[data-mode=edit] .mos-member-layout{grid-template-columns:minmax(0,1fr)}}
 @media(max-width:650px){#mos-member-workspace{padding:10px}#mos-member-rights-editor,#mos-member-workspace #admin-profile-view{padding:12px}#mos-member-refresh{width:100%}}
 `;workspace.prepend(styling);
 picker.addEventListener("change",()=>{if(!original.disabled&&canAssignRoles())showUnifiedMember(picker.value);});
 panel.addEventListener("toggle",()=>{if(panel.open&&picker.value&&canAssignRoles()&&!result.textContent)void loadAdminProfileDetails(picker.value);});
 const observer=new MutationObserver(syncUnifiedPickerDisabled);observer.observe(original,{attributes:true,attributeFilter:["disabled"]});
 syncUnifiedPickerDisabled();
}

function roleKey(person) {
  return person.role === "admin" ? person.admin_unit : person.role;
}
const levels=Object.freeze({super_admin:4,youth:3,mos:2,member:1});
function roleLevel(person) {
  return person ? (isAdminMos(person)?4:levels[roleKey(person)]||0) : 0;
}
function allowedRank(key) {
  const base=roleBase(key);
  return canAssignRoles() && (key!=="admin_mos"||isFullAdmin()) && ["youth","mos","member"].includes(base) &&
    levels[base] < roleLevel(window.MOS_STATE.profile);
}
function canAssignRoles() {
  if(portal==="editor")return false;
  const {profile,user} = window.MOS_STATE;
  return !!user?.id && user.id===profile?.id && profile.status==="approved" &&
    (isFullAdmin() || (profile.role==="admin" && profile.admin_unit==="youth" && window.MOS_ACCESS.adminPanel));
}
function editablePerson(person) {
  return canAssignRoles() && person?.status==="approved" && person.id!==window.MOS_STATE.user.id &&
    ["member","admin"].includes(person.role) && allowedRank(assignedRoleKey(person));
}
function permissionBox(key) {
  if(key==="admin_panel_access") return $("perm-admin-panel");
  if(key==="staff_mail_access") return $("perm-staff-mail");
  return document.querySelector('[data-permission="'+key+'"]');
}
let permissionRevision=0, baseline={}, readyMember="";

let postRev=0,postReady='',postOptions=[],postSelected=new Set(),postExpected=[];
function postChoice(){
 const flag=$("perm-staff-mail"),wrap=$("post-choice");
 if(!wrap||!flag)return;
 wrap.hidden=flag.disabled||!canAssignRoles()||!postReady||postReady!==readyMember;
}
function drawPostOptions(){
 const picker=$("post-address"),list=$("post-selected"),flag=$("perm-staff-mail");
 if(!picker||!list)return;
 picker.replaceChildren(new Option("Избери свободен, запазен или споделен адрес",""));
 list.replaceChildren();
 for(const address of postSelected){
  const row=postOptions.find(x=>x.address===address);
  const item=document.createElement("div");item.className="post-assigned-row";
  const detail=document.createElement("div"),title=document.createElement("strong"),sub=document.createElement("small");
  title.textContent=address;sub.textContent=row?.assigned?(row.enabled?"Активна кутия":"Запазена · спряна")+(row.shared_count>1?" · Споделена с "+row.shared_count+" профила":""):(row?.shared_count>0||row?.reserved||row?.has_history?"Ще бъде споделена при запис — достъп и до старите писма":"Ще бъде свързана при запис");
  detail.append(title,sub);
  const remove=document.createElement("button");remove.type="button";remove.className="post-detach";remove.textContent="Премахни";remove.setAttribute("aria-label","Премахни "+address);
  remove.onclick=()=>{if(flag.disabled||!postSelected.has(address))return;postSelected.delete(address);flag.checked=postSelected.size>0;drawPostOptions();$("post-note").textContent="При запис ще бъде премахнат само достъпът на този профил. Писмата и достъпът на останалите се запазват.";};
  item.append(detail,remove);list.append(item);
 }
 if(!postSelected.size){const empty=document.createElement("small");empty.textContent="Няма избрани служебни адреси.";list.append(empty);}
 for(const row of postOptions)if(!postSelected.has(row.address))picker.add(new Option(row.address+(row.shared_count>0?" · ползва се от "+row.shared_count+" профила":row.reserved||row.has_history?" · запазена":""),
 row.address));
 $("post-add").disabled=picker.options.length<=1;
 $("post-new").disabled=false;
}
// Keep hidden legacy binding fields only for the existing member-role RPC contract.
function setupPostChoice(){
 const flag=$("perm-staff-mail");
 if(!flag||$("post-choice"))return;
 const label=flag.closest("label");if(label){label.style.setProperty("display","none","important");label.inert=true;}
 const wrap=document.createElement("div");wrap.id="post-choice";wrap.hidden=true;wrap.inert=true;wrap.style.setProperty("display","none","important");
 wrap.innerHTML='<select id="post-address"></select><div id="post-selected"></div><button id="post-add" type="button" disabled></button><button id="post-new" type="button" disabled></button><p id="post-note"></p>';
 (label||flag).after(wrap);
}
function renderRights() {
  const picker=$("member-role");
  const chosenBase=roleBase(picker.value),fullRole=picker.value==="admin_mos";
  const admin=["mos","youth"].includes(chosenBase);
  const selected=window.MOS_STATE.members.find(m=>m.id===readyMember);
  const preset=selected&&picker.value!==assignedRoleKey(selected)&&mosRoleCatalog.has(picker.value)?mosRoleCatalog.get(picker.value).defaults:baseline;
  const editable=!!readyMember && readyMember===$("permission-user-select").value && allowedRank(picker.value);
  for(const key of PERMISSION_KEYS){
    const box=permissionBox(key);
    if(!box)continue;
    const blocked=!fullRole && (key==="can_view_registrations"||key==="can_view_audit_log") && chosenBase!=="youth";
    const sectionRight=PUBLIC_SECTION_PERMISSIONS.has(key);
    box.checked=(fullRole&&key!=="staff_mail_access") || (!blocked && (admin||sectionRight) && (["can_manage_members","can_view_audit_log"].includes(key) ? chosenBase==="youth" : preset?.[key]===true));
    box.disabled=(fullRole&&key!=="staff_mail_access") || blocked || !editable || (!admin&&!sectionRight) || ["can_manage_members","can_view_audit_log"].includes(key);
  }
  const mailFlag=$("perm-staff-mail");
  if(mailFlag){
    mailFlag.disabled=!editable||!canAssignRoles()||postReady!==readyMember;
    mailFlag.checked=!!readyMember&&postReady===readyMember&&postSelected.size>0;
    postChoice();
  }
  $("save-member-permissions").disabled=!editable;
  $("role-help").textContent=!editable ? (picker.value ? "Този профил е защитен." : "Избери одобрен член.") :
    fullRole ? "Админ МОС получава всички управленски права по роля. Ролята Супер админ не може да бъде назначавана." : admin ? "При избор на друга роля се зареждат стандартните права. Можеш да ги редактираш преди запис." :
    "Членът може да има изрично разрешени публични раздели, без административен панел или управление на профили.";
}
async function loadMemberPermissions(userId) {
  const ticket=++permissionRevision;
  postReady='';postOptions=[];postSelected=new Set();postExpected=[];
  const person=window.MOS_STATE.members.find(m=>m.id===userId);
  const picker=$("member-role");
  if(!picker)return;
  readyMember="";
  baseline={};
  picker.disabled=true;
  mosDrawRolePicker(picker);
  picker.value=person ? assignedRoleKey(person) : "";
  renderRights();
  if(!editablePerson(person))return;
  const {data,error}=await supabaseClient.rpc("mos_member_access",{target:userId});
  if(ticket!==permissionRevision || $("permission-user-select").value!==userId || !canAssignRoles())return;
  if(error || !data){
    showMessage($("permissions-status"),"Правата не се заредиха. Обнови списъка.");
    return;
  }
  if(canAssignRoles()){
    const boxes=await supabaseClient.rpc('mos_post_api',{op:'options',args:{target:userId}});
    if(ticket!==permissionRevision||$("permission-user-select").value!==userId)return;
    if(boxes.error){showMessage($("permissions-status"),boxes.error.message);return}
    postReady=userId;postOptions=Array.isArray(boxes.data)?boxes.data:[];postExpected=postOptions.filter(x=>x.assigned).map(x=>x.address);postSelected=new Set(postExpected);drawPostOptions();
  }
  baseline=data;
  readyMember=userId;
  picker.disabled=false;
  renderRights();
}
function setupRoles(){
  setupPostChoice();
  const select=$("permission-user-select"),save=$("save-member-permissions");
  if(!select || !save)return;
  const label=mediaNode("label","Роля");
  const picker=mediaNode("select");
  picker.id="member-role";
  mosDrawRolePicker(picker);
  picker.value="";
  picker.disabled=true;
  const help=mediaNode("small");
  help.id="role-help";
  label.append(picker);
  select.closest("label").after(label,help);
  const note=$("permissions-status").nextElementSibling;
  if(note?.classList.contains("admin-note")) note.textContent="Супер администратор, Админ МОС и Админ Младежки дом управляват роли според правата си. Супер администратор и Админ МОС управляват шаблоните; само Супер админ назначава нов Админ МОС.";
  save.textContent="Запази ролята и правата";
  picker.addEventListener("change",renderRights);
  select.addEventListener("change",()=>{
    $("permissions-status").textContent="";
    updateMembershipControl();
    loadMemberPermissions(select.value);
  });
  save.addEventListener("click", async()=>{
    const person=window.MOS_STATE.members.find(m=>m.id===select.value);
    const mailOnly=false;
    const chosen=mailOnly?assignedRoleKey(person):picker.value,chosenBase=roleBase(chosen);
    if(save.disabled || !editablePerson(person) || person.id!==readyMember || !allowedRank(chosen) || (chosen==="admin_mos"&&assignedRoleKey(person)!=="admin_mos"&&!isSuperAdmin()))return;
    const rights={};
    for(const key of PERMISSION_KEYS)rights[key]=mailOnly?baseline[key]===true:(chosenBase!=="member"||PUBLIC_SECTION_PERMISSIONS.has(key)) && permissionBox(key)?.checked===true;
    const mail=$("perm-staff-mail").checked,addresses=mail?[...postSelected]:[];
    if(postReady!==person.id||(mail&&!addresses.length)){showMessage($("permissions-status"),"Избери поне един служебен адрес или изключи достъпа до пощата.");return;}
    rights.staff_mail_access=mail;
    const removed=postExpected.filter(a=>!addresses.includes(a)),added=addresses.filter(a=>!postExpected.includes(a));
    const sharedAdds=added.filter(a=>postOptions.some(x=>x.address===a&&(x.shared_count>0||x.reserved||x.has_history)));
    const mailText=""; // Legacy mailbox bindings remain unchanged while saving member roles.
    const summary=chosen==="admin_mos" ? "Пълен управленски достъп, включително данни на потребителите и дневника. Не може да назначава или променя Супер админ." : chosenBase==="member" ? "Административният панел остава изключен; членът може да редактира само изрично отметнатите публични раздели." :
      rights.admin_panel_access ? (chosenBase==="youth" ? "Ще управлява правата на по-ниските роли." : "Няма да има достъп до „Регистрации“, „Настройки“ и „Членове и права“.") :
      "Достъпът до панела остава изключен.";
    if(!confirm(mailOnly?(person.full_name||person.id)+". "+mailText+" Да запазя ли достъпа до пощата?":(person.full_name||person.id)+" → "+mosRoleName(chosen)+". "+summary+mailText+" Да запазя ли?"))return;
    const status=$("permissions-status");
    save.disabled=select.disabled=picker.disabled=true;
    $("perm-staff-mail").disabled=true; $("post-choice")?.querySelectorAll("button,select").forEach(el=>el.disabled=true);
    const remove=$("end-membership");
    if(remove)remove.disabled=true;
    try{
      const params={target:person.id,chosen,rights,previous:assignedRoleKey(person)};
      const {error,data}=await supabaseClient.rpc('mos_post_api',{op:'bind',args:{...params,mail,addresses,expected:postExpected,share_confirm:sharedAdds.length>0}});
      if(error||data!==true)throw error||Error("Записът не е потвърден.");
      showMessage(status,(mailOnly?"Запазен е достъпът до пощите на ":"Запазени са ролята и правата на ")+(person.full_name||"члена")+".",true);
      await loadMembers();
    }catch(error){
      showMessage(status,error.message);
      await loadMembers();
    }finally{
      select.disabled=false;
      if(remove)remove.disabled=false;
    }
  });
  renderRights();
}

function updateMembershipControl() {
  const select = $("permission-user-select");
  const save = $("save-member-permissions");
  if (!select || !save) return;
  const selected = window.MOS_STATE.members.find(m => m.id === select.value);
  document.getElementById("end-membership")?.remove();
  save.disabled = !editablePerson(selected) || selected.id!==readyMember;
  if (!selected) {
    document.querySelectorAll("[data-permission],#perm-admin-panel,#perm-staff-mail").forEach(box => box.checked = false);
  }
  if (!isFullAdmin() || !selected || selected.status !== "approved" ||
      selected.role === "super_admin" || selected.id === window.MOS_STATE.user?.id) return;
  const button = mediaButton("Премахни член", async () => {
    if (select.value !== selected.id || !isFullAdmin()) return;
    const name = selected.full_name || selected.id;
    if (!confirm("Да прекратя ли членството на " + name +
      "? Достъпът до панела и служебната поща ще бъде спрян, правата ще бъдат нулирани и профилът ще бъде скрит от екипа. Публикациите остават. Повторно одобрение е възможно от „Регистрации“.")) return;
    button.disabled = select.disabled = save.disabled = true;
    try {
      const { error } = await supabaseClient.rpc("mos_end_membership", { member_id: selected.id });
      if (error) throw error;
      select.value = "";
      button.remove();
      await loadDashboard();
      showMessage($("permissions-status"), "Членството е прекратено.", true);
    } catch (e) {
      showMessage($("permissions-status"), e.message);
    } finally {
      select.disabled = false;
      updateMembershipControl();
    }
  });
  button.id = "end-membership";
  button.style.cssText = "background:#a52336;margin:8px";
  save.after(button);
}

/* =====================================================
   ОДОБРЯВАНЕ И ОТКАЗ НА ЧЛЕНОВЕ
===================================================== */

async function loadMemberApprovalList() {
  if (!isFullAdmin()) return;

  const container = $("admin-registrations-list");
  if (!container) return;

  const { data, error } = await supabaseClient
    .from("profiles")
    .select("id, full_name, role, admin_unit, status, created_at")
    .eq("status", "pending")
    .order("created_at", { ascending: false });

  if (!isFullAdmin()) return;
  if (error) {
    container.textContent = error.message;
    return;
  }

  container.replaceChildren();
  if (!data?.length) container.textContent = "Няма чакащи заявки.";
  if ($("stat-pending")) $("stat-pending").textContent = data?.length ?? 0;

  (data || []).forEach(member => {
    const row = document.createElement("div");
    row.className = "admin-list-item";

    const info = document.createElement("span");
    info.textContent =
      `${member.full_name || "Без име"} – чака одобрение`;

    row.append(info);

    if (member.status === "pending") {
      const approve = document.createElement("button");
      approve.textContent = "Одобри";
      approve.addEventListener("click", () => updateMemberStatus(member.id, "approved"));

      const reject = document.createElement("button");
      reject.textContent = "Откажи";
      reject.addEventListener("click", () => updateMemberStatus(member.id, "rejected"));

      row.append(approve, reject);
    }

    container.append(row);
  });
}

async function updateMemberStatus(userId, status) {
  if (!isFullAdmin()) return;

  const { error } = await supabaseClient
    .from("profiles")
    .update({ status })
    .eq("id", userId)
    .eq("status", "pending")
    .select("id").single();

  if (error) {
    alert("Грешка: " + error.message);
    return;
  }

  await loadDashboard();
}

/* =====================================================
   ЕКИП
===================================================== */

async function loadTeamAdmin() {
  if(portal==="editor")return loadRestrictedTeam();
  if (!hasPermission("can_manage_team") && !hasPermission("can_manage_members")) return;

  const {data:active, error:memberError} = await supabaseClient.from("profiles").select("id, full_name, role, admin_unit").eq("status","approved");
  const team=$("team-user-select");
  if(team && !canAssignRoles() && hasPermission("can_manage_team")){
    const previous=team.value;
    team.replaceChildren(new Option("Избери член",""));
    for(const p of active||[]) team.add(new Option((p.full_name||"Без име")+" – "+roleLabel(p),p.id));
    if(previous && active?.some(p=>p.id===previous)) team.value=previous;
    else if(previous){
      $("admin-member-details-form")?.reset();
      selections.get("team-avatar")?.set([]);
    }
  }
  const list = $("admin-team-list");
  if (list) list.replaceChildren();
  if (memberError || !active?.length) return;
  const { data, error } = await supabaseClient
    .from("mos_member_details")
    .select("*")
    .in("user_id",active.map(p=>p.id))
    .order("display_order", { ascending: true });

  if (error) {
    console.error(error);
    return;
  }

  const container = $("admin-team-list");
  if (!container) return;

  container.replaceChildren();

  (data || []).forEach(member => {
    const row = document.createElement("p");
    row.textContent =
      `${active.find(p=>p.id===member.user_id)?.full_name || "Без име"} · ${member.position || "Член"} – ${member.is_visible_on_website ? "Показва се" : "Скрит"}`;
    container.append(row);
  });
}

if ($("team-user-select")) {
  $("team-user-select").addEventListener("change", async event => {
    const userId = event.target.value;
    if (!userId) return;

    const data=portal==="editor"?restrictedTeamPeople.find(p=>p.id===userId):(await supabaseClient.from("mos_member_details").select("*").eq("user_id",userId).maybeSingle()).data;

    if ($("team-user-select").value !== userId) return;
    $("team-position").value = data?.position || "";
    $("team-phone").value = data?.phone || "";
    $("team-avatar").value = data?.avatar_url || "";
    selections.get("team-avatar").set([]);
    $("team-bio").value = data?.bio || "";
    $("team-order").value = data?.display_order ?? 0;
    $("team-visible").checked = data?.is_visible_on_website !== false;
  });
}

if ($("admin-member-details-form")) {
  $("admin-member-details-form").addEventListener("submit", async event => {
    event.preventDefault();

    if (!hasPermission("can_manage_team") && !hasPermission("can_manage_members")) {
      showMessage($("team-admin-status"), "Нямаш право да управляваш екипа.");
      return;
    }

    const userId = $("team-user-select").value;
    if (!userId) {
      showMessage($("team-admin-status"), "Избери член.");
      return;
    }

    const record = {
      user_id: userId,
      position: $("team-position").value.trim(),
      phone: $("team-phone").value.trim(),
      avatar_url: $("team-avatar").value.trim(),
      bio: $("team-bio").value.trim(),
      display_order: Number($("team-order").value) || 0,
      is_visible_on_website: $("team-visible").checked
    };

    const { error } = portal==="editor"?await supabaseClient.rpc("mos_section_save_team",{p_target:record.user_id,p_position:record.position,p_avatar:record.avatar_url,p_bio:record.bio,p_order:record.display_order,p_visible:record.is_visible_on_website}):await supabaseClient.from("mos_member_details").upsert(record,{onConflict:"user_id"});

    if (error) {
      showMessage($("team-admin-status"), error.message);
      return;
    }

    showMessage($("team-admin-status"), "Информацията е запазена.", true);
    await loadTeamAdmin();
  });
}

/* =====================================================
   ИЗВЕСТИЯ
===================================================== */

// Четими административни събития; суровите технически записи остават само в базата.
const MOS_ACTIVITY_SECTIONS=Object.freeze({
 mos_posts:"Новини",mos_events:"Събития",mos_initiatives:"Инициативи",mos_gallery:"Галерия",mos_member_details:"Екип",mos_documents:"Документи",profiles:"Профили",mos_user_permissions:"Индивидуални права",mos_site_settings:"Настройки на сайта",mos_admin_notifications:"Административни известия",mos_profile_avatars:"Профилни снимки",mos_mailbox_permissions:"Служебна поща",mos_r2_media:"Файлове на сайта"
});
const MOS_ACTIVITY_ROLES=Object.freeze({super_admin:"Супер админ",youth:"Админ Младежки дом",mos:"Координатор МОС",member:"Член",system:"Система",unknown:"Неустановена роля"});
const MOS_ACTIVITY_PERMISSIONS=Object.freeze({
 admin_panel_access:"Административен панел",staff_mail_access:"Служебна поща",can_manage_news:"Управление на новини",can_manage_events:"Управление на събития",can_manage_initiatives:"Управление на инициативи",can_manage_gallery:"Управление на галерия",can_manage_team:"Управление на екипа",can_manage_documents:"Управление на документи",can_view_registrations:"Преглед на регистрации",can_manage_members:"Управление на членове",can_view_notifications:"Административни известия",can_view_audit_log:"Дневник на действията"
});
const MOS_ACTIVITY_FIELDS=Object.freeze({
 ...MOS_ACTIVITY_PERMISSIONS,organization_name:"име на организацията",site_description:"описание на сайта",contact_email:"имейл за контакт",contact_phone:"телефон за контакт",contact_address:"адрес",facebook_url:"Facebook",instagram_url:"Instagram",logo_url:"лого на сайта",favicon_url:"икона на сайта",maintenance_mode:"режим на поддръжка",full_name:"име",role:"роля",admin_unit:"административна роля",status:"статус",avatar_url:"профилна снимка",title:"заглавие",description:"описание",content:"съдържание",summary:"кратко описание",image_url:"изображение",media_urls:"снимки и видеа",published:"публикуване",position:"длъжност",bio:"представяне",phone:"телефон",is_visible_on_website:"видимост на сайта",display_order:"ред на показване",location:"място",event_date:"начална дата и час",end_date:"крайна дата и час",mime:"тип файл",bytes:"размер",path:"път на файла"
});
function mosActivityLabel(dict,key,fallback){return typeof key==="string"&&Object.prototype.hasOwnProperty.call(dict,key)?dict[key]:fallback;}
function mosActivityDate(value){const d=new Date(value);return Number.isNaN(d.getTime())?"Дата не е посочена":d.toLocaleString("bg-BG",{timeZone:"Europe/Sofia"});}
function mosActivityDetails(log){
 let d=log.details;
 if(typeof d==="string"){try{d=JSON.parse(d);}catch{d={};}}
 if(!d||typeof d!=="object"||Array.isArray(d))d={};
 const person=log.target_name?" за "+log.target_name:"";
 const section=mosActivityLabel(MOS_ACTIVITY_SECTIONS,log.target_type,"Сайт");
 const act=mosActivityLabel({INSERT:"Създаване",UPDATE:"Редактиране",DELETE:"Изтриване",CREATE:"Създаване"} ,log.action,"Действие");
 const role=v=>mosRoleCatalog.get(v)?.label||mosActivityLabel(MOS_ACTIVITY_ROLES,v,"Неустановена роля");
 let title=act+" · "+section;const lines=[];
 switch(d.event){
  case "file_change":{
   const area=({news:"Новини",events:"Събития",initiatives:"Инициативи",gallery:"Галерия",team:"Екип",branding:"Лого и визия",documents:"Документи"})[d.area]||section;
   title=(log.action==="INSERT"?"Качване на файл":log.action==="DELETE"?"Изтриване на файл":"Редактиране на файл")+" · "+area;
   if(typeof d.title==="string"){let fileName=d.title;try{if(d.bucket==="mos-documents")fileName=decodeURIComponent(fileName.replaceAll("_","%"));}catch{}lines.push("Файл: "+fileName);}
   if(d.mime)lines.push("Тип: "+d.mime);if(Number.isFinite(Number(d.bytes))&&d.bytes!=null)lines.push("Размер: "+Math.max(1,Math.ceil(Number(d.bytes)/1024))+" KB");break;
  }
  case "role_permissions":{
   title="Променени роля и права"+person;
   if(d.before!=null&&d.after!=null){const before=typeof d.before_name==="string"?d.before_name:role(d.before),after=typeof d.after_name==="string"?d.after_name:role(d.after);lines.push(d.before===d.after?"Роля: "+after+" (без промяна).":"Роля: от "+before+" на "+after+".");}
   if(d.rights&&typeof d.rights==="object"){
    const yes=[],no=[];for(const [key,name] of Object.entries(MOS_ACTIVITY_PERMISSIONS)){if(d.rights[key]===true)yes.push(name);else if(d.rights[key]===false)no.push(name);}
    if(yes.length)lines.push("Разрешени права: "+yes.join(", ")+".");
    if(no.length)lines.push("Неразрешени права: "+no.join(", ")+".");
   }
   break;
  }
  case "mailbox_assignment":{
   title="Променени служебни пощи"+person;
   const addresses=value=>Array.isArray(value)?value.filter(x=>typeof x==="string"&&/^[^\s@]+@mossliven\.com$/i.test(x)).join(", ")||"няма": "няма";
   lines.push("Преди: "+addresses(d.before)+".","След: "+addresses(d.after)+".");break;
  }
  case "membership_ended":title="Прекратено членство"+person;lines.push("Достъпът на профила е спрян.");break;
  case "membership_requested_again":title="Повторна заявка за членство";lines.push("Профилът очаква одобрение.");break;
  default:{
   if(log.target_type==="profiles"&&typeof d.status==="string"){
    const status=mosActivityLabel({pending:"Чака одобрение",approved:"Одобрен",rejected:"Отхвърлен"},d.status,"Променен");
    title=mosActivityLabel({approved:"Одобрен профил",rejected:"Отказан достъп до профил",pending:"Нова заявка за членство"},d.status,"Променен статус на профил")+person;
    lines.push("Статус: "+status+".");
   }
   if(log.target_type==="mos_site_settings")title="Променени настройки на сайта";
   if(typeof d.title==="string"&&d.title.trim())lines.push("Заглавие: "+d.title.trim().slice(0,250));
   if(Array.isArray(d.fields)){
    const fields=[...new Set(d.fields.map(k=>mosActivityLabel(MOS_ACTIVITY_FIELDS,k,"други настройки")))];
    if(fields.length)lines.push("Променени полета: "+fields.join(", ")+".");
    else lines.push("Записани настройки без отчетена промяна.");
   }
   break;
  }
 }
 return {title,lines};
}
function mosActivityCard(log){
 const entry=mediaNode("article");entry.style.cssText="padding:13px 0;border-bottom:1px solid #dce5ec;overflow-wrap:anywhere";
 const data=mosActivityDetails(log);
 const name=typeof log.actor_name==="string"&&log.actor_name.trim()?log.actor_name:"Система";
 const storedRole=mosHistoryDetails(log).actor_role_name_at_event;
 const role=typeof storedRole==="string"&&storedRole.trim()?storedRole:mosActivityLabel(MOS_ACTIVITY_ROLES,log.actor_role,"");
 const actor=role&&role!=="Система"&&role!=="Неустановена роля"?name+" · "+role:name;
 const heading=mediaNode("strong",data.title);heading.style.cssText="display:block;color:#102747;font-size:16px;margin-bottom:4px";
 const who=mediaNode("p","Извършил: "+actor);who.style.cssText="margin:3px 0;font-weight:600";
 entry.append(heading,who);
 for(const line of data.lines){const p=mediaNode("p",line);p.style.cssText="margin:4px 0;line-height:1.55";entry.append(p);}
 entry.append(mediaNode("small",mosActivityDate(log.created_at)));return entry;
}
function mosNotificationCard(n){
 const entry=mediaNode("article");entry.style.cssText="padding:13px 0;border-bottom:1px solid #dce5ec;overflow-wrap:anywhere";
 const registration=n.notification_type==="registration";
 const readable=(v,fallback)=>typeof v==="string"&&v.trim()&&!/^[a-z_0-9]+$/i.test(v.trim())&&!/^[{[]/.test(v.trim())?v.trim():fallback;
 const title=registration?"Нова заявка за членство":readable(n.title,"Административно известие");
 const message=registration?"Отвори „Членове и права“ → „Регистрации и чакащи одобрение“, за да прегледаш заявката.":readable(n.message,"");
 entry.append(mediaNode("strong",title));if(message)entry.append(mediaNode("p",message));entry.append(mediaNode("small",mosActivityDate(n.created_at)));return entry;
}
async function loadNotifications(){
 if(portal!=="admin"||!hasPermission("can_view_notifications"))return;
 const container=$("admin-notifications-list"),actor=window.MOS_STATE.user?.id;
 if(!container||!actor)return;
 const elevated=canAssignRoles()&&hasPermission("can_view_audit_log");
 container.textContent="Зареждане на известия…";
 const [notices,admin]=await Promise.all([
  supabaseClient.from("mos_admin_notifications").select("id,notification_type,title,message,created_at").order("created_at",{ascending:false}).limit(100),
  elevated?supabaseClient.rpc("mos_activity_feed",{p_admin:true}):Promise.resolve({data:[]})
 ]);
 if(actor!==window.MOS_STATE.user?.id||!hasPermission("can_view_notifications"))return;
 container.replaceChildren();
 const canReadAdmin=elevated&&canAssignRoles()&&hasPermission("can_view_audit_log");
 if(canReadAdmin){
  const heading=mediaNode("h3","Действия на ръководството");heading.style.cssText="margin:0 0 7px;color:#102747";container.append(heading);
  if(admin.error)container.append(mediaNode("p","Действията на ръководството не можаха да се заредят. Опитай отново."));
  else if(!admin.data?.length)container.append(mediaNode("p","Все още няма записани действия."));
  else for(const log of admin.data)container.append(mosActivityCard(log));
 }
 if(notices.error){container.append(mediaNode("p","Известията не можаха да се заредят. Опитай отново."));return;}
 if(notices.data?.length){
  if(canReadAdmin)container.append(mediaNode("h3","Други административни известия"));
  for(const n of notices.data)container.append(mosNotificationCard(n));
 }else if(!canReadAdmin)container.append(mediaNode("p","Няма известия."));
}

let mosHistoryState={ticket:0,after:null,target:null,rows:[],busy:false};
function mosHistoryDetails(log){let d=log.details;if(typeof d==="string"){try{d=JSON.parse(d);}catch{d={};}}return d&&typeof d==="object"&&!Array.isArray(d)?d:{};}
function mosHistoryValue(value,key){
 if(value==null)return "Няма стойност";
 if(typeof value==="boolean")return value?"Да":"Не";
 if(typeof value==="object"&&value.truncated===true)return String(value.preview||"")+" … (съкратено)";
 if(Array.isArray(value))return value.length?value.map(v=>typeof v==="string"?v:JSON.stringify(v)).join("\n"):"Няма файлове";
 if(typeof value==="object")return JSON.stringify(value,null,2);
 if((key==="event_date"||key==="end_date")&&typeof value==="string")return mosActivityDate(value);
 return String(value)||"Празно";
}
function mosHistoryCard(log,onHistory){
 const entry=mosActivityCard(log),d=mosHistoryDetails(log);
 entry.classList.add("mos-history-entry");
 entry.dataset.action=log.action;
 if(log.creator_name&&log.action!=="INSERT"&&log.action!=="CREATE"){
  const creator=mediaNode("p","Първоначално създал: "+log.creator_name);
  creator.className="mos-history-creator";entry.append(creator);
 }
 if(d.changes&&typeof d.changes==="object"&&Object.keys(d.changes).length){
  const fold=mediaNode("details");fold.className="mos-history-diff";
  fold.append(mediaNode("summary","Какво е променено"));
  for(const [key,change] of Object.entries(d.changes)){
   if(!change||typeof change!=="object")continue;
   const field=mediaNode("div");field.className="mos-history-field";
   field.append(mediaNode("strong",mosActivityLabel(MOS_ACTIVITY_FIELDS,key,key)));
   if(change.private===true)field.append(mediaNode("p","Полето е променено. Стойността не се записва в дневника."));
   else{
    const pair=mediaNode("div");pair.className="mos-history-pair";
    for(const [caption,v,cls] of [["Преди",change.before,"before"],["След",change.after,"after"]]){
     const cell=mediaNode("div");cell.className="mos-history-value "+cls;
     cell.append(mediaNode("small",caption),mediaNode("p",mosHistoryValue(v,key)));pair.append(cell);
    }
    field.append(pair);
   }
   fold.append(field);
  }
  entry.append(fold);
 }else if(log.action==="UPDATE"&&["mos_posts","mos_events","mos_initiatives","mos_gallery","mos_member_details"].includes(log.target_type)&&!d.event){
  const old=mediaNode("small","По-стар запис: точните предишни и нови стойности не са съхранени.");old.style.color="#64748b";entry.append(old);
 }
 if(log.target_id&&log.target_type&&onHistory){
  const b=mediaButton("История на записа",()=>onHistory(log));b.type="button";b.className="mos-history-link";entry.append(b);
 }
 return entry;
}
function mosEnsureHistoryUI(){
 const container=$("admin-audit-list");if(!container)return null;
 if($("mos-history-controls"))return container;
 container.replaceChildren();mosHistoryState={ticket:mosHistoryState.ticket+1,after:null,target:null,rows:[],busy:false};
 const styles=mediaNode("style");styles.textContent=`
 #admin-audit-list #mos-history-controls{background:#f8fafc;padding:14px;border:1px solid #e2e8f0;border-radius:12px;display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px;align-items:end}
 #mos-history-controls label{display:grid;gap:6px;color:#334155;font-weight:650;font-size:13px;min-width:0}
 #mos-history-controls select,#mos-history-controls input{border:1px solid #cbd9e7;border-radius:9px;min-height:42px;width:100%;padding:10px;background:white;color:#1e293b;font:inherit}
 #mos-history-controls .mos-history-search{grid-column:1/-1}
 #mos-history-controls .mos-history-buttons{grid-column:1/-1;display:flex;gap:8px;flex-wrap:wrap}
 #mos-history-controls button,#mos-history-more,#mos-history-target button{border:1px solid #c5d6e5;background:#0f4c81;color:white;border-radius:8px;padding:10px 15px;font-weight:650;cursor:pointer}
 #mos-history-target{margin:12px 0;padding:12px;display:flex;gap:10px;align-items:center;justify-content:space-between;flex-wrap:wrap;border:1px solid #b9d5e7;background:#eff6fc;border-radius:10px;color:#0f4c81}
 #mos-history-target[hidden],#mos-history-more[hidden]{display:none!important}
 #mos-history-list{display:grid;gap:10px;margin:12px 0}
 #mos-history-list .mos-history-entry{padding:16px!important;margin:0!important;border:1px solid #e2e8f0!important;border-left:4px solid #7b9bbb!important;border-radius:12px;background:white;min-width:0}
 #mos-history-list .mos-history-entry[data-action=INSERT],#mos-history-list .mos-history-entry[data-action=CREATE]{border-left-color:#008b79!important}
 #mos-history-list .mos-history-entry[data-action=UPDATE]{border-left-color:#0f4c81!important}
 #mos-history-list .mos-history-entry[data-action=DELETE]{border-left-color:#ad4050!important}
 #mos-history-list .mos-history-creator{color:#475569;font-size:13px;margin:9px 0 2px}
 #mos-history-list .mos-history-link{display:block;color:#0f4c81;background:#edf5fc;border:1px solid #c8ddeb;border-radius:8px;padding:8px 12px;margin:12px 0 0;font-weight:650;cursor:pointer}
 #mos-history-list .mos-history-diff{margin:12px 0;padding:10px;background:#f8fafc;border:1px solid #e2e8f0;border-radius:9px}
 #mos-history-list .mos-history-diff summary{cursor:pointer;color:#0f4c81;font-weight:700}
 #mos-history-list .mos-history-field{padding:10px 0;border-bottom:1px solid #e2e8f0;min-width:0}
 #mos-history-list .mos-history-field:last-child{border-bottom:0}
 #mos-history-list .mos-history-pair{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px;margin-top:8px}
 #mos-history-list .mos-history-value{padding:10px;border-radius:8px;min-width:0;overflow-wrap:anywhere;white-space:pre-wrap}
 #mos-history-list .mos-history-value.before{background:#fff1f2;color:#8f2936}
 #mos-history-list .mos-history-value.after{background:#e8f7f3;color:#075b49}
 #mos-history-list .mos-history-value p{margin:5px 0 0;font-size:13px;line-height:1.55}
 #mos-history-status{margin:10px 0;color:#64748b;font-size:13px}
 @media(max-width:650px){#admin-audit-list #mos-history-controls{grid-template-columns:minmax(0,1fr);padding:10px}#mos-history-list .mos-history-pair{grid-template-columns:minmax(0,1fr)}}
 `;
 const controls=mediaNode("div");controls.id="mos-history-controls";
 const field=(title,child,cls)=>{const label=mediaNode("label",title);if(cls)label.className=cls;label.append(child);return label;};
 const section=mediaNode("select");section.id="mos-history-section";
 section.add(new Option("Всички раздели",""));
 for(const [key,name] of Object.entries(MOS_ACTIVITY_SECTIONS))section.add(new Option(name,key));
 const action=mediaNode("select");action.id="mos-history-action";
 for(const [k,v] of [["","Всички действия"],["INSERT","Създаване / качване"],["UPDATE","Редактиране"],["DELETE","Изтриване"]])action.add(new Option(v,k));
 const search=mediaNode("input");search.type="search";search.id="mos-history-query";search.placeholder="Име на човек или заглавие";search.maxLength=160;
 const buttons=mediaNode("div");buttons.className="mos-history-buttons";
 buttons.append(mediaButton("Търси",()=>void loadAuditLog()),mediaButton("Обнови",()=>void loadAuditLog()));
 controls.append(field("Раздел",section),field("Действие",action),field("Търсене",search,"mos-history-search"),buttons);
 const target=mediaNode("div");target.id="mos-history-target";target.hidden=true;const targetText=mediaNode("strong");targetText.id="mos-history-target-text";
 target.append(targetText,mediaButton("Покажи всички",()=>{mosHistoryState.target=null;target.hidden=true;section.value="";action.value="";search.value="";void loadAuditLog();}));
 const list=mediaNode("div");list.id="mos-history-list";const status=mediaNode("p");status.id="mos-history-status";status.setAttribute("role","status");
 const more=mediaButton("Покажи още записи",()=>void loadAuditLog(false));more.id="mos-history-more";more.hidden=true;
 container.append(styles,controls,target,list,status,more);
 section.addEventListener("change",()=>{mosHistoryState.target=null;target.hidden=true;void loadAuditLog();});action.addEventListener("change",()=>void loadAuditLog());
 search.addEventListener("keydown",event=>{if(event.key==="Enter"){event.preventDefault();void loadAuditLog();}});
 return container;
}
function mosOpenRecordHistory(log){
 const section=$("mos-history-section"),action=$("mos-history-action"),search=$("mos-history-query"),target=$("mos-history-target"),label=$("mos-history-target-text");
 if(!section||!action||!search||!target||!label||!log.target_id)return;
 mosHistoryState.target={type:log.target_type,id:log.target_id};
 section.value=log.target_type;action.value="";search.value="";
 const d=mosHistoryDetails(log);label.textContent="История на: "+(d.title||log.target_name||mosActivityLabel(MOS_ACTIVITY_SECTIONS,log.target_type,"запис"));
 target.hidden=false;void loadAuditLog();
}
async function loadAuditLog(reset=true){
 if(portal!=="admin"||!hasPermission("can_view_audit_log"))return;
 const section=document.querySelector('[data-admin-section="audit"]');if(!section)return;
 const container=mosEnsureHistoryUI(),actor=window.MOS_STATE.user?.id;if(!container||!actor)return;
 const list=$("mos-history-list"),status=$("mos-history-status"),more=$("mos-history-more"),state=mosHistoryState;
 if(reset===false&&state.busy)return;
 const ticket=++state.ticket;
 if(reset!==false){state.after=null;state.rows=[];list.replaceChildren();}
 state.busy=true;more.disabled=true;more.hidden=true;status.textContent="Зареждане на историята…";
 const args={p_section:state.target?.type||$("mos-history-section").value||null,p_action:$("mos-history-action").value||null,p_query:$("mos-history-query").value.trim()||null,p_target:state.target?.id||null,p_before:state.after,p_limit:40};
 const {data,error}=await supabaseClient.rpc("mos_content_history",args);
 if(state!==mosHistoryState||ticket!==state.ticket||actor!==window.MOS_STATE.user?.id||!hasPermission("can_view_audit_log"))return;
 state.busy=false;more.disabled=false;
 if(error){status.textContent="Историята не можа да се зареди. Натисни „Обнови“.";return;}
 const logs=Array.isArray(data)?data:[];
 for(const log of logs){state.rows.push(log);list.append(mosHistoryCard(log,mosOpenRecordHistory));}
 if(logs.length)state.after=logs[logs.length-1].id;
 status.textContent=state.rows.length?"Показани записи: "+state.rows.length:"Няма записи по избраните условия.";
 more.hidden=logs.length<40;
}

/* =====================================================
   ПУБЛИЧНО ЛОГО И ИКОНА НА САЙТА
   Всеки посетител може да ги вижда.
   Промяната им остава само за super_admin.
===================================================== */

let MOS_SITE_SETTINGS_CACHE = {};

function updateSiteLogo(url) {
  if (!url) return;

  document.querySelectorAll("[data-site-logo], #site-logo, .site-logo").forEach(element => {
    if (element.tagName === "IMG") {
      element.src = url;
    } else {
      const image = element.querySelector("img");
      if (image) image.src = url;
    }
  });
}

function updateFavicon(url) {
  if (!url) return;

  let favicon = document.querySelector('link[rel="icon"]#site-favicon') ||
    document.querySelector('link[rel="icon"]');

  if (!favicon) {
    favicon = document.createElement("link");
    favicon.rel = "icon";
    document.head.appendChild(favicon);
  }

  favicon.href = url;
}

async function loadPublicSiteSettings() {
  const { data, error } = await supabaseClient
    .rpc("mos_public_branding")
    .maybeSingle();

  if (error) {
    console.warn("Настройките за публичната визия не се заредиха:", error.message);
    return;
  }

  if (!data) return;

  updateSiteLogo(data.logo_url);
  updateFavicon(data.favicon_url);

  if (data.organization_name) {
    document.querySelectorAll("[data-organization-name]").forEach(element => {
      element.textContent = data.organization_name;
    });
  }
}

/* =====================================================
   НАСТРОЙКИ НА САЙТА – АДМИНИСТРАТОРИ
===================================================== */

async function loadSiteSettings() {
  if (!canOpenSettings()) return;
  const owner = window.MOS_STATE.profile;

  const { data, error } = await supabaseClient
    .from("mos_site_settings")
    .select("*")
    .eq("id", 1)
    .maybeSingle();

  if (!canOpenSettings() || owner !== window.MOS_STATE.profile) return;
  if (error || !data) {
    syncSettingsAccess();
    showMessage($("settings-admin-status"), "Настройките не се заредиха. Провери достъпа си.");
    return;
  }

  MOS_SITE_SETTINGS_CACHE = { ...data };

  const fields = {
    "setting-org-name": "organization_name",
    "setting-description": "site_description",
    "setting-email": "contact_email",
    "setting-phone": "contact_phone",
    "setting-address": "contact_address",
    "setting-facebook": "facebook_url",
    "setting-instagram": "instagram_url",
    "setting-logo": "logo_url",
    "setting-favicon": "favicon_url"
  };

  Object.entries(fields).forEach(([elementId, field]) => {
    if ($(elementId)) $(elementId).value = data[field] || "";
  });

  if ($("setting-maintenance")) {
    $("setting-maintenance").checked = data.maintenance_mode === true;
  }

  updateSiteLogo(data.logo_url);
  updateFavicon(data.favicon_url);
  selections.get("setting-logo").set([]);
  selections.get("setting-favicon").set([]);
}

if ($("admin-settings-form")) {
  $("admin-settings-form").addEventListener("submit", async event => {
    event.preventDefault();

    if (!canOpenSettings()) {
      showMessage($("settings-admin-status"), "Настройките са достъпни само за Супер администратор и Админ Младежки дом с достъп до панела.");
      return;
    }

    const record = {
      id: 1,
      organization_name: $("setting-org-name")?.value.trim() || "",
      site_description: $("setting-description")?.value.trim() || "",
      contact_email: $("setting-email")?.value.trim() || "",
      contact_phone: $("setting-phone")?.value.trim() || "",
      contact_address: $("setting-address")?.value.trim() || "",
      facebook_url: $("setting-facebook")?.value.trim() || "",
      instagram_url: $("setting-instagram")?.value.trim() || "",
      logo_url: $("setting-logo") ? $("setting-logo").value.trim() : (MOS_SITE_SETTINGS_CACHE.logo_url || ""),
      favicon_url: $("setting-favicon") ? $("setting-favicon").value.trim() : (MOS_SITE_SETTINGS_CACHE.favicon_url || ""),
      maintenance_mode: $("setting-maintenance")?.checked === true,
      updated_by: window.MOS_STATE.user.id
    };

    const { error } = await supabaseClient
      .from("mos_site_settings")
      .update(record)
      .eq("id", 1)
      .select("id")
      .single();

    if (error) {
      showMessage($("settings-admin-status"), error.message);
      return;
    }

    if (!canOpenSettings() || window.MOS_STATE.user.id !== record.updated_by) return;
    MOS_SITE_SETTINGS_CACHE = { ...MOS_SITE_SETTINGS_CACHE, ...record };
    updateSiteLogo(record.logo_url);
    updateFavicon(record.favicon_url);
    showMessage($("settings-admin-status"), "Настройките са запазени.", true);
  });
}

/* =====================================================
   НАЧАЛНО ТАБЛО
===================================================== */

// Public website analytics: anonymous browser counts only; no page history or user identifiers.
// Cookie / local storage consent. Analytics is optional and disabled by default.
const MOS_COOKIE_KEY="mos-cookie-choice-v1";
const MOS_VISITOR_KEY="mos-visitor-stat-v1";
let mosCookieMemory=null,mosDetailState=null,mosDetailBusy=false;
function mosReadCookieChoice(){
 let value=mosCookieMemory;
 try{value=JSON.parse(localStorage.getItem(MOS_COOKIE_KEY)||"null")||value;}catch{}
 return value&&typeof value.analytics==="boolean"&&Number.isFinite(value.until)&&Date.now()<value.until?value:null;
}
function mosPrivacySignal(){
 return navigator.globalPrivacyControl===true||["1","yes"].includes(navigator.doNotTrack);
}
function mosAnalyticsAllowed(){
 return mosReadCookieChoice()?.analytics===true&&!mosPrivacySignal();
}
function mosReadVisitor(){
 try{return JSON.parse(localStorage.getItem(MOS_VISITOR_KEY)||"null");}catch{return null;}
}
async function mosForgetVisitor(token){
 if(typeof token!=="string"||!/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(token))return;
 try{await supabaseClient.rpc("mos_forget_public_visitor",{p_token:token});}catch{}
}
function mosBrowserFamily(){
 const ua=navigator.userAgent||"";
 if(/Edg|EdgiOS|EdgA/i.test(ua))return "edge";
 if(/OPR|Opera/i.test(ua))return "opera";
 if(/SamsungBrowser/i.test(ua))return "samsung";
 if(/Firefox|FxiOS/i.test(ua))return "firefox";
 if(/Chrome|CriOS|Chromium/i.test(ua))return "chrome";
 if(/Safari/i.test(ua))return "safari";
 return "other";
}
const MOS_STATS_SECTIONS=["начало","за-нас","инициативи","новини","събития","екип","галерия","контакти"];
function mosPublicSection(){
 const active=[...document.querySelectorAll(".page-view[id^='page-']")].find(e=>!e.hidden&&e.getClientRects().length);
 const key=active?.id.slice(5);
 return MOS_STATS_SECTIONS.includes(key)?key:null;
}
async function mosDetailTick(){
 if(portal!=="site"||location.origin!==MOS_CONFIG.siteUrl||/bot|crawler|spider|headless|preview/i.test(navigator.userAgent||"")||!publicVisitorEligible||window.MOS_STATE.profile?.status==="approved"||!mosAnalyticsAllowed()||document.visibilityState!=="visible"){mosDetailState=null;return;}
 const entry=mosReadVisitor(),section=mosPublicSection();
 if(!entry?.token||entry.excluded||!section){mosDetailState=null;return;}
 if(mosDetailBusy)return;
 const time=Date.now(),old=mosDetailState;
 mosDetailState={token:entry.token,section,time};
 const delta=old?.token===entry.token?Math.max(0,Math.min(30,Math.floor((time-old.time)/1000))):0;
 const prior=old?.token===entry.token&&MOS_STATS_SECTIONS.includes(old.section)?old.section:section;
 mosDetailBusy=true;
 try{
  const send=async(key,seconds)=>{
   if(!mosAnalyticsAllowed()||!publicVisitorEligible||mosReadVisitor()?.token!==entry.token)return;
   await supabaseClient.rpc("mos_record_visitor_detail",{p_token:entry.token,p_device:classifyVisitorDevice(),p_browser:mosBrowserFamily(),p_section:key,p_seconds:seconds,p_consent:true});
  };
  await send(prior,delta);
  if(prior!==section)await send(section,0);
 }catch{}finally{
  mosDetailBusy=false;
  if(!mosAnalyticsAllowed())void mosForgetVisitor(entry.token);
 }
}
function mosSetCookieChoice(analytics){
 const old=mosReadVisitor();
 mosCookieMemory={analytics:analytics===true&&!mosPrivacySignal(),until:Date.now()+180*86400000};
 try{localStorage.setItem(MOS_COOKIE_KEY,JSON.stringify(mosCookieMemory));}catch{}
 mosDetailState=null;
 if(!mosCookieMemory.analytics){
  try{localStorage.removeItem(MOS_VISITOR_KEY);}catch{}
  if(old?.token)void mosForgetVisitor(old.token);
 }else if(publicVisitorEligible){
  void recordPublicVisitor(false).then(()=>mosDetailTick());
 }
 document.getElementById("mos-cookie-banner")?.remove();
}
function mosOpenCookieBanner(settings=false){
 if(portal!=="site"||document.getElementById("mos-cookie-banner"))return;
 const styleId="mos-cookie-style";
 if(!document.getElementById(styleId)){
  const style=document.createElement("style");style.id=styleId;
  style.textContent="#mos-cookie-banner{position:fixed;z-index:2100;left:clamp(12px,3vw,40px);bottom:clamp(12px,3vw,40px);width:min(520px,calc(100vw - 24px));max-height:calc(100dvh - 24px);overflow:auto;box-sizing:border-box;padding:23px;border:1px solid #d5e0eb;border-radius:20px;box-shadow:0 12px 50px #10274733;background:#fff;color:#102747;font:14px/1.55 system-ui,sans-serif}#mos-cookie-banner h2{margin:0 0 7px;font-size:21px;line-height:1.3}#mos-cookie-banner p{margin:0 0 14px;color:#465b71}#mos-cookie-banner a{color:#145ba3;text-decoration:underline}#mos-cookie-banner .mos-cookie-actions{display:grid;grid-template-columns:1fr 1fr;gap:8px}#mos-cookie-banner button{min-height:44px;padding:10px 12px;border:1px solid #185789;border-radius:10px;background:#185789;color:white;font:600 13px/1.3 system-ui,sans-serif;cursor:pointer}#mos-cookie-banner button:hover{background:#10436f}#mos-cookie-banner button:focus-visible,#mos-cookie-banner input:focus-visible{outline:2px solid #2878c7;outline-offset:3px}#mos-cookie-banner .mos-cookie-secondary{grid-column:1/-1;background:white;color:#185789}#mos-cookie-banner .mos-cookie-options{margin:12px 0;padding:13px;border:1px solid #e1e9f1;border-radius:12px;background:#f6f9fc}#mos-cookie-banner .mos-cookie-options label{display:flex;align-items:flex-start;gap:10px;margin:8px 0;color:#102747;font-weight:600}#mos-cookie-banner input{accent-color:#185789;width:18px;height:18px;flex-shrink:0}#mos-cookie-banner small{display:block;color:#52687a;font-weight:400}#mos-cookie-banner [hidden]{display:none!important}#mos-cookie-footer{font:inherit;border:0;background:transparent;color:inherit;text-decoration:underline;cursor:pointer;padding:0;min-height:32px}@media(max-width:420px){#mos-cookie-banner{padding:16px}#mos-cookie-banner .mos-cookie-actions{grid-template-columns:1fr}}";
  document.head.append(style);
 }
 const box=document.createElement("section");box.id="mos-cookie-banner";box.setAttribute("role","region");box.setAttribute("aria-labelledby","mos-cookie-title");
 box.innerHTML='<h2 id="mos-cookie-title">Настройки за бисквитки</h2><p>Използваме необходимото локално съхранение за вход и работа на сайта. С твое съгласие отчитаме обобщена статистика за посещения, устройства, браузъри, раздели и активно време. Не използваме рекламни бисквитки.</p><p><a href="/privacy.html" target="_blank" rel="noopener noreferrer">Политика за поверителност</a></p><div class="mos-cookie-options" hidden><label><input type="checkbox" checked disabled><span>Необходими<small>Вход, сигурност и запомняне на избора.</small></span></label><label><input type="checkbox" id="mos-cookie-analytics"><span>Статистически<small>Само за посещенията на външни посетители. Няма достъп до имена, имейли или лична поща.</small></span></label><small class="mos-cookie-signal" hidden>Браузърът ти е настроен да не допуска проследяване. Статистиката остава изключена.</small></div><div class="mos-cookie-actions"><button type="button" data-choice="all">Приеми всички</button><button type="button" data-choice="necessary">Само необходимите</button><button type="button" data-choice="settings" class="mos-cookie-secondary">Настройки</button><button type="button" data-choice="save" class="mos-cookie-secondary" hidden>Запази избора</button></div>';
 const analytics=box.querySelector("#mos-cookie-analytics"),options=box.querySelector(".mos-cookie-options"),save=box.querySelector('[data-choice="save"]'),open=box.querySelector('[data-choice="settings"]');
 analytics.checked=mosAnalyticsAllowed(); analytics.disabled=mosPrivacySignal();box.querySelector(".mos-cookie-signal").hidden=!mosPrivacySignal();
 function reveal(){options.hidden=false;save.hidden=false;open.hidden=true;analytics.focus();}
 box.querySelector('[data-choice="all"]').onclick=()=>mosSetCookieChoice(true);
 box.querySelector('[data-choice="necessary"]').onclick=()=>mosSetCookieChoice(false);
 open.onclick=reveal;save.onclick=()=>mosSetCookieChoice(analytics.checked);
 document.body.append(box);if(settings)reveal();
}
function mosSetupCookies(){
 if(portal!=="site")return;
 const footer=document.querySelector("footer nav")||document.querySelector("footer");
 if(footer&&!document.getElementById("mos-cookie-footer")){
  const btn=document.createElement("button");btn.type="button";btn.id="mos-cookie-footer";btn.textContent="Настройки за бисквитки";btn.style.cssText="font:inherit;color:inherit;border:0;background:transparent;text-decoration:underline;cursor:pointer;padding:4px";btn.onclick=()=>mosOpenCookieBanner(true);footer.append(btn);
 }
 if(!mosReadCookieChoice())mosOpenCookieBanner();
 setInterval(()=>void mosDetailTick(),15000);
 window.addEventListener("hashchange",()=>void mosDetailTick());
 document.addEventListener("visibilitychange",()=>{if(document.visibilityState!=="visible")mosDetailState=null;else void mosDetailTick();});
 window.addEventListener("storage",e=>{if(e.key===MOS_COOKIE_KEY){mosCookieMemory=null;mosDetailState=null;if(!mosAnalyticsAllowed())document.getElementById("mos-cookie-banner")?.remove();else if(publicVisitorEligible)void recordPublicVisitor(false);}});
}

function classifyVisitorDevice(){
 const ua=navigator.userAgent||"";
 if(/iPad/i.test(ua)||(/Macintosh/i.test(ua)&&navigator.maxTouchPoints>1))return "ipad";
 if(/iPhone|iPod/i.test(ua))return "iphone";
 if(/Android/i.test(ua))return /Mobile/i.test(ua)?"android_phone":"android_tablet";
 if(/Windows/i.test(ua))return "windows";
 if(/Macintosh|Mac OS/i.test(ua))return "mac";
 if(/Linux|CrOS/i.test(ua))return "linux_chromeos";
 return "other";
}
async function recordPublicVisitor(approved){
 if(!approved&&!mosAnalyticsAllowed())return;
 const key=MOS_VISITOR_KEY;
 try{
  const time=Date.now(),ttl=30*24*60*60*1000;
  let previous;try{previous=JSON.parse(localStorage.getItem(key)||"null");}catch{previous=null;}
  const valid=previous&&typeof previous.token==="string"&&/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(previous.token)&&Number.isFinite(previous.last)&&previous.last<=time&&time-previous.last<ttl;
  if(approved){
   if(!valid&&!mosAnalyticsAllowed())return;
   // Remove any guest count from this browser if its approved identity is now known.
   const entry={token:valid?previous.token:crypto.randomUUID(),last:time,excluded:true};
   localStorage.setItem(key,JSON.stringify(entry));
   if(valid&&!previous.excluded){
    const {error}=await supabaseClient.rpc("mos_record_public_visitor",{p_token:entry.token,p_device:"other"});
    if(error){entry.excluded=false;delete entry.day;localStorage.setItem(key,JSON.stringify(entry));}
   }
   return;
  }
  if(portal!=="site"||location.origin!==MOS_CONFIG.siteUrl||document.visibilityState!=="visible")return;
  if(navigator.globalPrivacyControl===true||navigator.doNotTrack==="1"||navigator.doNotTrack==="yes"||/bot|crawler|spider|headless|preview/i.test(navigator.userAgent||""))return;
  if(valid&&previous.excluded)return;
  const day=new Intl.DateTimeFormat("en-CA",{timeZone:"Europe/Sofia",year:"numeric",month:"2-digit",day:"2-digit"}).format(new Date(time));
  const entry=valid?{...previous,last:time}:{token:crypto.randomUUID(),last:time};
  localStorage.setItem(key,JSON.stringify(entry));
  if(entry.day===day){void mosDetailTick();return;}
  const {data,error}=await supabaseClient.rpc("mos_record_public_visitor",{p_token:entry.token,p_device:classifyVisitorDevice()});
  if(error)return;
  if(!mosAnalyticsAllowed()){void mosForgetVisitor(entry.token);return;}
  let latest;try{latest=JSON.parse(localStorage.getItem(key)||"null");}catch{return;}
  if(latest?.token!==entry.token||latest?.excluded)return;
  latest.day=day;if(data==="excluded")latest.excluded=true;
  localStorage.setItem(key,JSON.stringify(latest));
  void mosDetailTick();
 }catch{/* Analytics must never interrupt the website or sign-in. */}
}
document.addEventListener("visibilitychange",()=>{if(publicVisitorEligible&&document.visibilityState==="visible")void recordPublicVisitor(false);});
const visitorDeviceLabels={
 iphone:"iPhone",android_phone:"Android телефон",ipad:"iPad",android_tablet:"Android таблет",
 windows:"Windows компютър",mac:"Mac",linux_chromeos:"Linux / Chromebook",other:"Други устройства"
};
function removeVisitorStatistics(){document.getElementById("mos-visitor-statistics")?.remove();}
async function mosDrawVisitorDetails(card,actor){
 const target=card.querySelector(".mos-stats-details");
 if(!target)return;
 try{
  const {data,error}=await supabaseClient.rpc("mos_get_visitor_details");
  if(!card.isConnected||window.MOS_STATE.user?.id!==actor)return;
  if(error||data?.allowed!==true){target.replaceChildren();return;}
  const labels={chrome:"Chrome",edge:"Edge",safari:"Safari",firefox:"Firefox",opera:"Opera",samsung:"Samsung Internet",other:"Други"};
  const sections={"начало":"Начало","за-нас":"За нас","инициативи":"Инициативи","новини":"Новини","събития":"Събития","екип":"Екип","галерия":"Галерия","контакти":"Контакти"};
  const fmt=new Intl.NumberFormat("bg-BG");
  const duration=s=>{const n=Math.max(0,Math.round(Number(s)||0));return n>=3600?Math.floor(n/3600)+" ч "+Math.floor(n%3600/60)+" мин":Math.floor(n/60)+" мин "+n%60+" сек";};
  target.innerHTML='<div style="border-top:1px solid #dfe8f1;margin-top:22px;padding-top:20px"><h3>Допълнителна статистика</h3><p>Последните 30 дни · само при съгласие за статистически бисквитки</p><div class="mos-stats-metrics"><div class="mos-stats-metric"><strong data-detail="visitors">–</strong><span>Браузъри със съгласие</span></div><div class="mos-stats-metric"><strong data-detail="time">–</strong><span>Общо активно време</span></div><div class="mos-stats-metric"><strong data-detail="avg">–</strong><span>Средно на браузър за ден</span></div></div><strong>Браузъри</strong><div data-detail="browsers"></div><strong style="display:block;margin-top:18px">Посетени раздели</strong><div data-detail="sections"></div><p style="margin-top:12px">Приблизителни данни за видими раздели; времето се отчита през кратки интервали. Не се показва индивидуална история.</p></div>';
  target.querySelector('[data-detail="visitors"]').textContent=fmt.format(Number(data.visitors)||0);
  target.querySelector('[data-detail="time"]').textContent=duration(data.active_seconds);
  target.querySelector('[data-detail="avg"]').textContent=duration(data.browser_days?data.active_seconds/data.browser_days:0);
  const draw=(name,rows,map,withTime)=>{
   const list=target.querySelector('[data-detail="'+name+'"]');
   if(!rows?.length){const msg=document.createElement("p");msg.textContent="Все още няма данни.";list.append(msg);return;}
   for(const row of rows){const line=document.createElement("div");line.className="mos-stats-row";line.style.gridTemplateColumns="minmax(0,1fr) auto";const label=document.createElement("span");label.textContent=map[row.key]||"Други";const val=document.createElement("span");val.className="mos-stats-value";val.textContent=fmt.format(Number(row.count)||0)+(withTime?" · "+duration(row.seconds):"");line.append(label,val);list.append(line);}
  };
  draw("browsers",data.browsers,labels,false);draw("sections",data.sections,sections,true);
 }catch{if(card.isConnected&&window.MOS_STATE.user?.id===actor)target.textContent="Допълнителната статистика временно не е достъпна.";}
}

async function loadVisitorStatistics(){
 if(portal!=="admin"||!window.MOS_ACCESS.adminPanel||window.MOS_STATE.profile?.status!=="approved"){removeVisitorStatistics();return;}
 const dashboard=document.querySelector('[data-admin-section="dashboard"]');
 if(!dashboard)return;
 const actor=window.MOS_STATE.user?.id;
 if(!actor)return;
 let card=document.getElementById("mos-visitor-statistics");
 if(!card){
  card=document.createElement("section");card.id="mos-visitor-statistics";card.setAttribute("aria-label","Статистика за посещенията");
  card.innerHTML=`<style>#mos-visitor-statistics{margin:24px 0 0;padding:24px;background:#fff;border:1px solid #dfe8f1;border-radius:20px;box-shadow:0 6px 24px #1027470a;color:#102747}
#mos-visitor-statistics .mos-stats-top{display:flex;align-items:flex-start;justify-content:space-between;gap:12px;flex-wrap:wrap}
#mos-visitor-statistics h3{margin:0 0 6px;font-size:21px;color:#102747}
#mos-visitor-statistics p{margin:0;color:#52687a;font-size:13px;line-height:1.55}
#mos-visitor-statistics .mos-stats-metrics{display:grid;grid-template-columns:repeat(auto-fit,minmax(125px,1fr));gap:12px;margin:20px 0}
#mos-visitor-statistics .mos-stats-metric{padding:16px;background:#f2f7fc;border:1px solid #e4edf5;border-radius:13px;min-width:0}
#mos-visitor-statistics .mos-stats-metric strong{display:block;font-size:29px;font-weight:750;color:#145ba3;line-height:1.2}
#mos-visitor-statistics .mos-stats-metric span{font-size:13px;font-weight:600;color:#50657b}
#mos-visitor-statistics .mos-stats-tools{display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap;margin:18px 0 8px}
#mos-visitor-statistics select,#mos-visitor-statistics button{font:600 13px system-ui,sans-serif;background:#eff5fb;color:#102747;border:1px solid #d8e5f0;padding:9px 12px;border-radius:9px;cursor:pointer;min-height:40px}
#mos-visitor-statistics button:disabled{opacity:.55;cursor:default}
#mos-visitor-statistics .mos-stats-row{display:grid;grid-template-columns:minmax(0,1.3fr) minmax(70px,1fr) 82px;gap:12px;align-items:center;padding:11px 0;border-bottom:1px solid #edf2f6;font-size:13px}
#mos-visitor-statistics .mos-stats-track{height:8px;background:#e8eff6;border-radius:99px;overflow:hidden}
#mos-visitor-statistics .mos-stats-fill{height:100%;border-radius:99px;background:#2878c7;min-width:0}
#mos-visitor-statistics .mos-stats-value{text-align:right;font-weight:600;white-space:nowrap;font-variant-numeric:tabular-nums}
#mos-visitor-statistics .mos-stats-footer{margin-top:16px;color:#65798c;font-size:12px}
@media(max-width:600px){#mos-visitor-statistics{padding:15px}#mos-visitor-statistics .mos-stats-metrics{grid-template-columns:repeat(3,minmax(0,1fr));gap:7px}#mos-visitor-statistics .mos-stats-metric{padding:10px}#mos-visitor-statistics .mos-stats-metric strong{font-size:23px}#mos-visitor-statistics .mos-stats-metric span{font-size:11px}#mos-visitor-statistics .mos-stats-row{gap:7px;grid-template-columns:minmax(0,1.2fr) minmax(40px,1fr) 68px;font-size:12px}}</style>
<div class="mos-stats-top"><div><h3>Посетители на сайта</h3><p>Външни посетители · без одобрените потребители</p></div><button type="button" class="mos-stats-refresh">Обнови</button></div>
<div class="mos-stats-metrics"><div class="mos-stats-metric"><strong data-visitor-count="today">–</strong><span>Днес</span></div><div class="mos-stats-metric"><strong data-visitor-count="last7">–</strong><span>7 дни</span></div><div class="mos-stats-metric"><strong data-visitor-count="last30">–</strong><span>30 дни</span></div></div>
<div class="mos-stats-tools"><strong>Устройства</strong><select class="mos-stats-period" aria-label="Период за устройства"><option value="today">Днес</option><option value="last7">Последните 7 дни</option><option value="last30" selected>Последните 30 дни</option></select></div>
<div class="mos-stats-devices"></div><p class="mos-stats-footer" role="status">Зареждане…</p>
<p style="margin-top:8px;font-size:12px">Приблизителен брой различни браузъри, а не идентифицирани хора. Новите посещения се отчитат само при съгласие за статистически бисквитки. Възможно е да има по-стари данни отпреди въвеждането на избора.</p><div class="mos-stats-details"></div>`;
  dashboard.append(card);
 }
 const refresh=card.querySelector(".mos-stats-refresh"),period=card.querySelector(".mos-stats-period"),devices=card.querySelector(".mos-stats-devices"),note=card.querySelector(".mos-stats-footer");
 const fmt=new Intl.NumberFormat("bg-BG");
 const render=(data)=>{
  if(!card.isConnected||window.MOS_STATE.user?.id!==actor)return;
  for(const el of card.querySelectorAll("[data-visitor-count]"))el.textContent=fmt.format(Number(data[el.dataset.visitorCount])||0);
  devices.replaceChildren();
  const total=Number(data[period.value])||0;
  const grouped=(data.devices||[]).map(d=>({label:visitorDeviceLabels[d.key]||visitorDeviceLabels.other,count:Number(d[period.value])||0})).filter(d=>d.count>0).sort((a,b)=>b.count-a.count);
  if(!grouped.length){const empty=document.createElement("p");empty.textContent="Все още няма отчетени външни посетители за този период.";devices.append(empty);}
  for(const d of grouped){
   const ratio=total?Math.round(d.count/total*100):0;
   const row=document.createElement("div");row.className="mos-stats-row";
   const name=document.createElement("span");name.textContent=d.label;
   const track=document.createElement("div");track.className="mos-stats-track";track.setAttribute("aria-hidden","true");
   const fill=document.createElement("div");fill.className="mos-stats-fill";fill.style.width=Math.max(0,Math.min(100,ratio))+"%";track.append(fill);
   const count=document.createElement("span");count.className="mos-stats-value";count.textContent=fmt.format(d.count)+" · "+ratio+"%";
   row.append(name,track,count);devices.append(row);
  }
  note.textContent="Обновена статистика · "+new Date().toLocaleTimeString("bg-BG",{hour:"2-digit",minute:"2-digit",timeZone:"Europe/Sofia"});
 };
 refresh.onclick=()=>void loadVisitorStatistics();
 if(refresh.disabled)return;
 refresh.disabled=true;note.textContent="Зареждане…";
 try{
  const {data,error}=await supabaseClient.rpc("mos_get_visitor_stats");
  if(!card.isConnected||window.MOS_STATE.user?.id!==actor)return;
  if(error)throw error;
  if(data?.allowed!==true){card.remove();return;}
  period.onchange=()=>render(data);
  render(data);
  void mosDrawVisitorDetails(card,actor);
 }catch{if(card.isConnected&&window.MOS_STATE.user?.id===actor)note.textContent="Статистиката не се зареди. Опитай „Обнови“.";}
 finally{refresh.disabled=false;}
}

async function loadDashboard() {
  if (portal!=="admin" || !window.MOS_ACCESS.adminPanel) return;

  const tasks = [loadVisitorStatistics()];
  if(isSuperAdmin())tasks.push(loadAdminDelegationCard());
  if(isFullAdmin())tasks.push(mosLoadMailboxManager());else document.getElementById('mos-mailbox-manager')?.remove();

  if(canDocs())tasks.push(loadDocs());
  if(canMedia("initiatives"))tasks.push(loadInitiatives(true));
  if (canAssignRoles()) {
    tasks.push(loadMembers());
    tasks.push(loadMemberApprovalList());
  }

  if (hasPermission("can_manage_news")) {
    tasks.push(loadAdminNews());
  }

  if (hasPermission("can_manage_events")) {
    tasks.push(loadAdminEvents());
  }

  if (canMedia("gallery")) {
    tasks.push(loadGallery(true));
  }

  if (hasPermission("can_manage_team") || hasPermission("can_manage_members")) {
    tasks.push(loadTeamAdmin());
  }

  if (hasPermission("can_view_notifications")) {
    tasks.push(loadNotifications());
  }

  if (hasPermission("can_view_audit_log")) {
    tasks.push(loadAuditLog());
  }

  if (canOpenSettings()) {
    tasks.push(loadSiteSettings());
  }

  const [members, pending, news, events] = await Promise.all([
    supabaseClient.from("profiles").select("id", { count: "exact", head: true }).eq("status", "approved"),
    hasPermission("can_view_registrations") ? supabaseClient.from("profiles").select("id", { count: "exact", head: true }).eq("status", "pending") : null,
    supabaseClient.from("mos_posts").select("id", { count: "exact", head: true }),
    supabaseClient.from("mos_events").select("id", { count: "exact", head: true })
  ]);

  if ($("stat-members")) $("stat-members").textContent = members.count ?? "–";
  if (pending && hasPermission("can_view_registrations") && $("stat-pending")) $("stat-pending").textContent = pending.count ?? "–";
  if ($("stat-news")) $("stat-news").textContent = news.count ?? "–";
  if ($("stat-events")) $("stat-events").textContent = events.count ?? "–";

  await Promise.all(tasks);
}

/* =====================================================
   ЗАРЕЖДАНЕ НА СЕСИЯТА
===================================================== */

async function checkExistingSession() {
  showLoggedOutMenu();
  if (portal !== "site") $("login-nav-link").hidden = true;
  if(googleReply)return finishGoogle();
  const {data,error} = await supabaseClient.auth.getSession();
  sessionReady = true;
  if (!error && data.session) {
    await handleAuthenticatedUser(data.session.user);
    return;
  }
  window.MOS_STATE.loading = false;
  if (!error && !data.session) {publicVisitorEligible=true;void recordPublicVisitor(false);}
  if (portal === "google") return startGoogle();
  if (privateTab || returningFromGoogle || oauthFailure) {
    returningFromGoogle = false;
    showPortalGate(privateTab ? "Влез с Google, за да продължиш." : "Входът не завърши. Опитай отново.",true);
  }
}

/* =====================================================
   СТАРТ
===================================================== */

// Медия за публичния сайт
const mediaBucket = supabaseClient.storage.from("mos-media"); // legacy backup and old links only
const R2_MEDIA_ORIGIN = "https://mos-sliven-media.slavov650712.workers.dev";
function r2MediaUrl(path){return R2_MEDIA_ORIGIN+"/media/"+path.split("/").map(encodeURIComponent).join("/");}
async function uploadR2Media(path,file){
  const {data,error}=await supabaseClient.auth.getSession();
  if(error||!data?.session?.access_token)throw Error("Влез отново, за да качиш файл.");
  const response=await fetch(R2_MEDIA_ORIGIN+"/upload/"+path.split("/").map(encodeURIComponent).join("/"),{method:"PUT",headers:{"Authorization":"Bearer "+data.session.access_token,"Content-Type":file.type},body:file});
  if(!response.ok){const result=await response.json().catch(()=>({}));throw Error(result.message||"Качването в Cloudflare R2 не е успешно ("+response.status+").");}
  void mosRefreshStorage();return r2MediaUrl(path);
}
const selections = new Map();
const formats = {
  "image/jpeg":"jpg", "image/png":"png", "image/webp":"webp",
  "image/gif":"gif", "image/avif":"avif", "video/mp4":"mp4", "video/webm":"webm"
};
const folders = {news:"Новини",events:"Събития",gallery:"Галерия",team:"Екип",branding:"Лого и иконка",initiatives:"Инициативи"};
function canMedia(folder) {
  if(portal==="editor")return restrictedEditorAllowed()&&restrictedEditorPage()===folder;
  if (folder === "branding") return canOpenSettings();
  const p = window.MOS_STATE.profile;
  return !!(window.MOS_ACCESS.adminPanel && p?.status === "approved" &&
    (isFullAdmin() || (p.role === "admin" && ["mos","youth"].includes(p.admin_unit) && hasPermission("can_manage_"+folder))));
}
function mediaNode(tag, text) {
  const el=document.createElement(tag);
  if(text!=null) el.textContent=text;
  return el;
}
function mediaButton(text, action) {
  const b=mediaNode("button",text);
  b.className="admin-action";
  b.type="button";
  b.onclick=action;
  return b;
}
function mediaList(items) {
  return (Array.isArray(items)?items:[]).map(x=>typeof x==="string"?{url:x}:x).filter(x=>x?.url);
}
function displayFile(file, title, preview=false) {
  const video=file.type?.startsWith("video/") || /\.(mp4|webm|mov)([?#]|$)/i.test(file.url);
  const el=mediaNode(video?"video":"img");
  if(video) { el.controls=true; el.preload="metadata"; el.playsInline=true; }
  else { el.alt=title||file.name||"Снимка"; el.loading="lazy"; }
  el.style.cssText="max-width:100%;object-fit:contain";
  el.onerror=()=>el.replaceWith(preview?mediaNode("small","Файлът не е достъпен"):document.createTextNode(""));
  if(/^https:\/\//i.test(file.url)||/^data:image\/(webp|jpeg|png|gif|avif);base64,/i.test(file.url)) el.src=file.url;
  else el.hidden=true;
  return el;
}
function showArticleFiles(article,item) {
  const files=mediaList(item.media_urls);
  if(item.image_url) files.unshift({url:item.image_url});
  const unique=new Map(files.map(f=>[f.url,f]));
  if(!unique.size)return;
  const grid=mediaNode("div");
  grid.className="public-media-grid";
  for(const f of unique.values())grid.append(displayFile(f,item.title));
  article.prepend(grid);
}
function chooseMedia(folder, imagesOnly, add) {
  if(!canMedia(folder)){alert("Нямаш достъп до медия за този раздел.");return;}
  const d=mediaNode("dialog");
  d.style.cssText="margin:auto;width:min(760px,94vw);max-height:85vh;border:0;border-radius:16px;padding:22px;color:#102747";
  const heading=mediaNode("h3","Избор от хранилището");
  const grid=mediaNode("div"),nav=mediaNode("div");
  grid.className="public-media-grid";
  d.append(heading,mediaButton("Затвори",()=>d.close()),nav,grid);
  document.body.append(d);
  d.onclose=()=>d.remove();
  d.showModal();
  let current=0;
  async function list(path=folder,offset=0){
    const n=++current;
    nav.replaceChildren();
    for(const [key,label] of Object.entries(folders)){
      if(!canMedia(key))continue;
      const btn=mediaButton(label,()=>list(key));
      btn.disabled=key===path;
      nav.append(btn);
    }
    grid.textContent="Зареждане…";
    try{
      const {data,error}=await supabaseClient.rpc("mos_r2_file_index",{area:path,page_start:offset});
      if(error)throw error;
      if(n!==current||!d.open||!canMedia(folder)||!canMedia(path))return;
      grid.replaceChildren();
      for(const row of data.slice(0,60)){
        const full=row.path,ext=full.split(".").pop().toLowerCase();
        const type=Object.hasOwn(formats,row.mime)?row.mime:Object.keys(formats).find(t=>formats[t]===ext||(ext==="jpeg"&&t==="image/jpeg"));
        if(!type||(imagesOnly&&!type.startsWith("image/")))continue;
        const file={path:full,name:full.split("/").pop(),type,url:row.provider==="r2"?r2MediaUrl(full):mediaBucket.getPublicUrl(full).data.publicUrl};
        const tile=mediaNode("div");
        tile.append(displayFile(file,file.name,true),mediaNode("p",[row.author,new Date(row.uploaded).toLocaleDateString("bg-BG")].filter(Boolean).join(" · ")),mediaButton("Избери",()=>{
          if(canMedia(folder)&&canMedia(path))add(file);
          d.close();
        }));
        grid.append(tile);
      }
      if(!grid.childElementCount)grid.textContent="Няма подходящи файлове в този раздел.";
      if(offset)nav.append(mediaButton("Предишни",()=>list(path,offset-60)));
      if(data.length>60)nav.append(mediaButton("Следващи",()=>list(path,offset+60)));
    }catch(e){if(n===current)grid.textContent="Грешка при зареждане. "+e.message;}
  }
  list();
}
function mediaControl(key,folder,single=false) {
  const input=$(key+(single?"-file":"-media"));
  if(!input)return;
  const field=single?$(key):null;
  const preview=$(key+(single?"-preview":"-media-preview"));
  const form=input.form, status=mediaNode("p");
  status.setAttribute("role","status");
  const types=Object.keys(formats).filter(t=>!single||t.startsWith("image/"));
  input.accept=types.join(",");
  input.required=false;
  let attached=[],busy=false;
  function paint(){
    preview.replaceChildren();
    const files=field?(field.value?[{url:field.value}]:[]):attached;
    files.forEach((f,i)=>{
      const tile=mediaNode("div");
      tile.style.overflowWrap="anywhere";
      tile.append(displayFile(f,f.name,true),mediaNode("small",f.name||""),mediaButton("Откачи",()=>{
        if(field)field.value="";
        else attached.splice(i,1);
        paint();
      }));
      preview.append(tile);
    });
  }
  function add(file){
    if(field)field.value=file.url;
    else if(!attached.some(f=>f.url===file.url))attached.push(file);
    paint();
    status.textContent="Избрано. Запази формуляра, за да приложиш промяната.";
  }
  selections.set(key,{get:()=>attached,set:files=>{input.value="";attached=mediaList(files);status.textContent="";paint();}});
  field?.addEventListener("change",paint);
  form.addEventListener("reset",()=>selections.get(key).set([]));
  const pick=mediaButton("Избери от хранилището",()=>chooseMedia(folder,single,add));
  const upload=mediaButton("Качи",async()=>{
    if(busy||!canMedia(folder)){status.textContent="Нямаш разрешение за качване.";return;}
    const files=Array.from(input.files);
    if(!files.length){status.textContent="Първо избери файл от устройството.";return;}
    if(files.some(f=>!types.includes(f.type)||!f.size||f.size>50*1024*1024)){
      status.textContent="Избери поддържан, непразен файл до 50 MB.";return;
    }
    busy=true;
    input.disabled=upload.disabled=pick.disabled=true;
    const owner=window.MOS_STATE.user.id;
    const member=$("team-user-select")?.value;
    try{
      for(const [i,f] of files.entries()){
        if(!canMedia(folder)||owner!==window.MOS_STATE.user?.id)throw Error("Променен достъп.");
        status.textContent="Качване "+(i+1)+" от "+files.length+"…";
        const path=folder+"/"+owner+"/"+crypto.randomUUID()+"."+formats[f.type];
        const mediaUrl=await uploadR2Media(path,f);
        if(owner!==window.MOS_STATE.user?.id || (folder==="team"&&member!==$("team-user-select").value))throw Error("Изборът е променен. Файлът е в хранилището.");
        add({name:f.name,path,type:f.type,url:mediaUrl});
      }
    }catch(e){status.textContent="Качването спря. "+e.message;}
    finally{busy=false;input.value="";input.disabled=upload.disabled=pick.disabled=false;}
  });
  const actions=mediaNode("div");
  actions.style.cssText="display:flex;flex-wrap:wrap;gap:8px";
  actions.append(upload,pick);
  preview.before(mediaNode("small","Cloudflare R2 · до 50 MB на файл. След качване всеки с линка може да отвори файла, дори при чернова."),actions,status);
  form.addEventListener("submit",e=>{
    if(busy||input.files.length||!canMedia(folder)){
      e.preventDefault();e.stopImmediatePropagation();
      status.textContent=busy?"Изчакай качването.":input.files.length?"Натисни „Качи“ преди запис.":"Нямаш разрешение за промяна.";
    }
  },true);
}
async function loadGallery(admin=false) {
  if(admin&&!canMedia("gallery"))return;
  const target=$(admin?"admin-gallery-list":"gallery-list");
  if(!target)return;
  let query=supabaseClient.from("mos_gallery").select("id,title,description,media_urls,published").order("created_at",{ascending:false});
  if(!admin)query=query.eq("published",true);
  const {data,error}=await query;
  target.replaceChildren();
  if(error||!data?.length){target.textContent=error?"Галерията не се зареди.":"Все още няма албуми.";return;}
  target.classList.remove("empty-state","admin-empty");
  for(const album of data){
    const card=mediaNode("article");
    card.append(mediaNode("h3",album.title),mediaNode("p",album.description));
    showArticleFiles(card,album);
    creditLine(card,"mos_gallery",album.id);
    if(admin)card.append(mediaNode("p",album.published?"Публикуван":"Чернова"),mediaButton("Редактирай",()=>{
      $("gallery-title").value=album.title;
      $("gallery-description").value=album.description||"";
      $("gallery-published").checked=album.published;
      $("admin-gallery-form").dataset.editId=album.id;
      selections.get("gallery").set(album.media_urls);
      $("gallery-title").focus();
    }));
    target.append(card);
  }
}
function setupMedia() {
  mediaControl("news","news");
  mediaControl("event","events");
  mediaControl("gallery","gallery");
  mediaControl("team-avatar","team",true);
  mediaControl("setting-logo","branding",true);
  mediaControl("setting-favicon","branding",true);
  const form=$("admin-gallery-form"),status=$("gallery-admin-status");
  form?.addEventListener("submit",async e=>{
    e.preventDefault();
    if(!canMedia("gallery"))return;
    const record={title:$("gallery-title").value.trim(),description:$("gallery-description").value.trim(),published:$("gallery-published").checked,media_urls:selections.get("gallery").get()};
    if(!record.title||!record.media_urls.length)return showMessage(status,"Добави заглавие и поне един файл.");
    const id=form.dataset.editId;
    const table=supabaseClient.from("mos_gallery");
    const save=id?table.update(record).eq("id",id):table.insert({...record,created_by:window.MOS_STATE.user.id});
    const {error}=await save.select("id").single();
    if(error)return showMessage(status,error.message);
    await refreshCredits();
    form.reset();
    delete form.dataset.editId;
    showMessage(status,"Албумът е запазен.",true);
    await Promise.all([loadGallery(),loadGallery(true)]);
  });
}

async function loadDirectory(){
  const target=$("team-list");
  if(!target)return;
  const {data,error}=await supabaseClient.rpc("mos_directory");
  if(error){target.textContent="Екипът не се зареди.";return;}
  if(!data?.length)return;
  target.className="mos-directory";target.replaceChildren();
  for(const person of data){
    const card=mediaNode("article");
    if(person.photo)card.append(displayFile({url:person.photo},person.display_name));
    card.append(mediaNode("h3",person.display_name||"Член на МОС"),mediaNode("strong",person.position_name||""),mediaNode("p",person.biography||""));
    target.append(card);
  }
}
async function loadInitiatives(admin=false){
  const target=$(admin?"admin-initiative-list":"initiatives-list");
  if(!target || (admin&&!canMedia("initiatives")))return;
  let query=supabaseClient.from("mos_initiatives").select("id,title,description,content,media_urls,image_url,published").order("display_order").order("created_at",{ascending:false});
  if(!admin)query=query.eq("published",true);
  const {data,error}=await query;
  if(admin&&!canMedia("initiatives"))return;
  target.replaceChildren();
  if(error||!data?.length){target.textContent=error?"Инициативите не се заредиха.":"Все още няма инициативи.";return;}
  for(const item of data){
    const card=mediaNode("article");
    card.append(mediaNode("h3",item.title),mediaNode("p",item.description||""));
    if(item.content)card.append(mediaNode("p",item.content));
    showArticleFiles(card,item);
    creditLine(card,"mos_initiatives",item.id);
    if(admin)card.append(mediaNode("small",item.published?"Публикувана":"Чернова"),mediaButton("Редактирай",()=>{
      const f=$("initiative-form");f.dataset.editId=item.id;
      for(const field of ["title","description","content"])f.elements.namedItem(field).value=item[field]||"";
      f.elements.namedItem("published").checked=!!item.published;
      selections.get("initiative").set(item.media_urls);
      f.elements.namedItem("title").focus();
    }));
    target.append(card);
  }
}
function setupInitiatives(){
  const pane=document.querySelector('[data-admin-section="initiatives"]');
  if(!pane)return;
  pane.innerHTML='<h2>Инициативи и проекти</h2><form class="admin-form" id="initiative-form"><label>Заглавие<input name="title" required maxlength="200"></label><label>Кратко описание<textarea name="description"></textarea></label><label>Съдържание<textarea name="content" rows="5"></textarea></label><label>Снимки и видео<input type="file" id="initiative-media" multiple></label><div id="initiative-media-preview" class="public-media-grid"></div><label><input type="checkbox" name="published"> Публикувана</label><button class="admin-action" type="submit">Запази инициативата</button><button type="reset" class="admin-action">Нова инициатива</button></form><p id="initiative-status" role="status"></p><div id="admin-initiative-list" class="admin-list"></div>';
  mediaControl("initiative","initiatives");
  const f=$("initiative-form"),msg=$("initiative-status");
  f.addEventListener("reset",()=>{delete f.dataset.editId;selections.get("initiative").set([]);msg.textContent=""});
  f.onsubmit=async e=>{
    e.preventDefault();
    if(!canMedia("initiatives"))return;
    const values=new FormData(f),record={title:values.get("title").trim(),description:values.get("description").trim(),content:values.get("content").trim(),published:values.has("published"),media_urls:selections.get("initiative").get()};
    if(!record.title){msg.textContent="Въведи заглавие.";return;}
    const table=supabaseClient.from("mos_initiatives"),id=f.dataset.editId;
    const save=id?table.update(record).eq("id",id):table.insert({...record,created_by:window.MOS_STATE.user.id});
    const btn=f.querySelector("[type=submit]");btn.disabled=true;
    try{
      const {error}=await save.select("id").single();
      if(error)throw error;
      f.reset();msg.textContent=record.published?"Инициативата е публикувана.":"Черновата е запазена.";
      await refreshCredits();await loadInitiatives(true);
    }catch(err){msg.textContent="Неуспешен запис. "+err.message}finally{btn.disabled=false}
  };
}
const docStore=supabaseClient.storage.from("mos-documents");
const canDocs=()=>canMedia("documents");
let docsRevision=0;
async function loadDocs(offset=0){
  const list=$("docs-list"),ticket=++docsRevision;
  if(!list||!canDocs())return;
  list.textContent="Зареждане…";
  const {data,error}=await supabaseClient.rpc("mos_file_index",{area:"documents",page_start:offset});
  if(ticket!==docsRevision||!canDocs())return;
  list.replaceChildren();
  if(error){list.textContent="Списъкът не се зареди. "+error.message;return;}
  if(!data.length)list.textContent="Няма качени документи.";
  for(const file of data.slice(0,60)){
    let name=file.path.split("/").pop().slice(37);
    try{name=decodeURIComponent(name.replaceAll("_","%"))}catch{}
    const row=mediaNode("article");
    row.append(mediaNode("strong",name),mediaNode("p",[file.author,new Date(file.uploaded).toLocaleDateString("bg-BG"),Math.ceil(file.bytes/1024)+" KB"].filter(Boolean).join(" · ")),mediaButton("Изтегли",async()=>{
      if(!canDocs())return;
      const {data,error}=await docStore.download(file.path);
      if(!canDocs()||ticket!==docsRevision)return;
      if(error){$("docs-msg").textContent="Файлът не се изтегли. "+error.message;return;}
      const a=mediaNode("a");a.href=URL.createObjectURL(data);a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(a.href),60000);
    }));
    list.append(row);
  }
  if(offset)list.append(mediaButton("Предишни",()=>loadDocs(offset-60)));
  if(data.length>60)list.append(mediaButton("Следващи",()=>loadDocs(offset+60)));
}
function setupDocs(){
  const pane=document.querySelector('[data-admin-section="documents"]');
  if(!pane)return;
  pane.innerHTML='<h2>Вътрешни документи</h2><p class="admin-note">Виждат ги само администратори с право за документи. Качвай PDF, DOCX, XLSX, PPTX, TXT, CSV, ODT или ODS до 50 MB.</p><form class="admin-form" id="docs-form"><label>Избери документ<input type="file" required id="docs-input" accept=".pdf,.docx,.xlsx,.pptx,.txt,.csv,.odt,.ods"></label><button class="admin-action">Качи документ</button></form><p id="docs-msg" role="status"></p><div id="docs-list" class="admin-list"></div>';
  const form=$("docs-form"),msg=$("docs-msg"),btn=form.querySelector("button");
  form.onsubmit=async e=>{
    e.preventDefault();
    if(!canDocs()||btn.disabled)return;
    const file=$("docs-input").files[0];
    if(!file?.size||file.size>52428800||!/[.](pdf|docx|xlsx|pptx|txt|csv|odt|ods)$/i.test(file.name)){msg.textContent="Избери поддържан документ до 50 MB.";return;}
    const owner=window.MOS_STATE.user.id;
    const safe=encodeURIComponent(file.name.replace(/[.]{2,}/g,".")).replaceAll("_","%5F").replaceAll("%","_");
    if(safe.length>800){msg.textContent="Съкрати името на документа.";return;}
    btn.disabled=true;msg.textContent="Качване…";
    try{
      const {error}=await docStore.upload(owner+"/"+crypto.randomUUID()+"-"+safe,file,{upsert:false,contentType:"application/octet-stream"});
      if(error)throw error;
      if(owner!==window.MOS_STATE.user?.id||!canDocs())return;
      form.reset();msg.textContent="Документът е качен.";await loadDocs();
    }catch(err){msg.textContent="Качването не успя. "+err.message}finally{btn.disabled=false}
  };
  document.querySelector('[data-admin-tab="dashboard"]')?.addEventListener("click",()=>void loadVisitorStatistics());
  document.querySelector('[data-admin-tab="documents"]')?.addEventListener("click",()=>loadDocs());
}
syncSettingsAccess();
setupPortals();
mosSetupCookies();
if(portal==="editor"){
  setupMedia();setupInitiatives();
  $("team-phone")?.closest("label")?.setAttribute("hidden","");
  $("team-admin-status")?.after(Object.assign(mediaNode("div"),{id:"admin-team-list",className:"admin-list"}));
  $("admin-event-form")?.addEventListener("reset",()=>{delete $("event-date").dataset.original;delete $("event-end-date").dataset.original;});
}
if (portal === "admin") {
  setupRoles();
  setupAdminProfileView();
  setupRoleCatalogManager();
  setupMemberHub();
  setupPostAdminSection();
  syncMemberAccess();
  setupMedia();
  setupInitiatives();
  setupDocs();
  $("event-date")?.closest("label")?.after(mediaNode("small","Началният и крайният час са по българско време."));
  $("admin-event-form")?.addEventListener("reset",()=>{delete $("event-date").dataset.original;delete $("event-end-date").dataset.original;});
  $("team-admin-status")?.after(Object.assign(mediaNode("div"),{id:"admin-team-list",className:"admin-list"}));
  $("setting-email")?.closest("label")?.after(mediaNode("small","На сайта се показва само контакт с адрес @mossliven.com."));
  document.querySelector('[data-admin-tab="notifications"]')?.addEventListener("click",loadNotifications);
  document.querySelector('[data-admin-tab="audit"]')?.addEventListener("click",()=>void loadAuditLog());
  $("team-visible")?.closest("label")?.after(mediaNode("small","На сайта се показват името, позицията, снимката и биографията. Телефонът остава скрит."));
  document.querySelector('[data-admin-tab="registrations"]')?.addEventListener("click",loadMemberApprovalList);
  document.querySelector('[data-admin-tab="members"]')?.addEventListener("click",()=>{void loadMembers();if(hasPermission("can_view_registrations"))void loadMemberApprovalList();});
}
const extraStyles=mediaNode("style");
extraStyles.textContent=`
.mos-directory{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,240px),1fr));gap:22px;margin:32px auto;max-width:1080px}
.mos-directory article,#initiatives-list article{padding:24px;border:1px solid #e6edf3;border-radius:20px;background:white;margin-bottom:16px;overflow-wrap:anywhere}
.mos-directory img{width:125px;height:125px;border-radius:50%;object-fit:cover!important}
#initiative-form,#docs-form{display:grid;gap:14px}
#initiative-form label,#docs-form label{display:grid;gap:6px;min-width:0}
#initiative-form input:not([type=checkbox]),#docs-input,#initiative-form textarea{padding:12px;width:100%;border:1px solid #cad6e4;border-radius:10px;font:inherit}
#initiative-form label:has(input[type=checkbox]){display:flex;align-items:center}
.admin-section,.admin-layout>*,.admin-section form>*{min-width:0;overflow-wrap:anywhere}
.admin-section article,dialog .admin-action{margin:5px}
.admin-section input,.admin-section textarea,.admin-section select,.public-media-grid video{max-width:100%}
#news-list details,#initiatives-list article p{white-space:pre-line}
#news-list summary{cursor:pointer;font-weight:700;color:#176ba7}
@media(max-width:760px){
.header{height:auto;flex-wrap:wrap;gap:9px;padding:12px;position:relative}
.navigation{display:flex;order:5;flex:1 0 100%;max-width:100%;overflow-x:auto;gap:15px;flex-wrap:nowrap;padding:9px 0}
.navigation a{white-space:nowrap;flex-shrink:0}
.admin-layout{display:block!important;max-width:100%}
.admin-sidebar{position:static!important;display:flex!important;overflow-x:auto;flex-flow:row nowrap!important;gap:8px;margin-bottom:18px;max-width:100%}
.admin-sidebar button{width:auto;white-space:nowrap;flex-shrink:0}
.admin-section form,.admin-section .admin-form-grid,.admin-section .form-grid{grid-template-columns:minmax(0,1fr)!important}
.admin-section input,.admin-section textarea,.admin-section select{font-size:16px}
.admin-section,.admin-layout>*,.admin-section form{padding:12px}
.admin-section button,.navigation a{min-height:40px}
dialog{max-width:95vw}
}`;
document.head.append(extraStyles);
mosSetupResponsiveHeader();
if(portal!=="site"){
  const robots=document.createElement("meta");robots.name="robots";robots.content="noindex,nofollow";document.head.append(robots);
}else{
  const contact=$("public-contact-link");
  if(contact)contact.hidden=true;
  supabaseClient.rpc("mos_contact_info").maybeSingle().then(({data})=>{
    if(!contact)return;
    const email=data?.email?.trim();
    if(/^[^\s?&#]+@[^\s?&#]+\.[^\s?&#]+$/.test(email)){
      contact.href="mailto:"+email;contact.hidden=false;
    }else contact.after(mediaNode("p","Предстои да добавим адрес за връзка."));
    if(data?.description)document.querySelector('meta[name="description"]')?.setAttribute("content",data.description);
    for(const [key,host] of [["facebook","facebook.com"],["instagram","instagram.com"]]){
      try{
        const u=new URL(data[key]);
        if(u.protocol!=="https:"||!(u.hostname===host||u.hostname.endsWith("."+host)))continue;
        const a=mediaNode("a",key==="facebook"?"Facebook":"Instagram");
        a.href=u.href;a.target="_blank";a.rel="noopener noreferrer";a.className="button button-outline";contact.after(a);
      }catch{}
    }
  });
  const title=()=>{const name=[...document.querySelectorAll(".navigation a")].find(a=>a.hash===location.hash)?.textContent;document.title=(name&&name!=="Начало"?name+" | ":"")+"МОС – Сливен | Младежки общински съвет"};
  window.addEventListener("hashchange",title);title();
}
loadPublicSiteSettings();
if(portal==="site")void loadPublicPageCopy();
checkExistingSession();
if (portal === 'site') {
  loadDirectory();
  loadInitiatives();
  loadNews();
  loadEvents();
  loadGallery();
}



// Retire only the old mail notification worker, leaving other site workers untouched.
if("serviceWorker" in navigator){
 void navigator.serviceWorker.getRegistrations().then(async registrations=>{
  for(const registration of registrations){
   const worker=registration.active||registration.waiting||registration.installing;
   if(!worker||new URL(worker.scriptURL).pathname!=="/mail-push-sw.js")continue;
   try{const sub=await registration.pushManager?.getSubscription();if(sub)await sub.unsubscribe();}catch{}
   await registration.unregister();
  }
 }).catch(()=>{});
}

// MOS site lock: server-verified status and dashboard control.
(() => {
 const db=window.MOS_DB;
 if(!db) return;
 const googlePortal=new URLSearchParams(location.search).get('portal')==='google';
 let blocked=false, busy=false, changing=false, last=null;
 const gate=document.createElement('dialog');
 gate.id='mos-site-lock-gate';
 gate.style.cssText='position:fixed;inset:0;width:100%;height:100%;max-width:none;max-height:none;margin:0;border:0;padding:24px;background:#f3f7fb;color:#102747;box-sizing:border-box;overflow:auto';
 gate.innerHTML='<div style="min-height:75vh;display:grid;place-items:center"><section style="width:min(100%,520px);box-sizing:border-box;background:white;border:1px solid #dfe8f1;border-radius:20px;padding:32px;text-align:center;box-shadow:0 12px 40px #10274716"><h2 style="margin:0 0 16px">МОС – Сливен</h2><h1 id="mos-lock-heading" style="font-size:clamp(24px,5vw,36px)">Проверяваме достъпа…</h1><p id="mos-lock-note" style="margin:18px 0;line-height:1.6"></p><a id="mos-lock-login" class="button button-primary" href="/?portal=google" target="_blank" rel="noopener" style="display:inline-flex;align-items:center;justify-content:center;gap:12px;background:#fff;color:#27323d;border:1px solid #d5dce2;padding:13px 24px;border-radius:12px;text-decoration:none;font-weight:700;box-shadow:0 3px 12px #1027470d"><svg aria-hidden="true" focusable="false" width="20" height="20" viewBox="0 0 48 48" xmlns="http://www.w3.org/2000/svg"><path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.73 17.74 9.5 24 9.5z"/><path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.27 5.48-4.81 7.18l7.73 6C44.38 38.02 46.98 31.87 46.98 24.55z"/><path fill="#FBBC05" d="M10.53 28.59a14.41 14.41 0 0 1 0-9.18L2.56 13.22a24.05 24.05 0 0 0 0 21.56z"/><path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.9-5.8l-7.73-6C30.02 37.65 27.24 38.5 24 38.5c-6.26 0-11.57-4.23-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"/></svg><span>Вход с Google</span></a></section></div>';
 gate.addEventListener('cancel',e=>e.preventDefault());
 document.body.append(gate);
 function showGate(locked, message){
  if(googlePortal)return;
  blocked=locked;
  gate.querySelector('#mos-lock-heading').textContent=locked?'Сайтът е временно затворен':'Проверяваме достъпа…';
  gate.querySelector('#mos-lock-note').textContent=message||'';
  gate.querySelector('#mos-lock-login').hidden=!locked;gate.querySelector('#mos-lock-login').style.display=locked?'inline-flex':'none';
  if(!gate.open)gate.showModal();
 }
 function hideGate(){if(gate.open)gate.close();}
 if(!googlePortal)showGate(false,'Моля, изчакайте.');
 function renderCard(state){
  const dash=document.querySelector('[data-admin-section="dashboard"]');
  let card=document.getElementById('mos-site-lock-control');
  if(!dash||portal!=='admin'||!state?.can_manage||!window.MOS_ACCESS?.adminPanel){card?.remove();return;}
  if(!card){
   card=document.createElement('section');card.id='mos-site-lock-control';
   card.style.cssText='margin:12px 0 24px;padding:22px;border:1px solid #dce6ee;border-radius:16px;background:#fff;color:#102747';
   card.innerHTML='<h3 style="margin:0 0 10px">Управление на достъпа</h3><p style="margin:0 0 12px">Статус: <strong data-lock-status></strong></p><p style="font-size:14px;line-height:1.5;margin:0 0 16px">Заключва сайта, панела и служебната поща през сайта за останалите. Нови писма продължават да пристигат.</p><button type="button" class="button button-primary" data-lock-button></button><p role="status" style="margin:10px 0 0"></p>';
   dash.prepend(card);
   card.querySelector('button').onclick=async()=>{
    if(changing||!last?.can_manage)return;
    const next=!last.locked;
    if(!confirm(next?'Да заключим ли сайта, панела и служебната поща през сайта за всички без разрешен административен достъп?':'Да отключим ли сайта за всички според правата им?'))return;
    changing=true;const button=card.querySelector('button'),note=card.querySelector('[role=status]');button.disabled=true;
    try{const {data,error}=await db.rpc('mos_set_site_lock',{p_locked:next});if(error||data?.locked!==next)throw Error(error?.message||'Промяната не е потвърдена.');last=data;renderCard(data);note.textContent=next?'Сайтът е заключен.':'Сайтът е отключен.';}catch(e){note.textContent=e.message;}finally{changing=false;button.disabled=false;void refresh();}
   };
  }
  const button=card.querySelector('button');card.querySelector('[data-lock-status]').textContent=state.locked?'Заключен':'Отключен';button.textContent=state.locked?'Отключи сайта':'Заключи сайта';button.style.cssText='background:'+(state.locked?'#08775f':'#a62938')+';color:white;border:0;border-radius:9px;padding:12px 18px;font-weight:700;cursor:pointer';button.disabled=changing;
 }
 async function refresh(){
  if(busy||changing)return;busy=true;
  try{
   const {data,error}=await db.rpc('mos_site_lock_status');
   if(error||typeof data?.locked!=='boolean')throw Error('Проверката е недостъпна.');
   const wasBlocked=blocked;last=data;
   renderCard(data);
   if(data.locked&&!data.can_manage){showGate(true,'Достъп имат само администраторите на сайта.');}
   else{blocked=false;hideGate();if(wasBlocked&&!data.locked&&!googlePortal)location.reload();}
  }catch(e){
   if(last?.locked&&!last.can_manage)showGate(true,'Достъп имат само администраторите на сайта.');
   else if(!last){hideGate();}
   const card=document.getElementById('mos-site-lock-control');if(card){card.querySelector('button').disabled=true;card.querySelector('[role=status]').textContent='Статусът временно не е достъпен.';}
  }finally{busy=false;}
 }
 setInterval(refresh,8000);
 window.addEventListener('focus',refresh);
 db.auth.onAuthStateChange(()=>setTimeout(refresh,100));
 void refresh();
})();

// MOS workspace design: scoped to authenticated administrative and mail portals.
(() => {
 if(!['admin','mail'].includes(portal))return;
 document.body.dataset.mosWorkspace=portal;
 const style=document.createElement('style');style.id='mos-workspace-design';style.textContent="\nbody[data-mos-workspace] {background:#f0f4f7;color:#142e43;font-family:Inter,system-ui,-apple-system,BlinkMacSystemFont,\"Segoe UI\",sans-serif}\nbody[data-mos-workspace] .header {padding:8px 24px!important;min-height:64px!important;background:#fff;border-bottom:1px solid #dbe5ea;box-shadow:0 4px 16px #17304408;gap:12px!important}\nbody[data-mos-workspace] .header .brand img{width:42px!important;height:42px!important}body[data-mos-workspace] .header .brand{gap:10px;font-weight:850;font-size:20px;letter-spacing:.2px}\nbody[data-mos-workspace] #mos-profile-card{padding:6px 9px!important;border-radius:12px!important;background:#f3f6f9!important;box-shadow:none!important;border:1px solid #e0e8ee!important}\nbody[data-mos-workspace] #mos-profile-avatar{height:36px!important;width:36px!important}\nbody[data-mos-workspace] #mos-storage-meter{padding:4px 18px!important;min-height:22px!important;font-size:11px!important;box-shadow:none!important}\nbody[data-mos-workspace] .footer{padding:20px 24px!important;min-height:0!important;background:#132c43}\nbody[data-mos-workspace] .access-page{max-width:1600px!important;width:100%;padding:20px 24px 28px!important;margin:0 auto!important;box-sizing:border-box}\nbody[data-mos-workspace] .access-card{padding:0!important;border:0!important;box-shadow:none!important;background:transparent!important;max-width:none!important}\nbody[data-mos-workspace] .access-card>.eyebrow,body[data-mos-workspace] .access-card>h2+p,body[data-mos-workspace] .admin-heading>.eyebrow,body[data-mos-workspace] .admin-heading>h1+p{display:none!important}\nbody[data-mos-workspace] .access-card>h2{font-size:27px!important;margin:0 0 14px!important;font-weight:800;letter-spacing:-.8px;color:#122d43}\nbody[data-mos-workspace] .admin-heading{margin:0 0 16px!important;padding:0!important}\nbody[data-mos-workspace] .admin-heading h1{font-size:28px!important;margin:0!important;color:#122d43;font-weight:850;letter-spacing:-1px;line-height:1.2}\nbody[data-mos-workspace=\"admin\"] .admin-layout{display:grid!important;grid-template-columns:226px minmax(0,1fr)!important;gap:18px!important;margin:0!important;align-items:start!important}\nbody[data-mos-workspace=\"admin\"] .admin-sidebar{background:#132c43!important;border:1px solid #24445c;border-radius:16px!important;padding:12px!important;display:flex!important;flex-direction:column!important;gap:4px!important;box-shadow:0 10px 24px #17304415;position:sticky!important;top:16px!important;overflow:visible!important;margin:0!important}\nbody[data-mos-workspace=\"admin\"] .admin-tab:not([hidden]){display:flex!important;align-items:center;gap:10px;padding:11px 10px!important;min-height:42px;margin:0!important;border-radius:9px!important;background:transparent!important;color:#d9e8ef!important;font-size:13px!important;font-weight:650!important;text-align:left!important;line-height:1.3}\nbody[data-mos-workspace=\"admin\"] .admin-tab::before{content:\"◫\";color:#83acbd;display:inline-grid;place-items:center;width:23px;flex:none;font-size:18px;line-height:1}\nbody[data-mos-workspace=\"admin\"] .admin-tab[data-admin-tab=dashboard]::before{content:\"▦\"}body[data-mos-workspace=\"admin\"] .admin-tab[data-admin-tab=members]::before{content:\"♙\"}body[data-mos-workspace=\"admin\"] .admin-tab[data-admin-tab=news]::before{content:\"▤\"}body[data-mos-workspace=\"admin\"] .admin-tab[data-admin-tab=events]::before{content:\"▣\"}body[data-mos-workspace=\"admin\"] .admin-tab[data-admin-tab=initiatives]::before{content:\"◇\"}body[data-mos-workspace=\"admin\"] .admin-tab[data-admin-tab=gallery]::before{content:\"▧\"}body[data-mos-workspace=\"admin\"] .admin-tab[data-admin-tab=team]::before{content:\"♧\"}body[data-mos-workspace=\"admin\"] .admin-tab[data-admin-tab=documents]::before{content:\"▱\"}body[data-mos-workspace=\"admin\"] .admin-tab[data-admin-tab=notifications]::before{content:\"♢\"}body[data-mos-workspace=\"admin\"] .admin-tab[data-admin-tab=audit]::before{content:\"≡\"}body[data-mos-workspace=\"admin\"] .admin-tab[data-admin-tab=settings]::before{content:\"⚙\"}\nbody[data-mos-workspace=\"admin\"] .admin-tab.active{background:#e2f5ee!important;color:#075b49!important;box-shadow:inset 4px 0 #22b995}body[data-mos-workspace=\"admin\"] .admin-tab.active::before{color:#08775f}body[data-mos-workspace=\"admin\"] .admin-tab:hover:not(.active){background:#29475f!important;color:#fff!important}\nbody[data-mos-workspace=\"admin\"] .admin-content{background:transparent!important;border:0!important;border-radius:0!important;padding:0!important;box-shadow:none!important;min-width:0}\nbody[data-mos-workspace=\"admin\"] .admin-section:not([data-admin-section=dashboard]){background:white;border:1px solid #dbe5eb;border-radius:16px;padding:22px!important;box-shadow:0 8px 20px #17304409;min-width:0}\nbody[data-mos-workspace=\"admin\"] .admin-section h2{color:#122d43;font-size:24px!important;font-weight:800;letter-spacing:-.6px;margin:0 0 8px!important}\nbody[data-mos-workspace=\"admin\"] .admin-section>p{font-size:14px;color:#5b7182;margin:0 0 14px!important}\nbody[data-mos-workspace=\"admin\"] [data-admin-section=dashboard]:not([hidden]){display:grid!important;grid-template-columns:minmax(0,1.15fr) minmax(0,1fr);gap:14px;padding:0!important;min-width:0}\nbody[data-mos-workspace=\"admin\"] [data-admin-section=dashboard]>h2,body[data-mos-workspace=\"admin\"] [data-admin-section=dashboard]>p,body[data-mos-workspace=\"admin\"] [data-admin-section=dashboard]>.admin-grid,body[data-mos-workspace=\"admin\"] #mos-admin-delegation,body[data-mos-workspace=\"admin\"] #mos-visitor-statistics{grid-column:1/-1}\nbody[data-mos-workspace=\"admin\"] [data-admin-section=dashboard]>h2{margin:0!important}body[data-mos-workspace=\"admin\"] [data-admin-section=dashboard]>p{margin:-10px 0 0!important}\nbody[data-mos-workspace=\"admin\"] .admin-grid{display:grid!important;grid-template-columns:repeat(4,minmax(0,1fr))!important;gap:12px!important;margin:0!important}\nbody[data-mos-workspace=\"admin\"] .admin-stat{position:relative;background:#fff!important;border:1px solid #dce6ec!important;border-radius:15px!important;padding:17px 15px!important;min-height:112px!important;text-align:left!important;box-shadow:0 7px 18px #17304408;display:flex;flex-direction:column;justify-content:flex-end;gap:4px;overflow:hidden}\nbody[data-mos-workspace=\"admin\"] .admin-stat::after{content:\"▦\";position:absolute;right:13px;top:13px;width:34px;height:34px;border-radius:10px;display:grid;place-items:center;background:#e0f3ec;color:#08775f;font-size:21px;font-weight:800}\nbody[data-mos-workspace=\"admin\"] .admin-stat:has(#stat-pending)::after{content:\"◷\";background:#fdf0d6;color:#9c680c}body[data-mos-workspace=\"admin\"] .admin-stat:has(#stat-news)::after{content:\"▤\";background:#e4eefb;color:#205d9a}body[data-mos-workspace=\"admin\"] .admin-stat:has(#stat-events)::after{content:\"▣\";background:#eee9fb;color:#6850a5}\nbody[data-mos-workspace=\"admin\"] .admin-stat strong{font-size:32px!important;line-height:1.1;color:#142e43!important;font-weight:850!important;letter-spacing:-.8px}body[data-mos-workspace=\"admin\"] .admin-stat span{font-size:12px!important;color:#647888!important;font-weight:650}\nbody[data-mos-workspace=\"admin\"] #mos-site-lock-control,body[data-mos-workspace=\"admin\"] #mos-admin-delegation,body[data-mos-workspace=\"admin\"] #mos-visitor-statistics,body[data-mos-workspace=\"admin\"] #mos-workspace-actions{background:#fff!important;border:1px solid #dce5eb!important;border-radius:16px!important;padding:18px!important;box-shadow:0 7px 18px #17304408!important;margin:0!important;min-width:0}\nbody[data-mos-workspace=\"admin\"] #mos-site-lock-control h3,body[data-mos-workspace=\"admin\"] #mos-workspace-actions h3{font-size:17px;color:#142e43;font-weight:800;margin:0 0 10px;letter-spacing:-.3px}\nbody[data-mos-workspace=\"admin\"] #mos-site-lock-control p{color:#5d7180;font-size:13px!important;line-height:1.5}body[data-mos-workspace=\"admin\"] #mos-site-lock-control [data-lock-status]{background:#e2f5ee;color:#08775f;padding:4px 9px;border-radius:20px;font-size:12px}body[data-mos-workspace=\"admin\"] #mos-site-lock-control[data-locked=\"true\"] [data-lock-status]{background:#fde9ed;color:#a52a3c}\n#mos-workspace-actions .workspace-shortcuts{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:9px}\n#mos-workspace-actions .workspace-shortcut{display:flex;align-items:center;gap:10px;min-height:54px;padding:10px;border:1px solid #dce6ec;border-radius:11px;background:#f6fafb;color:#23455a;text-align:left;font:700 13px/1.3 system-ui;cursor:pointer;min-width:0}\n#mos-workspace-actions .workspace-shortcut:hover{background:#e8f7f2;border-color:#9bd8c8;color:#075b49}#mos-workspace-actions .workspace-shortcut span:first-child{width:25px;height:25px;display:grid;place-items:center;background:#dcefe9;color:#08775f;border-radius:7px;font-size:16px;flex:none}\nbody[data-mos-workspace=\"admin\"] #mos-admin-delegation .mad-header{background:linear-gradient(110deg,#14364c,#075f50)!important;padding:13px 15px!important;border-radius:12px!important}\nbody[data-mos-workspace=\"admin\"] #mos-admin-delegation .mad-row{padding:12px 0!important}body[data-mos-workspace=\"admin\"] #mos-admin-delegation select{border-radius:9px!important;background:#f6f9fb!important}\nbody[data-mos-workspace=\"admin\"] .admin-form{background:#f7fafb;border:1px solid #e0e9ee;border-radius:14px;padding:18px!important;margin:14px 0!important}\nbody[data-mos-workspace=\"admin\"] .admin-form input:not([type=checkbox]):not([type=radio]),body[data-mos-workspace=\"admin\"] .admin-form select,body[data-mos-workspace=\"admin\"] .admin-form textarea{border:1px solid #cedce4!important;border-radius:9px!important;background:#fff!important;padding:11px 12px!important;box-shadow:none!important;color:#18394c;font-family:inherit}\nbody[data-mos-workspace=\"admin\"] .admin-form label{font-size:13px!important;font-weight:700!important;color:#385568}\nbody[data-mos-workspace=\"admin\"] .admin-form :is(input,textarea,select):focus{outline:2px solid #83d2bd;outline-offset:1px}\nbody[data-mos-workspace=\"admin\"] .admin-list>article,body[data-mos-workspace=\"admin\"] .admin-list>div:not([hidden]){border-radius:12px;overflow-wrap:anywhere}\nbody[data-mos-workspace=\"admin\"] .admin-table-wrap{border:1px solid #dce5eb;border-radius:12px;overflow:auto}\nbody[data-mos-workspace=\"admin\"] table th{background:#edf4f6;color:#2d4d60;font-size:12px;border-color:#dce5eb}\nbody[data-mos-workspace=\"mail\"] #staff-mailbox-list{margin:0!important;border:0!important;background:transparent!important;padding:0!important;width:100%!important}\nbody[data-mos-workspace=\"mail\"] #mos-push-panel{padding:8px 14px!important;margin:0 0 10px!important;gap:8px!important;border-radius:10px!important;background:#e0f1eb!important;border:1px solid #cfe7df!important;color:#194e45!important;font-size:13px}\nbody[data-mos-workspace=\"mail\"] #mos-push-panel small{flex-basis:auto!important;font-size:12px}body[data-mos-workspace=\"mail\"] #mos-push-panel button{padding:8px 13px!important;background:#08775f!important;border-radius:8px!important}\n@media(min-width:1450px){body[data-mos-workspace=\"admin\"] .admin-layout{grid-template-columns:250px minmax(0,1fr)!important}}\n@media(max-width:1000px){body[data-mos-workspace=\"admin\"] .admin-layout{grid-template-columns:minmax(0,1fr)!important;gap:12px!important}body[data-mos-workspace=\"admin\"] .admin-sidebar{position:static!important;display:flex!important;flex-direction:row!important;overflow-x:auto!important;scrollbar-width:thin;gap:6px!important;padding:8px!important}body[data-mos-workspace=\"admin\"] .admin-tab:not([hidden]){flex:0 0 auto;min-height:40px;white-space:nowrap}body[data-mos-workspace=\"admin\"] .admin-tab::before{width:17px;font-size:16px}body[data-mos-workspace=\"admin\"] .admin-grid{gap:9px!important}body[data-mos-workspace] .access-page{padding:16px!important}}\n@media(max-width:650px){body[data-mos-workspace] .header{padding:8px 12px!important;flex-wrap:wrap!important}body[data-mos-workspace] .header .brand img{width:32px!important;height:32px!important}body[data-mos-workspace] .header .brand{font-size:16px}body[data-mos-workspace] #user-menu:not([hidden]){flex:1 0 100%!important}body[data-mos-workspace] .access-page{padding:12px 9px 20px!important}body[data-mos-workspace] .admin-heading h1,body[data-mos-workspace] .access-card>h2{font-size:23px!important}body[data-mos-workspace=\"admin\"] [data-admin-section=dashboard]:not([hidden]){grid-template-columns:1fr!important;gap:10px!important}body[data-mos-workspace=\"admin\"] .admin-grid{grid-template-columns:repeat(2,minmax(0,1fr))!important}body[data-mos-workspace=\"admin\"] .admin-stat{min-height:96px!important;padding:12px!important}body[data-mos-workspace=\"admin\"] .admin-stat strong{font-size:27px!important}body[data-mos-workspace=\"admin\"] .admin-stat::after{width:28px;height:28px;font-size:17px;right:10px;top:10px}body[data-mos-workspace=\"admin\"] .admin-section:not([data-admin-section=dashboard]){padding:14px!important}body[data-mos-workspace=\"admin\"] #mos-site-lock-control,body[data-mos-workspace=\"admin\"] #mos-admin-delegation,body[data-mos-workspace=\"admin\"] #mos-visitor-statistics,body[data-mos-workspace=\"admin\"] #mos-workspace-actions{padding:14px!important}body[data-mos-workspace=\"mail\"] #mos-push-panel small{flex-basis:100%!important}}\n";document.head.append(style);
 if(portal!=='admin')return;
 const side=document.querySelector('.admin-sidebar'),dash=document.querySelector('[data-admin-section="dashboard"]');if(!side||!dash)return;
 const shortcuts=document.createElement('section');shortcuts.id='mos-workspace-actions';shortcuts.innerHTML='<h3>Бързи действия</h3><div class="workspace-shortcuts"></div>';dash.append(shortcuts);
 const target=shortcuts.querySelector('.workspace-shortcuts');
 const defs=[['news','＋','Управление на новини'],['events','▣','Управление на събития'],['members','♙','Членове и права'],['mailboxes','✉','Служебни адреси'],['documents','▱','Документи']];
 for(const [key,mark,label] of defs){const tab=side.querySelector('[data-admin-tab="'+key+'"]');if(!tab)continue;const b=document.createElement('button');b.type='button';b.className='workspace-shortcut';b.dataset.gotoSection=key;const icon=document.createElement('span');icon.textContent=mark;icon.setAttribute('aria-hidden','true');const text=document.createElement('span');text.textContent=label;b.append(icon,text);b.onclick=()=>{if(!tab.hidden&&!tab.disabled)tab.click()};target.append(b);}
 function syncShortcuts(){let shown=0;for(const b of target.children){const tab=side.querySelector('[data-admin-tab="'+b.dataset.gotoSection+'"]');const allowed=!!tab&&!tab.hidden&&!tab.disabled;if(b.hidden===allowed)b.hidden=!allowed;if(allowed)shown++;}shortcuts.hidden=shown===0;}
 function syncOrder(){
  const wanted=[dash.querySelector(':scope > h2'),dash.querySelector(':scope > p'),dash.querySelector(':scope > .admin-grid'),shortcuts,document.getElementById('mos-site-lock-control'),document.getElementById('mos-visitor-statistics'),document.getElementById('mos-admin-delegation')].filter(el=>el&&el.parentElement===dash);
  const existing=[...dash.children].filter(el=>wanted.includes(el));if(wanted.some((el,i)=>existing[i]!==el))for(const el of wanted)dash.append(el);
  const lock=document.getElementById('mos-site-lock-control');if(lock){const status=lock.querySelector('[data-lock-status]')?.textContent;const value=status==='Заключен'?'true':'false';if(lock.dataset.locked!==value)lock.dataset.locked=value;}
 }
 let scheduled=false;const schedule=()=>{if(scheduled)return;scheduled=true;requestAnimationFrame(()=>{scheduled=false;syncOrder();syncShortcuts();});};
 new MutationObserver(schedule).observe(dash,{childList:true,subtree:true,characterData:true});
 new MutationObserver(schedule).observe(side,{subtree:true,attributes:true,attributeFilter:['hidden','disabled','class']});schedule();
})();

// Reference-inspired, presentation-only workspace styling.
(()=>{if(!['admin','mail'].includes(portal))return;const referenceStyle=document.createElement('style');referenceStyle.id='mos-reference-workspace-design';referenceStyle.textContent="\nbody[data-mos-workspace]{\n --work-blue:#0f4c81;--work-dark:#0a355c;--work-accent:#007e73;\n --work-bg:#f4f7fb;--work-border:#e2e8f0;--work-text:#1e293b;\n background:var(--work-bg)!important;color:var(--work-text);\n font-family:-apple-system,BlinkMacSystemFont,\"Segoe UI\",Roboto,Oxygen,Ubuntu,sans-serif;\n}\nbody[data-mos-workspace] .header{border-bottom:1px solid #dfe7ef!important;box-shadow:0 3px 14px #0f4c8108!important}\nbody[data-mos-workspace] #mos-profile-card{background:#fff!important;border-color:#e2e8f0!important}\nbody[data-mos-workspace] .access-page{max-width:1480px!important;padding-top:24px!important}\nbody[data-mos-workspace] .admin-heading h1,body[data-mos-workspace] .access-card>h2{font-size:29px!important;letter-spacing:-.65px;color:#0f4c81!important;font-weight:750!important}\nbody[data-mos-workspace] .admin-heading{margin-bottom:20px!important}\nbody[data-mos-workspace=\"admin\"] .admin-layout{grid-template-columns:252px minmax(0,1fr)!important;gap:22px!important}\nbody[data-mos-workspace=\"admin\"] .admin-sidebar{\n background:#fff!important;border:1px solid #e2e8f0!important;border-radius:14px!important;\n padding:13px!important;gap:4px!important;box-shadow:0 10px 25px #0f4c810c!important;\n}\nbody[data-mos-workspace=\"admin\"] .admin-tab:not([hidden]){\n color:#334155!important;background:transparent!important;font-size:14px!important;font-weight:600!important;\n padding:11px 12px!important;min-height:44px!important;border-radius:9px!important;box-shadow:none;\n}\nbody[data-mos-workspace=\"admin\"] .admin-tab::before{color:#497498!important;font-size:18px}\nbody[data-mos-workspace=\"admin\"] .admin-tab.active{\n background:#0f4c81!important;color:#fff!important;box-shadow:0 4px 10px #0f4c8126!important\n}\nbody[data-mos-workspace=\"admin\"] .admin-tab.active::before{color:#fff!important}\nbody[data-mos-workspace=\"admin\"] .admin-tab:hover:not(.active){background:#eaf2f9!important;color:#0a355c!important}\nbody[data-mos-workspace=\"admin\"] .admin-section:not([data-admin-section=dashboard]){\n border:1px solid #e2e8f0!important;border-radius:14px!important;\n padding:24px!important;background:#fff!important;box-shadow:0 10px 25px #0f4c810c!important\n}\nbody[data-mos-workspace=\"admin\"] [data-admin-section=dashboard]:not([hidden]){gap:16px!important}\nbody[data-mos-workspace=\"admin\"] .admin-section h2{color:#0f4c81!important;font-size:24px!important;font-weight:740!important;letter-spacing:-.45px}\nbody[data-mos-workspace=\"admin\"] .admin-section>p{color:#64748b!important}\nbody[data-mos-workspace=\"admin\"] .admin-grid{gap:14px!important}\nbody[data-mos-workspace=\"admin\"] .admin-stat{\n background:#fff!important;border:1px solid #e2e8f0!important;border-radius:14px!important;\n padding:20px 17px!important;min-height:122px!important;box-shadow:0 10px 25px #0f4c810c!important;\n}\nbody[data-mos-workspace=\"admin\"] .admin-stat strong{color:#0f4c81!important;font-weight:750!important}\nbody[data-mos-workspace=\"admin\"] .admin-stat span{color:#64748b!important;font-size:13px!important;font-weight:600!important}\nbody[data-mos-workspace=\"admin\"] .admin-stat::after{border-radius:11px;background:#e6f7f5;color:#007e73}\nbody[data-mos-workspace=\"admin\"] .admin-stat:has(#stat-pending)::after{background:#fff3dc;color:#9a5c00}\nbody[data-mos-workspace=\"admin\"] .admin-stat:has(#stat-news)::after{background:#e5eff9;color:#0f4c81}\nbody[data-mos-workspace=\"admin\"] .admin-stat:has(#stat-events)::after{background:#e6f7f5;color:#007e73}\nbody[data-mos-workspace=\"admin\"] :is(#mos-site-lock-control,#mos-admin-delegation,#mos-visitor-statistics,#mos-workspace-actions){\n border:1px solid #e2e8f0!important;border-radius:14px!important;box-shadow:0 10px 25px #0f4c810c!important\n}\nbody[data-mos-workspace=\"admin\"] :is(#mos-site-lock-control,#mos-workspace-actions) h3{color:#0f4c81!important;font-weight:700!important}\nbody[data-mos-workspace=\"admin\"] #mos-workspace-actions .workspace-shortcut{\n background:#f7faff!important;color:#0f4c81!important;border:1px solid #e2e8f0!important;border-radius:10px!important;\n font-family:inherit;font-weight:600;min-height:56px;\n}\nbody[data-mos-workspace=\"admin\"] #mos-workspace-actions .workspace-shortcut:hover{background:#e8f2fb!important;border-color:#a9c5df!important}\nbody[data-mos-workspace=\"admin\"] #mos-workspace-actions .workspace-shortcut span:first-child{background:#e4effa!important;color:#0f4c81!important}\nbody[data-mos-workspace=\"admin\"] #mos-admin-delegation .mad-header{background:#0f4c81!important}\nbody[data-mos-workspace=\"admin\"] .admin-form{background:#f8fafc!important;border-color:#e2e8f0!important;border-radius:12px!important}\nbody[data-mos-workspace=\"admin\"] .admin-form :is(input,textarea,select):focus{outline:2px solid #7ab7de!important;outline-offset:1px}\nbody[data-mos-workspace=\"admin\"] .admin-form label{color:#334155!important}\nbody[data-mos-workspace=\"admin\"] table th{background:#f1f5f9!important;color:#475569!important;border-color:#e2e8f0!important;letter-spacing:.25px}\nbody[data-mos-workspace=\"admin\"] .admin-table-wrap{border-color:#e2e8f0!important}\nbody[data-mos-workspace=\"mail\"] #mos-push-panel{background:#e6f7f5!important;border-color:#cae8e4!important;color:#145850!important}\nbody[data-mos-workspace=\"mail\"] #mos-push-panel button{background:#007e73!important;color:#fff!important}\n@media(min-width:1001px){\n body[data-mos-workspace=\"admin\"] .admin-sidebar{top:116px!important;max-height:calc(100vh - 134px);overflow-y:auto!important;scrollbar-width:thin}\n}\n@media(max-width:1000px){\n body[data-mos-workspace=\"admin\"] .admin-layout{grid-template-columns:minmax(0,1fr)!important;gap:14px!important}\n body[data-mos-workspace=\"admin\"] .admin-sidebar{padding:9px!important}\n body[data-mos-workspace=\"admin\"] .admin-tab:not([hidden]){font-size:13px!important;min-height:40px!important}\n}\n@media(max-width:650px){\n body[data-mos-workspace] .access-page{padding-top:14px!important}\n body[data-mos-workspace] .admin-heading h1,body[data-mos-workspace] .access-card>h2{font-size:24px!important}\n body[data-mos-workspace=\"admin\"] .admin-stat{min-height:100px!important;padding:12px!important}\n body[data-mos-workspace=\"admin\"] .admin-grid{gap:10px!important}\n body[data-mos-workspace=\"admin\"] .admin-section:not([data-admin-section=dashboard]){padding:14px!important}\n body[data-mos-workspace=\"admin\"] [data-admin-section=dashboard]:not([hidden]){gap:12px!important}\n}\n";document.head.append(referenceStyle);})();


// MOS AI centre — owner-only navigation. No credentials or private data are exposed.
(() => {
  const ownerEmailDigest = "45eb98027e8d156edb19650518ccaa11b4f6cf2f894ebdde93b3a08750fda9d2";
  let epoch = 0;
  let dialog = null;
  let shortcut = null;
  const providers = [
    {name:"ChatGPT", url:"https://chatgpt.com/", mark:"C", tint:"#e4f4ed"},
    {name:"Gemini", url:"https://gemini.google.com/app?hl=bg", mark:"G", tint:"#e5efff"},
    {name:"Claude", url:"https://claude.ai/new", mark:"A", tint:"#faeadf"}
  ];
  function node(tag, label, cls) {
    const el = document.createElement(tag);
    if (label) el.textContent = label;
    if (cls) el.className = cls;
    return el;
  }
  async function eligible(user) {
    if (!user?.email || !user.email_confirmed_at || !isSuperAdmin() ||
        window.MOS_STATE?.user?.id !== user.id) return false;
    const bytes = await crypto.subtle.digest("SHA-256",new TextEncoder().encode(user.email.trim().toLowerCase()));
    return Array.from(new Uint8Array(bytes),b=>b.toString(16).padStart(2,"0")).join("")===ownerEmailDigest;
  }
  function clear() {
    epoch++;
    if (dialog?.open) dialog.close();
    dialog?.remove(); shortcut?.remove();
    dialog = null; shortcut = null;
  }
  const style = node("style");
  style.textContent = "#mos-ai-centre{box-sizing:border-box;width:min(760px,calc(100% - 24px));max-height:90vh;padding:0;border:1px solid #dce5ed;border-radius:20px;background:#fff;color:#17324b;box-shadow:0 24px 80px #10274755;font:14px/1.5 system-ui,sans-serif;overflow:auto}#mos-ai-centre::backdrop{background:#10274788}#mos-ai-centre .mai-top{display:flex;align-items:flex-start;justify-content:space-between;gap:12px;padding:24px;border-bottom:1px solid #e1e9f1;background:#f4f8fc}#mos-ai-centre h2{margin:0;color:#0f4c81;font-size:25px}#mos-ai-centre p{margin:5px 0;color:#586e81}#mos-ai-centre .mai-body{padding:24px;display:grid;gap:18px}#mos-ai-centre .mai-grid{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:10px}#mos-ai-centre .mai-card{display:grid;gap:10px;border:1px solid #dce5ed;border-radius:14px;padding:14px;min-width:0}#mos-ai-centre .mai-mark{display:grid;place-items:center;width:40px;height:40px;border-radius:12px;font-size:19px;font-weight:800}#mos-ai-centre .mai-card strong{font-size:17px}#mos-ai-centre small{color:#64748b}#mos-ai-centre button,#mos-ai-centre a{font:650 13px/1.4 system-ui;text-decoration:none;cursor:pointer;border:1px solid #d9e3ed;border-radius:9px;padding:9px 13px;color:#0f4c81;background:#fff;text-align:center}#mos-ai-centre .mai-open{background:#0f4c81;color:white;border-color:#0f4c81}#mos-ai-centre .mai-notice{border-radius:12px;padding:13px;background:#eef5fc;color:#25496d}#mos-ai-centre label{display:block;font-weight:700;margin-bottom:6px}#mos-ai-centre textarea{width:100%;box-sizing:border-box;border:1px solid #cdd9e4;border-radius:9px;padding:12px;min-height:110px;font:inherit;color:#17324b;resize:vertical}#mos-ai-centre .mai-actions{display:flex;gap:12px;align-items:center;flex-wrap:wrap;margin-top:8px}@media(max-width:600px){#mos-ai-centre .mai-grid{grid-template-columns:1fr}#mos-ai-centre .mai-top,#mos-ai-centre .mai-body{padding:16px}}";
  document.head.append(style);
  function openCentre() {
    dialog = node("dialog");
    dialog.id="mos-ai-centre";
    dialog.setAttribute("aria-label","AI център за управление");
    const header=node("div","","mai-top");
    const heading=node("div");
    heading.append(node("h2","AI център"),node("p","Личен раздел на главния администратор"));
    const close=node("button","Затвори"); close.type="button";close.onclick=()=>dialog?.close();
    header.append(heading,close);
    const body=node("div","","mai-body");
    const grid=node("div","","mai-grid");
    for (const p of providers) {
      const card=node("div","","mai-card");
      const mark=node("span",p.mark,"mai-mark"); mark.style.background=p.tint;
      mark.setAttribute("aria-hidden","true");
      const link=node("a","Отвори приложението","mai-open");
      link.href=p.url;link.target="_blank";link.rel="noopener noreferrer";
      card.append(mark,node("strong",p.name),node("small","Връзка със системата: не е активирана"),link);
      grid.append(card);
    }
    const notice=node("div","","mai-notice");
    notice.append(node("strong","Защитено свързване"),node("p","Директният чат в МОС и автоматичното управление все още не са свързани. Няма предоставени системни ключове, права до данни или платени услуги."));
    const draft=node("section");
    const label=node("label","Подготви задача за асистент");label.htmlFor="mos-ai-task";
    const area=node("textarea");area.id="mos-ai-task";area.placeholder="Например: предложи идеи за подобряване на сайта на МОС.";
    const help=node("small","Не поставяй пароли, API ключове или лични данни на членове.");
    const actions=node("div","","mai-actions");
    const copy=node("button","Копирай задачата");copy.type="button";
    const status=node("span");status.setAttribute("role","status");
    copy.onclick=async()=>{if(!area.value.trim()){status.textContent="Първо напиши задача.";return;}try{await navigator.clipboard.writeText(area.value.trim());status.textContent="Копирано. Постави в избрания асистент.";}catch{area.select();status.textContent="Маркирано за ръчно копиране.";}};
    actions.append(copy,status);draft.append(label,area,help,actions);
    body.append(grid,notice,draft);
    dialog.append(header,body);document.body.append(dialog);
    const opened=dialog;
    opened.addEventListener("close",()=>{opened.remove();if(dialog===opened){dialog=null;shortcut?.focus();}},{once:true});
    dialog.showModal();
  }
  async function sync() {
    clear();
    const stamp=epoch;
    const user=window.MOS_STATE?.user;
    if (!user || !crypto.subtle) return;
    try {
      if (!(await eligible(user)) || stamp!==epoch) return;
      const menu=document.getElementById("mos-profile-links");
      if (!menu) return;
      shortcut=node("button","AI център","login-button");shortcut.type="button";shortcut.id="mos-ai-centre-shortcut";
      menu.append(shortcut);
      shortcut.onclick=async()=>{
        const current=epoch;
        try {
          const {data,error}=await supabaseClient.auth.getUser();
          if(error || !(await eligible(data?.user)) || current!==epoch){clear();return;}
          if(!dialog?.open)openCentre();
        } catch { clear(); }
      };
    } catch { clear(); }
  }
  const loggedIn=showLoggedInMenu, loggedOut=showLoggedOutMenu;
  showLoggedInMenu=function(...args){const result=loggedIn.apply(this,args);void sync();return result;};
  showLoggedOutMenu=function(...args){clear();return loggedOut.apply(this,args);};
  supabaseClient.auth.onAuthStateChange(event=>{if(event==="SIGNED_OUT")clear();});
  void sync();
})();


// MOS AI chat: server-side API bridge, no provider credentials in this file.
(() => {
 const style=document.createElement("style");
 style.textContent="#mos-ai-centre .mai-chat-tabs{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:7px}#mos-ai-centre .mai-chat-tabs button[aria-pressed=true]{background:#0f4c81;color:#fff;border-color:#0f4c81}#mos-ai-centre .mai-history{display:flex;flex-direction:column;gap:12px;min-height:180px;max-height:300px;overflow:auto;background:#f5f8fc;border:1px solid #e1e9f1;border-radius:12px;padding:12px}#mos-ai-centre .mai-message{max-width:90%;border-radius:11px;padding:10px 12px;white-space:pre-wrap;overflow-wrap:anywhere;align-self:flex-start;background:#fff;border:1px solid #dce5ed;color:#17324b}#mos-ai-centre .mai-message[data-role=user]{align-self:flex-end;background:#e4effb;border-color:#cddced}#mos-ai-centre .mai-message strong{display:block;font-size:12px;margin-bottom:4px;color:#0f4c81}#mos-ai-centre button:disabled{opacity:.55;cursor:not-allowed}#mos-ai-centre .mai-chat-form{display:grid;gap:9px}#mos-ai-centre .mai-chat-form textarea{min-height:82px}#mos-ai-centre .mai-chat-buttons{display:flex;justify-content:flex-end;gap:8px;flex-wrap:wrap}#mos-ai-centre .mai-status{font-size:13px;font-weight:600;color:#526c82}#mos-ai-centre .mai-privacy{font-size:12px;color:#586e81}";
 document.head.append(style);
 const make=(tag,text,cls)=>{const e=document.createElement(tag);if(text)e.textContent=text;if(cls)e.className=cls;return e;};
 async function call(body){
  const {data,error}=await supabaseClient.auth.getSession();
  if(error||!data?.session?.access_token)throw Error("Влез отново с Google.");
  const res=await fetch("https://mos-sliven-ai.slavov650712.workers.dev/chat",{method:"POST",headers:{"Content-Type":"application/json","Authorization":"Bearer "+data.session.access_token},body:JSON.stringify(body)});
  const result=await res.json().catch(()=>null);
  if(!res.ok||!result||result.error)throw Error(result?.error||"Защитената връзка временно не е достъпна.");
  return result;
 }
 function mount(dialog){
  const body=dialog.querySelector(".mai-body");
  if(!body||body.dataset.aiChat==="true")return;body.dataset.aiChat="true";
  const tabs=make("div","","mai-chat-tabs"),history=make("div","","mai-history");
  history.setAttribute("role","log");history.setAttribute("aria-live","polite");history.setAttribute("aria-label","Разговор");
  const status=make("div","Проверка на защитената връзка…","mai-status");status.setAttribute("role","status");
  const privacy=make("div","Безплатният Gemini може да използва текста за подобряване на услугите. Не въвеждай пароли, ключове, лични данни или служебна кореспонденция.","mai-privacy");
  const taskNotice=make("div","Чатът дава предложения за задачи. Промените по сайта, роли, поща и код все още не се изпълняват автоматично.","mai-notice");
  const form=make("form","","mai-chat-form");
  const label=make("label","Твоята задача");label.htmlFor="mai-chat-input";
  const input=make("textarea");input.id="mai-chat-input";input.maxLength=6000;input.placeholder="Напиши задача или въпрос…";
  const actions=make("div","","mai-chat-buttons");
  const reset=make("button","Нов разговор");reset.type="button";
  const send=make("button","Изпрати","mai-open");send.type="submit";
  actions.append(reset,send);form.append(label,input,actions);
  const defs=[["chatgpt","ChatGPT"],["gemini","Gemini"],["claude","Claude"]];
  let provider="gemini",configured=false,busy=false,messages=[],generation=0,ready=false;
  const buttons=new Map();
  function add(role,text){
   const el=make("div","","mai-message");el.dataset.role=role;
   el.append(make("strong",role==="user"?"Ти":defs.find(x=>x[0]===provider)?.[1]||"AI"),make("div",text));history.append(el);history.scrollTop=history.scrollHeight;return el;
  }
  function update(){
   for(const [id,b] of buttons)b.setAttribute("aria-pressed",String(id===provider));
   const can=provider==="gemini"&&configured&&ready&&!busy;
   send.disabled=!can;input.disabled=!can;reset.disabled=busy;
   if(provider!=="gemini")status.textContent="Не е свързан: необходим е отделен API достъп. Не са активирани платени услуги.";
   else if(!ready)status.textContent="Проверка на защитената връзка…";
   else if(!configured)status.textContent="Gemini не е конфигуриран или връзката е недостъпна.";
   else status.textContent=busy?"Gemini подготвя отговор…":"Gemini – защитена връзка, безплатна тарифа.";
  }
  function choose(id){
   if(busy)return;provider=id;generation++;messages=[];history.replaceChildren();input.value="";
   if(id==="gemini")add("model","Здравей! Напиши какво искаш да подобрим в сайта на МОС.");
   else add("model","Този асистент още няма API връзка. Не е включено автоматично таксуване.");
   update();
  }
  for(const [id,name] of defs){const b=make("button",name);b.type="button";b.onclick=()=>choose(id);buttons.set(id,b);tabs.append(b);}
  reset.onclick=()=>choose(provider);
  form.onsubmit=async e=>{
   e.preventDefault();const text=input.value.trim();if(!text||busy||!configured||provider!=="gemini")return;
   if(messages.length>=12){status.textContent="Започни нов разговор, за да останем в безопасния лимит.";return;}
   const rev=generation;busy=true;messages.push({role:"user",text});const pendingBubble=add("user",text);input.value="";update();
   try{
    const result=await call({op:"chat",provider:"gemini",messages});
    if(rev!==generation||!dialog.isConnected)return;
    messages.push({role:"model",text:result.text});add("model",result.text);
    busy=false;update();
   }catch(error){
    if(rev!==generation||!dialog.isConnected)return;
    messages.pop();pendingBubble.remove();input.value=text;busy=false;update();status.textContent=error.message;
   }
  };
  body.replaceChildren(tabs,status,history,form,privacy,taskNotice);choose("gemini");
  void call({op:"status"}).then(s=>{if(!dialog.isConnected)return;configured=s.gemini===true;ready=true;update();}).catch(error=>{if(!dialog.isConnected)return;ready=true;update();status.textContent=error.message;});
 }
 const scan=()=>{const dialog=document.getElementById("mos-ai-centre");if(dialog)mount(dialog);};
 new MutationObserver(scan).observe(document.body,{childList:true});
 scan();
})();

// Consistent, accessible action icons across MOS, without modifying permissions or handlers.
(()=>{ "use strict";
const shapes={"home":"<path d=\"m3 10 9-7 9 7v10a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z\"/>","dashboard":"<rect x=\"3\" y=\"3\" width=\"7\" height=\"7\" rx=\"1\"/><rect x=\"14\" y=\"3\" width=\"7\" height=\"7\" rx=\"1\"/><rect x=\"3\" y=\"14\" width=\"7\" height=\"7\" rx=\"1\"/><rect x=\"14\" y=\"14\" width=\"7\" height=\"7\" rx=\"1\"/>","users":"<circle cx=\"9\" cy=\"8\" r=\"3\"/><path d=\"M3 20v-2a6 6 0 0 1 12 0v2M16 5a3 3 0 0 1 0 6m2 3a5 5 0 0 1 3 4v2\"/>","user":"<circle cx=\"12\" cy=\"8\" r=\"4\"/><path d=\"M4 21v-2a8 8 0 0 1 16 0v2\"/>","mail":"<rect x=\"3\" y=\"5\" width=\"18\" height=\"14\" rx=\"2\"/><path d=\"m3 7 9 6 9-6\"/>","inbox":"<path d=\"M4 4h16l2 11v5H2v-5zM2 15h6l2 3h4l2-3h6\"/>","news":"<rect x=\"4\" y=\"3\" width=\"16\" height=\"18\" rx=\"2\"/><path d=\"M8 7h8M8 11h8m-8 4h3m3 0h2m-8 3h8\"/>","calendar":"<rect x=\"3\" y=\"5\" width=\"18\" height=\"16\" rx=\"2\"/><path d=\"M7 3v4m10-4v4M3 10h18m-13 5h1m6 0h1m-8 3h1m6 0h1\"/>","idea":"<path d=\"M9 18h6m-5 3h4m-5-7a6 6 0 1 1 6 0v2H9z\"/>","image":"<rect x=\"3\" y=\"3\" width=\"18\" height=\"18\" rx=\"2\"/><circle cx=\"8\" cy=\"8\" r=\"2\"/><path d=\"m3 18 5-5 3 3 4-5 6 7\"/>","file":"<path d=\"M6 3h8l5 5v13H5V3zm8 0v6h6M9 13h6m-6 4h6\"/>","bell":"<path d=\"M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9m-8 12a2 2 0 0 0 4 0\"/>","history":"<path d=\"M3 12a9 9 0 1 1 3 7m-3-12v5h5m4-6v6l4 2\"/>","settings":"<circle cx=\"12\" cy=\"12\" r=\"3\"/><path d=\"M9 3h6l1 3 3 1 2 5-2 2v3l-5 3-2-2-3 1-4-3v-3l-2-2 2-5 3-1z\"/>","edit":"<path d=\"m4 16 12-12 4 4L8 20l-5 1zM14 6l4 4\"/>","plus":"<path d=\"M12 5v14M5 12h14\"/>","save":"<path d=\"M4 3h13l4 4v14H3V3zm3 0v6h10V3M7 21v-7h10v7\"/>","trash":"<path d=\"M4 7h16M9 7V4h6v3m-9 0 1 14h10l1-14M10 11v6m4-6v6\"/>","refresh":"<path d=\"M20 7v5h-5M4 17v-5h5m-4-1a7 7 0 0 1 12-5l3 6M4 12l3 6a7 7 0 0 0 12-5\"/>","upload":"<path d=\"M12 16V4m-5 5 5-5 5 5M4 16v4h16v-4\"/>","download":"<path d=\"M12 4v12m-5-5 5 5 5-5M4 17v4h16v-4\"/>","folder":"<path d=\"M3 6h7l2 3h9v12H3z\"/>","check":"<path d=\"m5 12 4 4L19 6\"/>","close":"<path d=\"m6 6 12 12M18 6 6 18\"/>","logout":"<path d=\"M10 3H4v18h6m4-14 5 5-5 5m5-5H8\"/>","lock":"<rect x=\"5\" y=\"10\" width=\"14\" height=\"11\" rx=\"2\"/><path d=\"M8 10V7a4 4 0 0 1 8 0v3m-4 4v3\"/>","unlock":"<rect x=\"5\" y=\"10\" width=\"14\" height=\"11\" rx=\"2\"/><path d=\"M8 10V7a4 4 0 0 1 7-3m-3 10v3\"/>","search":"<circle cx=\"10.5\" cy=\"10.5\" r=\"6\"/><path d=\"m16 16 5 5\"/>","arrow":"<path d=\"M4 12h15m-6-6 6 6-6 6\"/>","back":"<path d=\"M20 12H5m6-6-6 6 6 6\"/>","send":"<path d=\"m3 3 18 9-18 9 4-9zm4 9h14\"/>","reply":"<path d=\"m10 5-7 7 7 7v-5h5c4 0 5 3 6 5 0-8-4-12-11-12z\"/>","archive":"<rect x=\"3\" y=\"3\" width=\"18\" height=\"5\" rx=\"1\"/><path d=\"M5 8v13h14V8m-9 5h4\"/>","warning":"<path d=\"M12 3 2 21h20zM12 9v5m0 3v1\"/>","info":"<circle cx=\"12\" cy=\"12\" r=\"9\"/><path d=\"M12 11v6m0-10v1\"/>","menu":"<path d=\"M4 6h16M4 12h16M4 18h16\"/>","globe":"<circle cx=\"12\" cy=\"12\" r=\"9\"/><path d=\"M3 12h18M12 3c-3 3-3 15 0 18m0-18c3 3 3 15 0 18\"/>","spark":"<path d=\"m12 2 2.5 7.5L22 12l-7.5 2.5L12 22l-2.5-7.5L2 12l7.5-2.5z\"/>","shield":"<path d=\"m12 3 8 3v6c0 5-4 8-8 9-4-1-8-4-8-9V6zM8 12l3 3 5-6\"/>","cookie":"<path d=\"M20 9c-4 1-6-2-5-5a9 9 0 1 0 5 5zM8 9h.01M7 15h.01M13 16h.01M16 12h.01\"/>","link":"<path d=\"m10 14 4-4M7 16l-1 1a4 4 0 0 1-6-6l4-4a4 4 0 0 1 6 0m7 1 1-1a4 4 0 0 1 6 6l-4 4a4 4 0 0 1-6 0\" transform=\"translate(1 1) scale(.9)\"/>","camera":"<rect x=\"3\" y=\"3\" width=\"18\" height=\"18\" rx=\"5\"/><circle cx=\"12\" cy=\"12\" r=\"4\"/><path d=\"M17 7h.01\"/>","phone":"<path d=\"M7 3H4l-1 4c1 7 7 13 14 14l4-1v-3l-5-3-2 2a12 12 0 0 1-6-6l2-2z\"/>","filter":"<path d=\"M3 4h18l-7 8v6l-4 2v-8z\"/>"};
const google='<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 48 48"><path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.73 17.74 9.5 24 9.5z"/><path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.27 5.48-4.81 7.18l7.73 6C44.38 38.02 46.98 31.87 46.98 24.55z"/><path fill="#FBBC05" d="M10.53 28.59a14.41 14.41 0 0 1 0-9.18L2.56 13.22a24.05 24.05 0 0 0 0 21.56z"/><path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.9-5.8l-7.73-6C30.02 37.65 27.24 38.5 24 38.5c-6.26 0-11.57-4.23-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"/></svg>';
const svg=(p)=>'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="black" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">'+p+'</svg>';
const url=s=>'url("data:image/svg+xml,'+encodeURIComponent(s)+'")';
const style=document.createElement("style");style.id="mos-action-icons";style.textContent=`
html body :is(button,a)[data-mos-ui-icon]::before{content:""!important;display:inline-block!important;width:1.04em!important;height:1.04em!important;min-width:1.04em!important;flex:0 0 1.04em!important;vertical-align:-.15em;margin-inline-end:.42em!important;background-color:currentColor!important;mask:var(--mos-ui-icon) center/contain no-repeat!important;-webkit-mask:var(--mos-ui-icon) center/contain no-repeat!important;border:0!important;box-shadow:none!important}
html body :is(button,a)[data-mos-ui-icon="google"]::before{width:18px!important;height:18px!important;flex-basis:18px!important;mask:none!important;-webkit-mask:none!important;background:var(--mos-ui-icon) center/contain no-repeat!important;vertical-align:-3px}
html body :is(#login-nav-link,#google-login)[data-mos-ui-icon=google]:not([hidden]){display:inline-flex!important;align-items:center!important;justify-content:center!important;gap:4px;background:#fff!important;color:#243349!important;border:1px solid #d5dce2!important;box-shadow:0 2px 6px #1730440b!important}
html body :is(#login-nav-link,#google-login)[data-mos-ui-icon=google]:hover{background:#f0f5fc!important}
html body .admin-tab[data-mos-ui-icon]::before{width:20px!important;height:20px!important;min-width:20px!important;flex-basis:20px!important;margin-inline-end:0!important}
html body .workspace-shortcut[data-mos-ui-icon] > span[aria-hidden=true]:first-child{display:none!important}
html body .workspace-shortcut[data-mos-ui-icon]::before{width:21px!important;height:21px!important;min-width:21px!important;flex-basis:21px!important;margin-inline-end:0!important}
html body .folder[data-mos-ui-icon]::before{height:17px!important;width:17px!important;min-width:17px!important}
html body .navigation a[data-mos-ui-icon]::before{width:14px!important;height:14px!important;min-width:14px!important}
@media(max-width:1180px){html body .navigation a[data-mos-ui-icon]::before{display:none!important}}
html body :is(button,a)[data-mos-ui-icon]:focus-visible{outline:2px solid #4386d1!important;outline-offset:3px}
`;style.textContent+=Object.entries(shapes).map(([name,path])=>'html body [data-mos-ui-icon="'+name+'"]{--mos-ui-icon:'+url(svg(path))+'}').join("\n")+'html body [data-mos-ui-icon="google"]{--mos-ui-icon:'+url(google)+'}';document.head.append(style);
const bySection={dashboard:"dashboard",members:"users",mailboxes:"mail",news:"news",events:"calendar",initiatives:"idea",gallery:"image",team:"users",documents:"file",registrations:"users",notifications:"bell",audit:"history",settings:"settings"};
const byId={"login-nav-link":"google","google-login":"google","mos-integrated-mail-link":"mail","admin-panel-nav-link":"dashboard","logout-button":"logout","mos-my-photo":"camera","mos-mobile-nav-toggle":"menu","mos-cookie-footer":"cookie","compose":"edit","refresh":"refresh","manageToggle":"shield","activate":"unlock","deactivate":"lock","send":"send","prev":"back","next":"arrow","closeCompose":"close","cancelCompose":"close","adminLink":"dashboard"};
const rules=[
[/вход с google|^вход$|^влез с google/,"google"],[/^изход|излизане/,"logout"],[/^начало|към сайта|начална страница/,"home"],[/^панел|табло/,"dashboard"],[/отключ|активирай пощенски/,"unlock"],[/заключ|спри достъп/,"lock"],[/управление на достъпа|права за достъп/,"shield"],[/служебна поща|служебни адреси|пощенски кутии|^имейл/,"mail"],[/^входящи/,"inbox"],[/^изпратени|^изпрати|изпращане/,"send"],[/^чернови/,"edit"],[/^архив/,"archive"],[/^нежелани|спам/,"warning"],[/^кошче|^изтрий|^премахни|^откачи|^изчистване/,"trash"],[/^отговори/,"reply"],[/^отбележи|^одобри|^потвърди|^приеми/,"check"],[/^отказ|^откажи|^затвори|^отхвърли|^отмени/,"close"],[/^редактирай|^редакция|^ново писмо/,"edit"],[/^запази|^запис|^съхрани/,"save"],[/^добави|^създай|^нова |^ново |^нов /,"plus"],[/^обнови|^презареди|^опитай отново|^нулирай/,"refresh"],[/^качи|качване/,"upload"],[/^изтегли|^свали/,"download"],[/^избери от хранилището|^хранилище|^папки/,"folder"],[/^търси|^намери/,"search"],[/^назад|^обратно/,"back"],[/^напред|^продължи|^научи повече/,"arrow"],[/^профилна снимка|instagram/,"camera"],[/^профил|^моят профил/,"user"],[/^членове|^екип|^регистрации|^нашият екип/,"users"],[/новини/,"news"],[/събития/,"calendar"],[/инициативи/,"idea"],[/галерия|^снимки/,"image"],[/документи/,"file"],[/известия/,"bell"],[/история|дневник/,"history"],[/бисквитки/,"cookie"],[/настройки|^управление/,"settings"],[/^ai център|^асистент/,"spark"],[/^меню/,"menu"],[/^контакти|^свържи се/,"phone"],[/^за нас|^информация|^политика|^условия/,"info"],[/facebook|^отвори сайта|^уебсайт/,"globe"],[/^отвори|^виж|^преглед|^покажи/,"arrow"]
];
const sel='button,a.button,a.login-button,a[role=button],.navigation a,a[data-page],header .person a, #gate a, .footer a, a[data-goto-section]';
function keyFor(e){if(e.matches('.message,.brand,#closeCompose,[data-no-icon]')||e.querySelector('img,svg'))return null;
 const tab=e.dataset.adminTab||e.dataset.gotoSection;if(tab&&bySection[tab])return bySection[tab];
 if(byId[e.id])return byId[e.id];
 const text=(e.getAttribute("aria-label")||e.textContent||"").trim().replace(/^[✎＋✚↻↩‹›☰▦♙◫▤▣◇▧♧▱♢≡⚙]+\s*/u,"").toLocaleLowerCase("bg");
 if(!text||text.length>90||!/[\p{L}\p{N}]/u.test(text))return null;
 const match=rules.find(([re])=>re.test(text));return match?.[1]||((e.matches('button')&&text.length<=45)?"arrow":null);
}
function decorate(e){const name=keyFor(e);
 if(!name){if(e.hasAttribute("data-mos-ui-icon")){e.removeAttribute("data-mos-ui-icon");e.style.removeProperty("--mos-ui-icon")}return}
 if(name==="google"&&!e.querySelector("svg,img")){
  if(e.id==="login-nav-link"&&e.textContent.trim()!=="Вход с Google")e.textContent="Вход с Google";
 }
 // Replace redundant typographic marks only in plain text buttons; keep all labels and event listeners.
 if(!e.children.length&&/^[✎＋✚↻↩‹☰]\s*\p{L}/u.test(e.textContent.trim()))e.textContent=e.textContent.trim().replace(/^[✎＋✚↻↩‹☰]\s*/u,"");
 if(!e.children.length&&/\s*›$/u.test(e.textContent)&&e.textContent.trim()!=="›")e.textContent=e.textContent.trim().replace(/\s*›$/u,"");
 if(e.dataset.mosUiIcon!==name){e.dataset.mosUiIcon=name;e.style.setProperty("--mos-ui-icon",url(name==="google"?google:svg(shapes[name]||shapes.arrow)))}
}
let scheduled=false;function run(){scheduled=false;document.querySelectorAll(sel).forEach(decorate)}
function schedule(){if(!scheduled){scheduled=true;requestAnimationFrame(run)}}
run();new MutationObserver(schedule).observe(document.body,{subtree:true,childList:true,characterData:true});
})();
