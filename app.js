
/* =========================================
   МОС – СЛИВЕН
   Основна система на уебсайта
========================================= */

// НАСТРОЙКИ – ЩЕ ГИ ПОПЪЛНИМ СЛЕДВАЩО
const MOS_CONFIG = {
  supabaseUrl: "",
  supabaseAnonKey: "",
  allowedDomain: ""
};

let supabaseClient = null;

// Елементи от сайта
const loginForm = document.getElementById("login-form");
const loginMessage = document.getElementById("login-message");

// =========================================
// СВЪРЗВАНЕ СЪС SUPABASE
// =========================================

function initializeSupabase() {
  if (!MOS_CONFIG.supabaseUrl || !MOS_CONFIG.supabaseAnonKey) {
    console.info("Supabase очаква настройване.");
    return;
  }

  if (!window.supabase) {
    console.error("Supabase библиотеката не е заредена.");
    return;
  }

  supabaseClient = window.supabase.createClient(
    MOS_CONFIG.supabaseUrl,
    MOS_CONFIG.supabaseAnonKey
  );

  console.info("Supabase е свързан успешно.");
}

// =========================================
// ПРОВЕРКА НА СЛУЖЕБЕН ИМЕЙЛ
// =========================================

function isOrganizationEmail(email) {
  const domain = MOS_CONFIG.allowedDomain.trim().toLowerCase();
  const normalizedEmail = email.trim().toLowerCase();

  if (!domain) return false;

  return normalizedEmail.endsWith("@" + domain);
}

// =========================================
// ВХОД В СИСТЕМАТА
// =========================================

async function signInWithEmail(email, password) {
  if (!supabaseClient) {
    showLoginMessage("Системата все още не е конфигурирана.");
    return;
  }

  if (!isOrganizationEmail(email)) {
    showLoginMessage("Използвай одобрен служебен имейл адрес.");
    return;
  }

  showLoginMessage("Проверяваме данните...");

  const { data, error } = await supabaseClient.auth.signInWithPassword({
    email,
    password
  });

  if (error) {
    showLoginMessage("Неуспешен вход. Провери имейла и паролата.");
    return;
  }

  const hasAccess = await checkMemberAccess(data.user);

  if (!hasAccess) {
    await supabaseClient.auth.signOut();
    return;
  }

  showLoginMessage("Успешен вход! Добре дошъл в системата на МОС – Сливен.");
  console.info("Влязъл потребител:", data.user.email);
}

// =========================================
// ПРОВЕРКА НА ПРАВАТА
// =========================================

async function checkMemberAccess(user) {
  if (!user || !supabaseClient) return false;

  const { data, error } = await supabaseClient
    .from("profiles")
    .select("id, full_name, role, status")
    .eq("id", user.id)
    .maybeSingle();

  if (error || !data || data.status !== "approved") {
    showLoginMessage("Профилът няма одобрен достъп.");
    return false;
  }

  console.info("Роля:", data.role);
  return true;
}

// =========================================
// ИЗХОД ОТ ПРОФИЛА
// =========================================

async function signOut() {
  if (!supabaseClient) return;

  const { error } = await supabaseClient.auth.signOut();

  if (error) {
    console.error("Грешка при изход:", error);
    return;
  }

  showLoginMessage("Излезе успешно от профила си.");
}

// =========================================
// ЗАРЕЖДАНЕ НА НОВИНИ
// =========================================

async function loadNews() {
  if (!supabaseClient) return [];

  const { data, error } = await supabaseClient
    .from("mos_posts")
    .select("*")
    .eq("published", true)
    .order("created_at", { ascending: false });

  if (error) {
    console.error("Грешка при новините:", error);
    return [];
  }

  return data || [];
}

// =========================================
// ЗАРЕЖДАНЕ НА СЪБИТИЯ
// =========================================

async function loadEvents() {
  if (!supabaseClient) return [];

  const { data, error } = await supabaseClient
    .from("mos_events")
    .select("*")
    .eq("published", true)
    .order("event_date", { ascending: true });

  if (error) {
    console.error("Грешка при събитията:", error);
    return [];
  }

  return data || [];
}

// =========================================
// СЪОБЩЕНИЯ ЗА ВХОДА
// =========================================

function showLoginMessage(message) {
  if (loginMessage) {
    loginMessage.textContent = message;
  }
}

// =========================================
// ФОРМА ЗА ВХОД
// =========================================

if (loginForm) {
  loginForm.addEventListener("submit", async function(event) {
    event.preventDefault();

    const email = document.getElementById("email").value;
    const password = document.getElementById("password").value;

    await signInWithEmail(email, password);
  });
}

// =========================================
// СТАРТИРАНЕ НА САЙТА
// =========================================

document.addEventListener("DOMContentLoaded", async function() {
  initializeSupabase();

  if (supabaseClient) {
    const { data } = await supabaseClient.auth.getSession();

    if (data.session) {
      await checkMemberAccess(data.session.user);
    }
  }

  console.info("Сайтът на МОС – Сливен е зареден.");
});
