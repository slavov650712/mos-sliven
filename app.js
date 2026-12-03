
/*
  МОС – Сливен
  Основна логика на сайта

  ВАЖНО:
  Публичният anon ключ може да се използва в браузъра,
  но никога не поставяй service_role ключ тук.
*/

const MOS_CONFIG = {
  supabaseUrl: "",
  supabaseAnonKey: "",
  allowedDomain: ""
};

let supabaseClient = null;

function initializeSupabase() {
  const { supabaseUrl, supabaseAnonKey } = MOS_CONFIG;

  if (!supabaseUrl || !supabaseAnonKey) {
    console.info("Supabase все още не е конфигуриран.");
    return;
  }

  if (!window.supabase) {
    console.error("Библиотеката Supabase не е заредена.");
    return;
  }

  supabaseClient = window.supabase.createClient(
    supabaseUrl,
    supabaseAnonKey
  );

  console.info("Връзката със Supabase е подготвена.");
}

function isOrganizationEmail(email) {
  const domain = MOS_CONFIG.allowedDomain.trim().toLowerCase();
  const normalizedEmail = email.trim().toLowerCase();

  if (!domain) {
    return false;
  }

  return normalizedEmail.endsWith("@" + domain);
}

async function signInWithEmail(email, password) {
  if (!supabaseClient) {
    alert("Системата за вход все още не е настроена.");
    return;
  }

  if (!isOrganizationEmail(email)) {
    alert("Използвай служебния си имейл адрес.");
    return;
  }

  const { data, error } = await supabaseClient.auth.signInWithPassword({
    email,
    password
  });

  if (error) {
    alert("Неуспешен вход: " + error.message);
    return;
  }

  await checkMemberAccess(data.user);
}

async function checkMemberAccess(user) {
  if (!user || !supabaseClient) {
    return;
  }

  const { data, error } = await supabaseClient
    .from("profiles")
    .select("id, role, status")
    .eq("id", user.id)
    .maybeSingle();

  if (error || !data || data.status !== "approved") {
    await supabaseClient.auth.signOut();
    alert("Нямаш одобрен достъп до системата.");
    return;
  }

  alert("Успешен вход! Добре дошъл в системата на МОС – Сливен.");
  console.log("Роля на потребителя:", data.role);
}

async function signOut() {
  if (!supabaseClient) {
    return;
  }

  const { error } = await supabaseClient.auth.signOut();

  if (error) {
    alert("Възникна проблем при излизане.");
    return;
  }

  alert("Излезе успешно от профила си.");
}

async function loadNews() {
  if (!supabaseClient) {
    return [];
  }

  const { data, error } = await supabaseClient
    .from("mos_posts")
    .select("*")
    .eq("published", true)
    .order("created_at", { ascending: false });

  if (error) {
    console.error("Грешка при зареждане на новините:", error);
    return [];
  }

  return data || [];
}

async function loadEvents() {
  if (!supabaseClient) {
    return [];
  }

  const { data, error } = await supabaseClient
    .from("mos_events")
    .select("*")
    .order("event_date", { ascending: true });

  if (error) {
    console.error("Грешка при зареждане на събитията:", error);
    return [];
  }

  return data || [];
}

document.addEventListener("DOMContentLoaded", () => {
  initializeSupabase();

  console.info("Сайтът на МОС – Сливен е зареден.");
});
